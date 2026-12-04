/**
 * 游戏包名大小写归一。
 *
 * 背景（2026-12-04）：`/seo/game-page` 与 `/game/details` 都按包名精确匹配且区分大小写，
 * 所以 `/app/com.projectmoon.limbuscompany` 直接 404，而 `/app/com.ProjectMoon.LimbusCompany`
 * 正常。搜索引擎里的引用多为全小写，等于每条外链都落到「页面已下线」。
 *
 * 数据来源：目录接口 `/seo/sitemap/games`（与 `/seo/audit/games` 同为全量应用集合，
 * 2026-12-04 实测 5394 条）。这里按 `pkg.toLowerCase()` 建索引，命中且写法不同时由
 * middleware 301 到目录里的原写包名；索引只在本进程内存里缓存 30 分钟，不引入新存储。
 *
 * 本文件不依赖 Node API，middleware（Node/Edge）与页面、单测可共用。
 */

/** 目录接口单页上限（接口契约：默认 500，最大 1000）。 */
export const CATALOG_PAGE_SIZE = 1000;
/** 全量目录的分页硬上限，防上游 total 异常时无限翻页。 */
export const CATALOG_MAX_PAGES = 50;
/** 索引缓存时长；与 sitemap 运行时缓存同量级。 */
export const INDEX_TTL_MS = 30 * 60 * 1000;
/** 目录抓取失败后的冷却，避免上游抖动时每个请求都重试一遍。 */
export const INDEX_FAILURE_BACKOFF_MS = 60 * 1000;

const CATALOG_TIMEOUT_MS = 8000;
const CATALOG_CONCURRENCY = 3;
const LOG_PREFIX = '[game-pkg-canonical]';

export type GamePkgCatalogItem = {
  pkg?: unknown;
  /** 目录展示名（Google Play 原名，部分条目已带中文名）。 */
  name?: unknown;
  is_deleted?: unknown;
};

/** 目录条目：包名 + 展示名，供帖内匹配等只读场景复用同一份目录数据。 */
export type GamePkgCatalogEntry = {
  pkg: string;
  name: string;
};

export type GamePkgDuplicateGroup = {
  lower: string;
  packages: string[];
};

export type GamePkgIndex = {
  /** lowercase pkg → 目录原写 pkg。 */
  byLower: Map<string, string>;
  /** 目录条目（包名 + 展示名），供不需要再抓一次目录的只读功能复用。 */
  entries: GamePkgCatalogEntry[];
  /** 仅「只差大小写」的重复包名，正常应为空；用于数据体检与单测。 */
  duplicateGroups: GamePkgDuplicateGroup[];
};

export function isCanonicalPackageName(input: string): boolean {
  return /^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(input);
}

function isDeletedItem(item: GamePkgCatalogItem): boolean {
  const value = item?.is_deleted;
  return value === true || Number(value) === 1;
}

/**
 * 用目录条目建 pkgLower 索引。
 *
 * 重复时（仅差大小写的两个条目）canonical 取字典序最小者：稳定、与分页顺序无关，
 * 单测里把这条规则钉死。2026-12-04 全量目录实测 0 组重复。
 */
export function buildGamePkgIndex(items: Iterable<GamePkgCatalogItem>): GamePkgIndex {
  const groups = new Map<string, string[]>();
  const namesByPkg = new Map<string, string>();
  for (const item of items) {
    const pkg = String(item?.pkg ?? '').trim();
    if (!pkg || isDeletedItem(item)) continue;
    const name = String(item?.name ?? '').trim();
    if (name && !namesByPkg.has(pkg)) namesByPkg.set(pkg, name);
    const lower = pkg.toLowerCase();
    const packages = groups.get(lower);
    if (packages) {
      if (!packages.includes(pkg)) packages.push(pkg);
    } else {
      groups.set(lower, [pkg]);
    }
  }

  const byLower = new Map<string, string>();
  const entries: GamePkgCatalogEntry[] = [];
  const duplicateGroups: GamePkgDuplicateGroup[] = [];
  for (const [lower, packages] of groups) {
    packages.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    byLower.set(lower, packages[0]);
    // 同名包名只在大小写上有差异时，优先用 canonical 条目自己的展示名。
    const name = packages.map((pkg) => namesByPkg.get(pkg) || '').find(Boolean) || '';
    entries.push({ pkg: packages[0], name });
    if (packages.length > 1) duplicateGroups.push({ lower, packages: [...packages] });
  }

  return { byLower, entries, duplicateGroups };
}

/** 命中返回目录原写包名；未命中或输入不是合法包名时返回 null。 */
export function resolveCanonicalGamePkg(
  index: GamePkgIndex | null | undefined,
  input: unknown,
): string | null {
  if (!index) return null;
  const pkg = String(input ?? '').trim();
  if (!isCanonicalPackageName(pkg)) return null;
  return index.byLower.get(pkg.toLowerCase()) ?? null;
}

/**
 * 是否需要对 `input` 发 301。写法完全一致时返回 false：
 * 这是防自跳循环的唯一判据，canonical 的写法一定等于它自己。
 */
export function shouldRedirectGamePkg(
  input: unknown,
  canonical: string | null | undefined,
): canonical is string {
  if (!canonical) return false;
  return String(input ?? '').trim() !== canonical;
}

type CatalogPage = {
  list: GamePkgCatalogItem[];
  total: number;
  pageSize: number;
};

export type FetchGamePkgIndexOptions = {
  apiBaseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  concurrency?: number;
};

async function fetchCatalogPage(
  baseUrl: string,
  page: number,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<CatalogPage> {
  const url = `${baseUrl}/seo/sitemap/games?page=${page}&pageSize=${CATALOG_PAGE_SIZE}`;
  const response = await fetchImpl(url, {
    headers: { 'x-tracking-skip': '1', 'x-client-platform': 'web' },
    signal:
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined,
  });
  if (!response.ok) {
    throw new Error(`目录接口失败: page=${page} status=${response.status}`);
  }
  const payload = await response.json().catch(() => null);
  const data = payload?.data;
  if (payload?.code !== 0 || !Array.isArray(data?.list)) {
    throw new Error(`目录接口返回异常: page=${page} code=${payload?.code}`);
  }
  return {
    list: data.list,
    total: Number(data.total) || 0,
    pageSize: Number(data.pageSize) || CATALOG_PAGE_SIZE,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * 抓全量游戏目录并建索引。任一页失败直接抛错：残缺索引只可能漏掉跳转，
 * 但把「不完整」当成正常缓存 30 分钟会让漏跳转持续更久，不如快速失败。
 */
export async function fetchGamePkgIndex(
  options: FetchGamePkgIndexOptions,
): Promise<GamePkgIndex> {
  const baseUrl = String(options.apiBaseUrl || '').replace(/\/+$/, '');
  if (!baseUrl) throw new Error('缺少目录接口地址');
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CATALOG_TIMEOUT_MS;
  const concurrency = options.concurrency ?? CATALOG_CONCURRENCY;

  const first = await fetchCatalogPage(baseUrl, 1, fetchImpl, timeoutMs);
  const pageSize = Math.max(1, first.pageSize);
  const totalPages = Math.min(
    CATALOG_MAX_PAGES,
    Math.max(1, Math.ceil(first.total / pageSize)),
  );
  if (totalPages === 1) return buildGamePkgIndex(first.list);

  const rest = await mapWithConcurrency(
    Array.from({ length: totalPages - 1 }, (_, index) => index + 2),
    concurrency,
    (page) => fetchCatalogPage(baseUrl, page, fetchImpl, timeoutMs),
  );

  return buildGamePkgIndex([
    ...first.list,
    ...rest.flatMap((page) => page.list),
  ]);
}

export type GamePkgIndexCache = {
  get(): Promise<GamePkgIndex | null>;
};

/**
 * 带 TTL、失败冷却与并发去重的索引缓存。loader 失败时返回 null（调用方维持原路由行为）。
 */
export function createGamePkgIndexCache(
  loader: () => Promise<GamePkgIndex>,
  options: { ttlMs?: number; failureBackoffMs?: number; now?: () => number } = {},
): GamePkgIndexCache {
  const ttlMs = options.ttlMs ?? INDEX_TTL_MS;
  const failureBackoffMs = options.failureBackoffMs ?? INDEX_FAILURE_BACKOFF_MS;
  const now = options.now ?? (() => Date.now());

  let entry: { index: GamePkgIndex; expiresAt: number } | null = null;
  let inflight: Promise<GamePkgIndex | null> | null = null;
  let failureUntil = 0;
  let lastErrorLoggedAt = 0;

  return {
    async get() {
      const current = now();
      if (entry && entry.expiresAt > current) return entry.index;
      if (current < failureUntil) return null;
      if (inflight) return inflight;

      const promise = (async (): Promise<GamePkgIndex | null> => {
        try {
          const index = await loader();
          entry = { index, expiresAt: now() + ttlMs };
          failureUntil = 0;
          return index;
        } catch (error) {
          failureUntil = now() + failureBackoffMs;
          // 冷却期内只打一条，避免每个请求刷屏。
          if (now() - lastErrorLoggedAt >= failureBackoffMs) {
            lastErrorLoggedAt = now();
            console.warn(`${LOG_PREFIX} 目录索引不可用，包名大小写跳转暂停`, {
              error: error instanceof Error ? error.message : String(error),
            });
          }
          return null;
        }
      })();

      inflight = promise;
      try {
        return await promise;
      } finally {
        if (inflight === promise) inflight = null;
      }
    },
  };
}

function resolveDefaultApiBaseUrl(): string {
  const appEnv = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();
  return (
    process.env.API_BASE_URL ||
    (appEnv === 'production'
      ? process.env.API_BASE_URL_PROD || 'https://api.hk.apks.cc'
      : process.env.API_BASE_URL_DEV || 'http://127.0.0.1:9527')
  ).replace(/\/+$/, '');
}

let defaultCache: GamePkgIndexCache | null = null;

function getDefaultCache(): GamePkgIndexCache {
  if (!defaultCache) {
    defaultCache = createGamePkgIndexCache(() =>
      fetchGamePkgIndex({ apiBaseUrl: resolveDefaultApiBaseUrl() }),
    );
  }
  return defaultCache;
}

/**
 * 进程内共享的目录索引（30 分钟 TTL、失败冷却）。
 *
 * 帖内匹配只需要目录的「包名 + 展示名」，复用 middleware 已经在抓的同一份
 * `/seo/sitemap/games`，不新增上游数据源。索引不可用时返回 null，调用方隐藏模块。
 */
export async function getDefaultGamePkgIndex(): Promise<GamePkgIndex | null> {
  return getDefaultCache().get();
}

/** middleware 入口：返回目录原写包名；索引不可用时返回 null（不跳转，行为与改动前一致）。 */
export async function resolveGamePkgCase(input: unknown): Promise<string | null> {
  const index = await getDefaultGamePkgIndex();
  return resolveCanonicalGamePkg(index, input);
}
