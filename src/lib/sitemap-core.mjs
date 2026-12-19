/**
 * sitemap 生成核心：运行时路由（src/app/sitemap.xml/route.ts）与构建期脚本
 * （scripts/generate-sitemap.mjs）共用同一套抓取/过滤/序列化规则。
 *
 * 为什么是 .mjs 而不是 .ts：构建脚本必须能被裸 `node` 直接执行（prebuild 阶段还没有
 * 编译产物），而运行时路由又必须走 Next/TS。放在 .mjs 里两边都能 import，规则只有一份，
 * 不会出现「静态文件与运行时结果不一致」的漂移。tsconfig 的 allowJs 负责让 TS 侧可用。
 *
 * 静态文件约定：
 *   - 第一行 `<?xml ...?>`，随后一行注释头 `<!-- buildTime: <ISO> urlCount: <N> -->`
 *   - urlCount 必须等于文件里 <loc> 的条数；不一致即视为产物损坏，运行时回落实时生成。
 */

// 分类落地页的 slug 映射与收录阈值只在 category-pages.mjs 里定义一份：
// 页面（够不够格、要不要 404）和 sitemap（收不收录）必须同口径，否则会出现
// 「页面 404 但 sitemap 还在推」或「页面能开但永远进不了 sitemap」。
// 用 .mjs 而不是 .ts：本文件被裸 node 的构建脚本直接导入，只有 .mjs 两边都能用。
import { CATEGORY_PAGES, CATEGORY_PAGE_NAMES, isCategoryQualified } from './category-pages.mjs';

export const SITEMAP_PAGE_SIZE = 500;
export const SITEMAP_MAX_PAGES = 200;
export const NEWS_SITEMAP_MAX_PAGES = 80;
/**
 * 质量审计接口（/seo/audit/games）的分页与并发上限。
 *
 * 该接口要在应用集合上做聚合 + 质量评估，是全站最重的一个：构建期以 pageSize=500 拉 11 页、
 * 并发 10 个请求时会把 Mongo 聚合压到 `operation exceeded time limit`，10-27 构建因此产生
 * 9 条 nginx 500。页内条数降到 200、并发降到 2 后总条数不变，请求压力被摊平。
 */
export const AUDIT_PAGE_SIZE = 200;
export const AUDIT_PAGE_CONCURRENCY = 2;

/**
 * sitemap 分页抓取的并发上限（#284）。
 *
 * 运行时重算 sitemap 时曾用 `Promise.all` 一次性并发拉完 11 页游戏，
 * 同一分钟把 interface 的 `/seo/sitemap/games` 打满，连带 `/content/...`
 * 12 秒超时（12-01 社区帖 500 的根因）。压到 2 后总条数与分片规则不变，
 * 只是把请求压力摊平；社区 feed 的 news/post 两条线也共用这个上限。
 */
export const SITEMAP_FETCH_CONCURRENCY = 2;
/** 运行时抓接口的缓存时长（秒）。 */
export const SITEMAP_REVALIDATE_SECONDS = 1800;

/**
 * sitemap 分层（#126）：详情页优先，社区页让路。
 *   - main（/sitemap.xml）：静态入口 + 分类页 + 游戏详情页；
 *     `/search?q=` 搜索结果页不进 sitemap（#133）：查询词无界且结果随数据变薄，
 *     收录只会把 noindex 页和薄页喂给爬虫；页面自身的收录分级保持不变。
 *   - community（/sitemap-community.xml）：社区静态入口 + albums + topics + posts。
 * 两份文件各自独立校验/降级，互不拖累。
 */
export const MAIN_STATIC_PATHS = ['/', '/app', '/rankings', '/updates'];
export const COMMUNITY_STATIC_PATHS = ['/community', '/community/topics'];

/** 静态 sitemap 与线上游戏总数的允许偏差；超过即判定静态文件过期。 */
export const STATIC_COUNT_DEVIATION_LIMIT = 0.05;

/**
 * 静态产物允许的最大年龄（小时）。
 * 与 `系统/索引/growth/sitemap-audit.mjs` 的 `MAX_AGE_HOURS` 同口径：外部审计按 24h 判过期，
 * 路由侧如果照旧无条件直出，就会拿「审计已判过期」的快照继续喂爬虫。
 */
export const STATIC_MAX_AGE_HOURS = 24;

/**
 * 分片参数（#269）。主 sitemap 从「一份平铺 5280 条」改成
 * 「sitemapindex + 一个 priority 片 + 若干长尾片」：
 *   - priority 片：静态入口 + 分类页 + 需求/最近更新的前 PRIORITY_COUNT 个详情页，
 *     每次构建都整体提交，是「先被抓」的那一段；
 *   - 长尾片：余下详情页按 pkg 稳定哈希切到约 SHARD_SIZE 条一片，
 *     URL 形态 `/sitemap-tail/<N>`（Next 只支持整段动态路由，不带扩展名）。
 */
export const SITEMAP_PRIORITY_COUNT = 300;
export const SITEMAP_SHARD_SIZE = 2000;
/** 长尾分片索引上限：越界直接 404，不去拼一个不存在的文件名。 */
export const SITEMAP_MAX_SHARDS = 64;

/** 注释头：buildTime 与 urlCount 都必需，顺序固定。 */
export const STATIC_SITEMAP_HEADER_PATTERN = /<!--\s*buildTime:\s*(\S+)\s+urlCount:\s*(\d+)\s*-->/;

const DEFAULT_SITE_URL = 'https://apks.cc';
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const SITEMAP_INDEX_NS = SITEMAP_NS;

/** 详情页条目识别：与 applyGameLastmodPatch / 路由侧同一口径。 */
function isGameEntry(entry) {
  return typeof entry?.url === 'string' && /\/app\/[^/?#]+$/.test(entry.url);
}

/** 下载落地页条目识别：`/download/{pkg}/{channelId}`，游戏附属条目但不进 priority。 */
function isDownloadLandingEntry(entry) {
  return typeof entry?.url === 'string' && /\/download\/[^/?#]+\/[^/?#]+$/.test(entry.url);
}

/** 从详情页 / 下载落地页 URL 解出所属游戏 pkg（落地页用于与详情页落同一分片桶）。 */
function gamePkgFromUrl(url) {
  const raw = String(url || '');
  const match = /\/app\/([^/?#]+)$/.exec(raw) || /\/download\/([^/?#]+)\/[^/?#]+$/.exec(raw);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * pkg → 分片桶的稳定哈希（FNV-1a 32 位）。
 * 用哈希而不是数组下标：只要分片数不变，同一个 pkg 永远落同一片，
 * 不会因为目录里多了一条别的游戏就整片搬家（整片搬家会让爬虫重抓所有长尾 URL）。
 */
export function hashPkgToShard(pkg, shardCount) {
  const count = Math.max(1, Number(shardCount) || 1);
  let hash = 0x811c9dc5;
  for (const char of String(pkg || '')) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % count;
}

/**
 * 把主 sitemap 条目切成「priority 片 + 长尾分片」（纯函数，#269）。
 *
 * - priority：非游戏附属条目（静态入口 + 分类页，保持输入顺序）+ 最近更新的前 `priorityCount` 个详情页
 *   （按 lastModified 倒序挑选；files 里不带时间戳的排最后，保证确定性）。
 *   下载落地页不进 priority，保住 priority 片的抓取预算。
 *   本轮 priority 走 updated_at 倒序是临时口径，后续要换成 growth-daily 的 top_games —— 见
 *   scripts/generate-sitemap.mjs 的 `shortcut:` 注释。
 * - tails：余下详情页 + 全部下载落地页按所属游戏 pkg 稳定哈希分桶（同 pkg 详情页与落地页同片），
 *   每桶容量约 `shardSize`（桶数 = ceil(条数/容量)），空桶剔掉后连续编号 1..N（空桶落盘会被
 *   validateStaticSitemap 判为非法）。
 *
 * @param {Array<{url: string, lastModified?: Date|string}>} entries 主 sitemap 全量条目
 * @returns {{priority: Array, tails: Map<number, Array>, shardCount: number}}
 */
export function buildShards(entries, options = {}) {
  const priorityCount = Math.max(0, Number(options.priorityCount ?? SITEMAP_PRIORITY_COUNT));
  const shardSize = Math.max(1, Number(options.shardSize ?? SITEMAP_SHARD_SIZE));
  const list = Array.isArray(entries) ? entries : [];

  const nonGame = list.filter((entry) => !isGameEntry(entry) && !isDownloadLandingEntry(entry));
  const games = list.filter((entry) => isGameEntry(entry));
  const downloadLandings = list.filter((entry) => isDownloadLandingEntry(entry));

  // 稳定排序：时间倒序，同时间按 url 升序，保证同一份输入永远得到同一份 priority 片。
  const ranked = games
    .map((entry, index) => ({ entry, index, ts: parseDate(entry?.lastModified)?.getTime() ?? 0 }))
    .sort((a, b) => (b.ts - a.ts) || a.entry.url.localeCompare(b.entry.url) || (a.index - b.index))
    .map((item) => item.entry);

  const priority = [...nonGame, ...ranked.slice(0, priorityCount)];
  const tail = [...ranked.slice(priorityCount), ...downloadLandings];

  const buckets = Math.max(1, Math.ceil(tail.length / shardSize));
  const byBucket = new Map();
  for (const entry of tail) {
    const pkg = gamePkgFromUrl(entry.url);
    const bucket = hashPkgToShard(pkg, buckets);
    if (!byBucket.has(bucket)) byBucket.set(bucket, []);
    byBucket.get(bucket).push(entry);
  }

  // 空桶不落盘，编号压缩成 1..N 连续；分片数量由数据量决定，URL 不保证跨重建不变。
  const tails = new Map();
  for (const bucket of [...byBucket.keys()].sort((a, b) => a - b)) {
    const shardEntries = byBucket.get(bucket);
    if (!shardEntries || shardEntries.length === 0) continue;
    tails.set(tails.size + 1, shardEntries);
  }

  return { priority, tails, shardCount: tails.size };
}

/** 分片文件名 ↔ 线上 URL 的唯一映射（构建脚本与路由共用，避免两处漂移）。 */
export function sitemapShardFileName(shard) {
  return `sitemap-tail-${shard}.xml`;
}

export function sitemapShardPath(shard) {
  return `/sitemap-tail/${shard}`;
}

export function parseSitemapShardParam(raw) {
  // `/sitemap-tail/<N>`：只接受正整数，越界与脏值一律 404（不拼文件名）。
  const text = Array.isArray(raw) ? raw.join('/') : String(raw ?? '');
  if (!/^\d{1,3}$/.test(text)) return null;
  const shard = Number(text);
  if (!Number.isInteger(shard) || shard < 1 || shard > SITEMAP_MAX_SHARDS) return null;
  return shard;
}

export const SITEMAP_INDEX_FILE_NAME = 'sitemap.xml';
export const SITEMAP_PRIORITY_FILE_NAME = 'sitemap-priority.xml';
export const SITEMAP_COMMUNITY_FILE_NAME = 'sitemap-community.xml';

/** 与 src/app/sitemap.ts 历史实现完全一致的服务端 API 基址解析。 */
export function getServerApiBaseUrl(env = process.env) {
  const appEnv = String(env.APP_ENV || env.NODE_ENV || 'development').toLowerCase();
  const base = (
    env.API_BASE_URL ||
    (appEnv === 'production'
      ? env.API_BASE_URL_PROD || 'https://api.hk.apks.cc'
      : env.API_BASE_URL_DEV || 'http://127.0.0.1:9527')
  );
  return String(base || '').replace(/\/+$/, '');
}

/** 与 src/lib/seo.ts 的 getSiteUrl 同口径；静态产物与运行时 URL 必须一致。 */
export function getSiteUrlFromEnv(env = process.env) {
  const raw = String(env.SITE_URL || env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '');
  return raw || DEFAULT_SITE_URL;
}

function parseDate(value) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function normalizeListData(payload) {
  const data = payload?.data;
  if (Array.isArray(data)) {
    return { list: data };
  }
  if (data && typeof data === 'object') {
    return {
      list: Array.isArray(data.list) ? data.list : [],
      total: Number(data.total || 0),
      page: Number(data.page || 1),
      pageSize: Number(data.pageSize || 0),
    };
  }
  return { list: [] };
}

/**
 * 游戏详情页 lastmod 口径：updated_at > latest_at > created_at，只取真实存在的字段。
 *
 * 三个字段全缺时返回 undefined，序列化时整条 `<lastmod>` 不出——宁可让爬虫按缺省处理，
 * 也不拿构建时间/当前时间伪造「刚更新」的假信号。口径集中在这个纯函数里由单测钉住，
 * 接口字段一旦漂移会立刻暴露，而不是静默退化成「全站无 lastmod」。
 */
export function resolveGameLastmod(item) {
  return parseDate(item?.updated_at) || parseDate(item?.latest_at) || parseDate(item?.created_at);
}

/**
 * 社区帖 lastmod 口径：updated_at > last_commented_at > publish_at，只取真实存在的字段。
 *
 * 注意：`/content/feed` 列表接口**不返回 updated_at**（实测 689 条 0 条带该字段，
 * pageSize 上限 50），线上实际生效的优先级因此是 last_commented_at > publish_at；
 * 无评论的帖子回落到 publish_at。评论只改帖子尾部，不代表页面主体更新，这条链本身
 * 仍是弱信号——但为了拿到真正的 updated_at 去逐帖请求详情是 N+1，不在 sitemap
 * 构建里做。优先级保持现状，只把口径收敛成一个可断言的纯函数。
 */
export function resolvePostLastmod(item) {
  return parseDate(item?.updated_at) || parseDate(item?.last_commented_at) || parseDate(item?.publish_at);
}

/**
 * sitemap 只收已发布（status=1）的游戏：预约（0）与下线（2）的详情页是 200 软 404，
 * 收进来等于把 79 条空页喂给爬虫。status 口径沿用 app.entity 的既有定义，不另造字段。
 */
function isUnpublishedGame(item) {
  return Number(item?.status) !== 1;
}

function toGameEntry(item, absolute) {
  const pkg = String(item?.pkg || '').trim();
  if (!pkg) return null;
  const isDeleted = item?.is_deleted === true || Number(item?.is_deleted || 0) === 1;
  if (isDeleted) return null;
  if (isUnpublishedGame(item)) return null;

  const lastmod = resolveGameLastmod(item);
  return {
    url: absolute(`/app/${encodeURIComponent(pkg)}`),
    lastModified: lastmod,
    changeFrequency: 'daily',
    priority: 0.8,
  };
}

/** 下载落地页条目：pkg 非空且 channel_id 为合法 ObjectId 才生成，lastmod 只取真实 updated_at。 */
export function toDownloadLandingEntry(item, absolute) {
  const pkg = String(item?.pkg || '').trim();
  const channelId = String(item?.channel_id || '').trim();
  if (!pkg || !/^[a-fA-F0-9]{24}$/.test(channelId)) return null;
  return {
    url: absolute(`/download/${encodeURIComponent(pkg)}/${encodeURIComponent(channelId)}`),
    lastModified: parseDate(item?.updated_at),
    changeFrequency: 'daily',
    priority: 0.75,
  };
}

function toCommunityPostEntry(item, absolute) {
  const id = String(item?._id || '').trim();
  if (!id) return null;

  const isDeleted = item?.is_deleted === true || Number(item?.is_deleted || 0) === 1;
  if (isDeleted) return null;
  if (item?.status !== undefined && Number(item.status) !== 1) return null;
  const postType = String(item?.post_type || '').trim();
  if (postType && !['news', 'post'].includes(postType)) return null;

  const lastmod = resolvePostLastmod(item);
  return {
    url: absolute(`/community/post/${encodeURIComponent(id)}`),
    lastModified: lastmod,
    changeFrequency: 'daily',
    priority: 0.6,
  };
}

function toAlbumEntry(item, absolute) {
  const id = String(item?._id || '').trim();
  if (!id) return null;

  const isDeleted = item?.is_deleted === true || Number(item?.is_deleted || 0) === 1;
  if (isDeleted) return null;
  if (item?.is_active === false) return null;

  return {
    url: absolute(`/albums/${encodeURIComponent(id)}`),
    lastModified: parseDate(item.updated_at) || parseDate(item.created_at),
    changeFrequency: 'daily',
    priority: 0.75,
  };
}

/** 按固定并发跑一批异步任务，结果按输入顺序返回（构建期的审计分页用它把压力摊开）。 */
async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function toTopicEntry(item, absolute) {
  const id = String(item?._id || '').trim();
  const slug = String(item?.slug || '').trim();
  const pathTarget = slug || id;
  if (!pathTarget) return null;

  const isDeleted = item?.is_deleted === true || Number(item?.is_deleted || 0) === 1;
  if (isDeleted) return null;
  if (item?.status && String(item.status).trim().toLowerCase() !== 'active') return null;

  const postCount = Number(item?.post_count || 0);
  const followersCount = Number(item?.followers_count || 0);
  if (postCount <= 0 && followersCount <= 0) return null;

  const lastmod = parseDate(item?.last_activity_at) || parseDate(item?.updated_at) || parseDate(item?.created_at);

  return {
    url: absolute(`/community/topic/${encodeURIComponent(pathTarget)}`),
    lastModified: lastmod,
    changeFrequency: 'daily',
    priority: 0.58,
  };
}

/**
 * 建一个 sitemap 数据源。
 * @param {{
 *   apiBaseUrl?: string,
 *   siteUrl?: string,
 *   fetchImpl?: typeof fetch,
 *   revalidate?: number,          // 给了就走 Next 的 fetch 缓存（运行时路由）
 *   requestTimeoutMs?: number,    // 给了就给单次请求加超时（构建脚本）
 *   logger?: { warn: Function, log?: Function },
 * }} [options]
 */
export function createSitemapBuilder(options = {}) {
  const apiBaseUrl = String(options.apiBaseUrl ?? getServerApiBaseUrl()).replace(/\/+$/, '');
  const siteUrl = String(options.siteUrl ?? getSiteUrlFromEnv()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const revalidate = typeof options.revalidate === 'number' ? options.revalidate : undefined;
  const requestTimeoutMs = Number(options.requestTimeoutMs || 0);
  const logger = options.logger ?? console;
  // 审计接口单页实测 2~18 s，构建期并发抓 11 页时必须给足余量，否则会「半成功」出残缺数据。
  const retryCount = revalidate === undefined ? 1 : 0;

  // URL 拼接与 src/lib/seo.ts 的 absoluteUrl 同口径（路由侧会显式传入 getSiteUrl() 的结果）。
  const absolute = (path) => (path.startsWith('/') ? `${siteUrl}${path}` : `${siteUrl}/${path}`);

  // forceFresh=true 时无视 revalidate 走 no-store：lastmod 补丁查询必须看到最新写入，
  // 否则首次请求把「写入前」的响应缓存 30 分钟，补丁在缓存纪元内恒为 0。
  async function fetchJsonOnce(path, forceFresh = false) {
    try {
      const init = {
        headers: {
          'x-tracking-skip': '1',
          'x-client-platform': 'web',
        },
      };
      if (revalidate !== undefined && !forceFresh) {
        init.cache = 'force-cache';
        init.next = { revalidate };
      } else {
        init.cache = 'no-store';
        if (requestTimeoutMs > 0) init.signal = AbortSignal.timeout(requestTimeoutMs);
      }
      const res = await fetchImpl(`${apiBaseUrl}${path}`, init);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function fetchJson(path, forceFresh = false) {
    let json = await fetchJsonOnce(path, forceFresh);
    for (let attempt = 0; attempt < retryCount && !json; attempt += 1) {
      json = await fetchJsonOnce(path, forceFresh);
    }
    return json;
  }

  function extractList(json) {
    if (!json || (json.code !== 0 && json.code !== undefined)) return null;
    return normalizeListData(json);
  }

  // 先探测第一页，再按接口返回的 total 并发拉取其余页，避免长链式串行等待。
  // complete=false 表示至少一页失败：调用方据此决定「不要拿残缺结果覆盖静态文件」。
  async function fetchPaged(fetchPage, maxPages) {
    const first = await fetchPage(1);
    if (!first || !Array.isArray(first.list)) return { items: [], complete: false };
    if (first.list.length === 0) return { items: [], complete: true };
    const pageSize = Math.max(first.pageSize || first.list.length, 1);
    const totalPages = Math.min(maxPages, first.total && first.total > 0 ? Math.ceil(first.total / pageSize) : 1);
    if (totalPages === 1) return { items: first.list, complete: true };
    // 其余页按固定并发拉取：并发拉满会把 interface 打慢，连带下游超时（#284）。
    const rest = await mapWithConcurrency(
      Array.from({ length: totalPages - 1 }, (_, index) => index + 2),
      SITEMAP_FETCH_CONCURRENCY,
      fetchPage,
    );
    const complete = rest.every((page) => page && Array.isArray(page.list));
    return {
      items: [...first.list, ...rest.flatMap((page) => (page?.list && Array.isArray(page.list) ? page.list : []))],
      complete,
    };
  }

  async function fetchPagedJson(pathForPage, maxPages) {
    return fetchPaged(async (page) => extractList(await fetchJson(pathForPage(page))), maxPages);
  }

  function collect(items, toEntry, seen, target) {
    for (const item of items) {
      const entry = toEntry(item, absolute);
      if (!entry) continue;
      if (seen.has(entry.url)) continue;
      seen.add(entry.url);
      target.push(entry);
    }
  }

  async function fetchGamesFromSeoEndpoint() {
    const result = [];
    const seen = new Set();
    const { items, complete } = await fetchPagedJson(
      (page) => `/seo/sitemap/games?page=${page}&pageSize=${SITEMAP_PAGE_SIZE}`,
      SITEMAP_MAX_PAGES,
    );
    // 未发布条数单独统计：验收要看「少掉的正是预约/下线页」，而不是被别的过滤顺手丢弃。
    const unpublishedSkipped = items.filter((item) => {
      if (!String(item?.pkg || '').trim()) return false;
      if (item?.is_deleted === true || Number(item?.is_deleted || 0) === 1) return false;
      return isUnpublishedGame(item);
    }).length;
    collect(items, toGameEntry, seen, result);
    return { entries: result, rawCount: items.length, unpublishedSkipped, complete };
  }

  /**
   * 下载落地页：按应用分页，每页 list 行数可能多于 pageSize（一应用多渠道），
   * 因此不能套用 fetchPaged 的「list.length < pageSize 结束」，改用 total 算总页数。
   * 任一分页失败（null / 非数组）complete=false，调用方据此不落盘残缺 main。
   */
  async function fetchDownloadLandings() {
    const fetchPage = async (page) =>
      extractList(await fetchJson(`/seo/sitemap/downloads?page=${page}&pageSize=${SITEMAP_PAGE_SIZE}`));
    const first = await fetchPage(1);
    if (!first || !Array.isArray(first.list)) return { entries: [], complete: false };
    const total = Math.max(0, Number(first.total || 0));
    const totalPages = Math.min(SITEMAP_MAX_PAGES, Math.max(1, Math.ceil(total / SITEMAP_PAGE_SIZE)));
    let complete = true;
    const items = [...first.list];
    if (totalPages > 1) {
      const rest = await mapWithConcurrency(
        Array.from({ length: totalPages - 1 }, (_, index) => index + 2),
        SITEMAP_FETCH_CONCURRENCY,
        fetchPage,
      );
      complete = rest.every((data) => data && Array.isArray(data.list));
      for (const data of rest) {
        if (data && Array.isArray(data.list)) items.push(...data.list);
      }
    }
    const result = [];
    collect(items, toDownloadLandingEntry, new Set(), result);
    return { entries: result, complete };
  }

  async function fetchCommunityPostsFromFeed() {
    const result = [];
    const seen = new Set();
    // news/post 两条线各自分页，统一走并发器，避免 2×11 页同时打上游（#284）。
    const pages = await mapWithConcurrency(
      ['news', 'post'],
      SITEMAP_FETCH_CONCURRENCY,
      (postType) => fetchPagedJson(
        (page) => `/content/feed?page=${page}&pageSize=${SITEMAP_PAGE_SIZE}&post_type=${postType}&sort=latest&view=card`,
        NEWS_SITEMAP_MAX_PAGES,
      ),
    );
    for (const page of pages) collect(page.items, toCommunityPostEntry, seen, result);
    return { entries: result, complete: pages.every((page) => page.complete) };
  }

  async function fetchIndexableGamePackages() {
    const result = new Set();
    const fetchAuditPage = async (page) => extractList(await fetchJson(`/seo/audit/games?page=${page}&pageSize=${AUDIT_PAGE_SIZE}`));
    const first = await fetchAuditPage(1);
    if (!first) return { packages: null, complete: false };
    const pageSize = Math.max(first.pageSize || first.list?.length || 1, 1);
    const totalPages = Math.min(SITEMAP_MAX_PAGES, first.total ? Math.ceil(first.total / pageSize) : 1);
    const collectPage = (data) => {
      for (const item of data.list || []) {
        const pkg = String(item?.pkg || '').trim();
        if (pkg && item?.quality?.indexable === true) result.add(pkg);
      }
    };
    collectPage(first);
    if (totalPages > 1) {
      // 并发 2：审计接口跟着应用集合大小线性变慢，并发拉满会把 Mongo 聚合打到超时。
      const rest = await mapWithConcurrency(
        Array.from({ length: totalPages - 1 }, (_, index) => index + 2),
        AUDIT_PAGE_CONCURRENCY,
        fetchAuditPage,
      );
      for (const data of rest) {
        // 任一页失败就整体放弃过滤：宁可多收录，也不能因为审计接口抖动把游戏从 sitemap 里删掉。
        if (!data) return { packages: null, complete: false };
        collectPage(data);
      }
    }
    return { packages: result, complete: true };
  }

  async function fetchHomeAlbumEntries() {
    const data = extractList(await fetchJson('/albums/home'));
    if (!data) return { entries: [], complete: false };
    const result = [];
    collect(Array.isArray(data.list) ? data.list : [], toAlbumEntry, new Set(), result);
    return { entries: result, complete: true };
  }

  async function fetchPagedSection(pathForPage, toEntry) {
    const result = [];
    const seen = new Set();
    let complete = true;
    for (let page = 1; page <= NEWS_SITEMAP_MAX_PAGES; page += 1) {
      const data = extractList(await fetchJson(pathForPage(page)));
      if (!data) {
        complete = false;
        break;
      }

      const safeList = Array.isArray(data.list) ? data.list : [];
      if (safeList.length === 0) break;

      collect(safeList, toEntry, seen, result);

      if (data.total && page * (data.pageSize || SITEMAP_PAGE_SIZE) >= data.total) break;
      if (safeList.length < SITEMAP_PAGE_SIZE) break;
    }
    return { entries: result, complete };
  }

  const fetchTopics = () => fetchPagedSection(
    (page) => `/content/topics/public?page=${page}&pageSize=${SITEMAP_PAGE_SIZE}&sort=activity`,
    toTopicEntry,
  );

  function buildStaticEntries(kind = 'main') {
    const paths = kind === 'community' ? COMMUNITY_STATIC_PATHS : MAIN_STATIC_PATHS;
    return paths.map((path) => ({
      url: absolute(path),
      changeFrequency: path === '/' ? 'hourly' : 'daily',
      priority: path === '/' ? 1 : 0.7,
    }));
  }

  /**
   * 分类落地页：一次请求拿到映射表里全部分类的「已发布 / 有资源」计数。
   *
   * 后端只给原始计数，阈值判定走 category-pages.ts 的同一份常量——页面 404 的口径
   * 与 sitemap 收录的口径必须一致。这一节失败只跳过，不算进 complete：分类页是加成，
   * 不能因为一个接口抖动让整份 sitemap 放弃落盘。
   */
  async function fetchCategoryEntries() {
    const json = await fetchJson(
      `/seo/category-pages?names=${encodeURIComponent(CATEGORY_PAGE_NAMES.join(','))}`,
    );
    if (!json || (json.code !== 0 && json.code !== undefined)) {
      logger.warn('[sitemap] 分类计数接口不可用，本次不收录分类页');
      return [];
    }
    const rows = Array.isArray(json.data?.list) ? json.data.list : [];
    const slugByName = new Map(CATEGORY_PAGES.map((item) => [item.name, item.slug]));
    const entries = [];
    for (const row of rows) {
      const slug = slugByName.get(String(row?.name || '').trim());
      if (!slug) continue;
      if (!isCategoryQualified({ published: row?.published, withResources: row?.with_resources })) continue;
      entries.push({
        url: absolute(`/category/${slug}`),
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }
    return entries;
  }

  /**
   * 全量构建，按 main / community 两条线拆分。任何单节接口失败都不会抛异常
   * （与历史运行时行为一致）；games 一节为空时视为 API 不可用，调用方据此决定
   * 是否落盘/降级。main 与 community 的 complete 各自独立：一份残缺不该拖垮另一份。
   */
  async function buildEntries() {
    const [games, indexable, downloads] = await Promise.all([
      fetchGamesFromSeoEndpoint(),
      fetchIndexableGamePackages(),
      fetchDownloadLandings(),
    ]);
    const indexablePackages = indexable.packages;
    if (!indexable.complete) {
      logger.warn('[sitemap] 质量审计接口不完整，本次不做 indexable 过滤（宁可多收录，也不漏掉游戏）');
    }
    const filterByIndexable = (entries) => (indexablePackages
      ? entries.filter((entry) => {
          const pkg = gamePkgFromUrl(entry.url);
          return Boolean(pkg) && indexablePackages.has(pkg);
        })
      : entries);
    const gameEntries = filterByIndexable(games.entries);
    const downloadEntries = filterByIndexable(downloads.entries);

    const [posts, albums, topics, categoryPages] = await Promise.all([
      fetchCommunityPostsFromFeed(),
      fetchHomeAlbumEntries(),
      fetchTopics(),
      fetchCategoryEntries(),
    ]);
    logger.log(`[sitemap] category pages: ${categoryPages.length}`);

    // 用户主页（/u/<name>）整节不收录：薄页 + 用户生成内容，收录只会稀释站点质量信号。
    // `/seo/sitemap/users` 接口保留给其它调用方，sitemap 不再抓取。
    const main = [
      ...buildStaticEntries('main'),
      ...categoryPages,
      ...gameEntries,
      ...downloadEntries,
    ];
    const community = [
      ...buildStaticEntries('community'),
      ...albums.entries,
      ...topics.entries,
      ...posts.entries,
    ];

    return {
      sections: { main, community },
      // games 源为空说明 API 基本不可用，调用方不应拿这份残缺结果覆盖已有静态文件。
      apiReachable: games.rawCount > 0,
      // 任一节抓取不完整（分页失败/接口报错）时不得落盘成静态快照，否则会把 URL 静默删掉。
      complete: {
        main: games.complete && indexable.complete && downloads.complete,
        community: posts.complete && albums.complete && topics.complete,
      },
      stats: {
        staticMain: MAIN_STATIC_PATHS.length,
        staticCommunity: COMMUNITY_STATIC_PATHS.length,
        categoryPages: categoryPages.length,
        games: gameEntries.length,
        downloadLandings: downloadEntries.length,
        gamesSkippedUnpublished: games.unpublishedSkipped,
        gamesSkippedByIndexable: games.entries.length - gameEntries.length,
        posts: posts.entries.length,
        albums: albums.entries.length,
        topics: topics.entries.length,
      },
    };
  }

  /**
   * 线上游戏总数（一次轻量请求）。用于静态文件的新鲜度校验：
   * 完整「运行时会生成多少条」只能靠真正跑一遍生成才能得到，而静态文件的存在意义正是
   * 不跑那一遍；游戏是全站最大的一节（约六成条目）且只有它有权威的 total，所以用它做信号。
   */
  async function getLiveGameTotal() {
    const data = extractList(await fetchJson('/seo/sitemap/games?page=1&pageSize=1'));
    const total = Number(data?.total || 0);
    return total > 0 ? total : null;
  }

  /**
   * 静态产物的 lastmod 补丁数据：一次轻量请求拿到线上游戏总数 + 最近更新的游戏。
   * 接口按 `updated_at` 倒序，所以晚于 `since` 的都排在前面，遇到第一条更旧的就截止。
   *
   * `complete=false` 表示首页装不下整个窗口（还有更老的更新没抓到），只是提示：
   * 能补的那部分照样补，剩余条目等下一次重建静态产物时自然刷新。
   */
  async function getRecentGameUpdates(sinceInput, limit = 1000) {
    const since = parseDate(sinceInput);
    // 补丁查询单独 no-store：它只拿「构建之后写入了什么」，缓存反而会让补丁恒滞后。
    const data = extractList(await fetchJson(`/seo/sitemap/games?page=1&pageSize=${limit}`, true));
    const total = Number(data?.total || 0) || null;
    if (!data || !since) return { total, games: [], complete: false };

    const list = Array.isArray(data.list) ? data.list : [];
    const games = [];
    for (const item of list) {
      const pkg = String(item?.pkg || '').trim();
      const updatedAt = parseDate(item?.updated_at);
      if (!pkg || !updatedAt) continue;
      if (updatedAt.getTime() <= since.getTime()) break;
      games.push({ pkg, lastModified: updatedAt });
    }
    return { total, games, complete: list.length < limit || games.length < list.length };
  }

  return {
    absolute,
    buildEntries,
    buildStaticEntries,
    getLiveGameTotal,
    getRecentGameUpdates,
    stats: { apiBaseUrl, siteUrl },
  };
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatLastModified(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

/**
 * 序列化为 sitemap XML。行格式与 Next 内置 MetadataRoute 的 sitemap 输出保持一致
 * （无缩进、priority 去掉多余小数位），避免切换实现后爬虫看到不同格式。
 */
export function serializeSitemapXml(entries, { buildTime } = {}) {
  const urls = Array.isArray(entries) ? entries : [];
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  if (buildTime) {
    lines.push(`<!-- buildTime: ${buildTime} urlCount: ${urls.length} -->`);
  }
  lines.push(`<urlset xmlns="${SITEMAP_NS}">`);
  for (const entry of urls) {
    lines.push('<url>');
    lines.push(`<loc>${escapeXml(entry.url)}</loc>`);
    const lastmod = formatLastModified(entry.lastModified);
    if (lastmod) lines.push(`<lastmod>${lastmod}</lastmod>`);
    if (entry.changeFrequency) lines.push(`<changefreq>${escapeXml(entry.changeFrequency)}</changefreq>`);
    if (entry.priority !== undefined && entry.priority !== null) {
      const priority = Number(entry.priority);
      if (Number.isFinite(priority)) lines.push(`<priority>${priority}</priority>`);
    }
    lines.push('</url>');
  }
  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

/**
 * 序列化为 sitemapindex（#269）。索引文件同样带 `<!-- buildTime … urlCount -->`
 * 注释头，urlCount 等于 `<sitemap>` 条数；`lastmod` 由调用方显式给（轮换方案见演进记录）。
 *
 * @param {Array<{url: string, lastModified?: Date|string}>} sitemaps
 */
export function serializeSitemapIndexXml(sitemaps, { buildTime } = {}) {
  const list = Array.isArray(sitemaps) ? sitemaps : [];
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  if (buildTime) {
    lines.push(`<!-- buildTime: ${buildTime} urlCount: ${list.length} -->`);
  }
  lines.push(`<sitemapindex xmlns="${SITEMAP_INDEX_NS}">`);
  for (const item of list) {
    lines.push('<sitemap>');
    lines.push(`<loc>${escapeXml(item.url)}</loc>`);
    const lastmod = formatLastModified(item.lastModified);
    if (lastmod) lines.push(`<lastmod>${lastmod}</lastmod>`);
    lines.push('</sitemap>');
  }
  lines.push('</sitemapindex>');
  return `${lines.join('\n')}\n`;
}

/**
 * 把静态产物里「构建之后又被更新过」的游戏条目的 <lastmod> 换成线上最新值。
 *
 * 静态文件是构建那一刻的快照：后台改了 SEO/文案/版本后，文件里的 lastmod 会一直停在
 * buildTime 之前，等于持续告诉爬虫「这个页面没变过」。全量重建要打几十个接口（实测约 10 s），
 * 这里只做文本级补丁——一次轻量请求拿到最近更新的游戏，就地覆写对应 `<url>` 块。
 *
 * 只动 `/app/` 详情页条目；补丁值来自 `updated_at`，不用「当前时间」糊弄。
 *
 * @param {string} xml 静态 sitemap 原文
 * @param {Array<{pkg: string, lastModified: Date|string}>} games 需要覆写的游戏
 * @returns {{xml: string, patched: number}}
 */
export function applyGameLastmodPatch(xml, games) {
  const patch = new Map();
  for (const game of Array.isArray(games) ? games : []) {
    const pkg = String(game?.pkg || '').trim();
    const lastmod = formatLastModified(game?.lastModified);
    if (!pkg || !lastmod) continue;
    patch.set(pkg, lastmod);
  }
  if (patch.size === 0) return { xml, patched: 0 };

  const output = [];
  let pendingPkg = null;
  let patched = 0;

  for (const line of String(xml || '').split('\n')) {
    const locMatch = /^\s*<loc>(.*)<\/loc>\s*$/.exec(line);
    if (locMatch) {
      const pkg = gamePkgFromLoc(locMatch[1]);
      pendingPkg = pkg && patch.has(pkg) ? pkg : null;
      output.push(line);
      continue;
    }

    if (pendingPkg) {
      if (/^\s*<lastmod>/.test(line)) {
        output.push(`<lastmod>${patch.get(pendingPkg)}</lastmod>`);
        pendingPkg = null;
        patched += 1;
        continue;
      }
      if (/^\s*<changefreq>|^\s*<priority>|^\s*<\/url>/.test(line)) {
        // 原条目没有 <lastmod>：按输出约定补在 <loc> 之后。
        output.push(`<lastmod>${patch.get(pendingPkg)}</lastmod>`);
        pendingPkg = null;
        patched += 1;
      }
    }

    output.push(line);
  }

  return { xml: output.join('\n'), patched };
}

function gamePkgFromLoc(loc) {
  const match = /\/app\/([^/?#]+)$/.exec(String(loc || ''));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** 读出静态文件的结构信息（不解析成对象，路由是原样直出）。 */
export function inspectStaticSitemap(xml) {
  const text = String(xml || '');
  const header = STATIC_SITEMAP_HEADER_PATTERN.exec(text);
  const locs = text.match(/<loc>/g);
  const gameLocs = text.match(/<loc>[^<]*\/app\//g);
  const isIndex = /<sitemapindex[\s>]/.test(text);
  const sitemapLocs = text.match(/<sitemap>\s*<loc>/g);
  return {
    kind: isIndex ? 'index' : 'urlset',
    wellFormed: isIndex
      ? text.startsWith('<?xml') && text.includes('<sitemapindex') && text.trimEnd().endsWith('</sitemapindex>')
      : text.startsWith('<?xml') && text.includes('<urlset') && text.trimEnd().endsWith('</urlset>'),
    buildTime: header ? header[1] : null,
    declaredCount: header ? Number(header[2]) : null,
    locCount: locs ? locs.length : 0,
    sitemapLocCount: sitemapLocs ? sitemapLocs.length : 0,
    gameLocCount: gameLocs ? gameLocs.length : 0,
  };
}

/**
 * 校验静态文件自身自洽：结构完整 + 注释头 urlCount 与条目数一致。
 * 索引文件（sitemapindex）的条目数是 `<sitemap><loc>` 的条数，不是 `<loc>` 总数。
 */
export function validateStaticSitemap(meta) {
  if (!meta?.wellFormed) {
    return {
      ok: false,
      reason: meta?.kind === 'index'
        ? 'XML 结构不完整（缺 <?xml / <sitemapindex> / </sitemapindex>）'
        : 'XML 结构不完整（缺 <?xml / <urlset> / </urlset>）',
    };
  }
  if (!meta.buildTime || !Number.isFinite(meta.declaredCount)) {
    return { ok: false, reason: '缺少 buildTime/urlCount 注释头' };
  }
  if (meta.declaredCount <= 0) return { ok: false, reason: `注释 urlCount=${meta.declaredCount} 非法` };
  const actual = meta.kind === 'index' ? meta.sitemapLocCount : meta.locCount;
  if (meta.declaredCount !== actual) {
    return { ok: false, reason: `注释 urlCount=${meta.declaredCount} 与文件条目数 ${actual} 不一致` };
  }
  return { ok: true, reason: `urlCount=${actual}（${meta.buildTime}）` };
}

/**
 * 新鲜度校验：静态文件里的游戏条目数与线上游戏总数偏差超过 limit 时判定过期。
 * 取不到线上总数时放行（静态文件是比「接口都挂了的运行时生成」更可靠的兜底）。
 */
export function checkStaticFreshness(meta, liveGameTotal, limit = STATIC_COUNT_DEVIATION_LIMIT) {
  if (!Number.isFinite(liveGameTotal) || liveGameTotal <= 0) {
    return { ok: true, skipped: true, reason: '未取到线上游戏总数，跳过新鲜度校验' };
  }
  const deviation = Math.abs(meta.gameLocCount - liveGameTotal) / liveGameTotal;
  const detail = {
    gameLocCount: meta.gameLocCount,
    liveGameTotal,
    deviation,
    limit,
    reason: `静态游戏条目 ${meta.gameLocCount} 条 vs 线上 ${liveGameTotal} 条，偏差 ${(deviation * 100).toFixed(1)}%`,
  };
  return deviation > limit ? { ok: false, ...detail } : { ok: true, ...detail };
}

/**
 * 静态产物的年龄闸：buildTime 距今超过 `maxAgeHours` 即判定过期。
 *
 * 为什么必须卡这一道：静态快照是构建那一刻的全量目录，一旦构建流水线停摆，
 * 「条数偏差 5%」在日增几十条的量级上要几十天才会触发，而爬虫每天都在读这份旧快照。
 * 口径与 `系统/索引/growth/sitemap-audit.mjs` 的 `MAX_AGE_HOURS` 保持一致（24h），
 * 不在这里另算一套。
 *
 * buildTime 缺失或不可解析一律判过期：宁可多花一次运行时重建，也不拿来历不明的快照当真。
 * 未来时间（时钟偏差）不算过期。
 *
 * @param {{buildTime?: string|null}} meta `inspectStaticSitemap` 的返回
 * @param {number} [now] 当前时间戳（毫秒），测试可注入
 * @param {number} [maxAgeHours]
 * @returns {{ok: boolean, reason: string, ageHours: number}} 取不到 buildTime 时 ageHours 为 Infinity
 */
export function checkStaticAge(meta, now = Date.now(), maxAgeHours = STATIC_MAX_AGE_HOURS) {
  const limit = Number.isFinite(maxAgeHours) && maxAgeHours > 0 ? maxAgeHours : STATIC_MAX_AGE_HOURS;
  const buildTime = meta?.buildTime;
  const parsed = Date.parse(buildTime);
  if (typeof buildTime !== 'string' || !buildTime || Number.isNaN(parsed)) {
    return {
      ok: false,
      reason: `buildTime 缺失或不可解析（${buildTime === null || buildTime === undefined ? '无' : buildTime}），无法确认产物年龄`,
      ageHours: Number.POSITIVE_INFINITY,
    };
  }
  const ageHours = (Number(now) - parsed) / 3_600_000;
  if (!Number.isFinite(ageHours)) {
    return { ok: false, reason: `buildTime ${buildTime} 的年龄无法计算`, ageHours: Number.POSITIVE_INFINITY };
  }
  if (ageHours > limit) {
    return {
      ok: false,
      reason: `buildTime ${buildTime} 已 ${Math.round(ageHours)} 小时（上限 ${limit}h）`,
      ageHours,
    };
  }
  return { ok: true, reason: `buildTime ${buildTime}（${Math.round(ageHours)}h 前，上限 ${limit}h）`, ageHours };
}
