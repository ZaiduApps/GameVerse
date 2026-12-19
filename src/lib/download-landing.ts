/**
 * 直达下载落地页（#179）的全部纯逻辑。
 *
 * 三件事都放在这里，路由与页面只做取数/渲染：
 * 1. `DOWNLOAD_LANDING_MODE` 三档开关（默认 `off`，未知值一律按 `off`）；
 * 2. `shouldShowLanding`：判断一次下载请求是不是「外部浏览器导航」，决定是否先落页；
 * 3. `resolveDownloadPagePath`：落地页路径与 `x-ac-path` 归因值；
 * 4. 落地页的资源匹配与展示口径（全部复用 #180 的 `buildGameTrustItems`）。
 *
 * 纯函数不读 env、不碰 Next Runtime，node:test 可以直接 import。
 */

import { normalizeResourceSignature } from '@/lib/game-resource-signature';
import { readCardDownloadSurface } from '@/lib/card-download-entry';
import { buildGameTrustItems, type GameTrustItem } from '@/lib/game-trust-strip';
import { isDownloadChannelId, resolveDownloadRedirectId } from '@/lib/game-download-redirect';
import { resolveGameName } from '@/lib/game-display-name';
import {
  absoluteUrl,
  buildSeoDescription,
  buildSeoTitle,
  clampSeoDescription,
  normalizeSeoAssetUrl,
  normalizeText,
  sanitizeSeoText,
} from '@/lib/seo';
import type { ApiDownloadResource, ApiGameDetail, ApiRecommendedGame } from '@/types';

export type DownloadLandingMode = 'off' | 'external' | 'all';

/** 只认三个值；空值、拼错、大小写之外的一律退回最安全的 `off`。 */
export function resolveDownloadLandingMode(raw: unknown): DownloadLandingMode {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (value === 'external' || value === 'all') return value;
  return 'off';
}

/** NextRequest 的结构子集：测试里传普通对象即可，不依赖 Next 运行时。 */
export interface DownloadLandingRequestLike {
  headers?: { get(name: string): string | null } | null;
  url?: string | null;
}

function readHeader(request: DownloadLandingRequestLike | null | undefined, name: string): string {
  try {
    return String(request?.headers?.get(name) || '').trim();
  } catch {
    return '';
  }
}

function parseRequestUrl(request: DownloadLandingRequestLike | null | undefined): URL | null {
  const raw = String(request?.url || '').trim();
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function hasConfirmFlag(request: DownloadLandingRequestLike | null | undefined): boolean {
  return parseRequestUrl(request)?.searchParams.get('confirm') === '1';
}

/** 取代理链里的第一个 host（`a, b` 只认 `a`），去端口、转小写；空值/非法值返回空串。 */
function normalizeHostValue(raw: string): string {
  const first = String(raw || '').split(',')[0].trim();
  if (!first) return '';
  try {
    // 交给 URL 解析：同时处理 `apks.cc:443` 与 IPv6 的 `[::1]:3002`。
    return new URL(`http://${first}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 请求对外可见的 host，按可信度排序：
 * `x-forwarded-host`（反代/隧道后 `request.url` 是内网地址）→ `host` 头 → `request.url`（本地/单测兜底）。
 *
 * 只取 hostname、不含端口：生产 Referer 常省略端口，比带端口的 host 更稳。
 */
export function resolveRequestHost(
  request: DownloadLandingRequestLike | null | undefined,
): string {
  const forwarded = normalizeHostValue(readHeader(request, 'x-forwarded-host'));
  if (forwarded) return forwarded;
  const host = normalizeHostValue(readHeader(request, 'host'));
  if (host) return host;
  return parseRequestUrl(request)?.hostname.toLowerCase() || '';
}

/** 站内详情页的 Referer：与请求同 host 且 pathname 以 `/app/` 开头。跨域 Referer 不算站内。 */
function isInternalDetailReferer(referer: string, requestHost: string): boolean {
  if (!referer || !requestHost) return false;
  try {
    const parsed = new URL(referer);
    if (parsed.hostname.toLowerCase() !== requestHost) return false;
    return parsed.pathname.startsWith('/app/');
  } catch {
    return false;
  }
}

/**
 * 是否把这次下载请求先送到落地页。
 *
 * - `off`：恒 false（默认，线上行为与改动前完全一致）；
 * - `external`：只接外部浏览器导航。四条同时满足才落页：
 *   ① `Accept` 含 `text/html`；② `Sec-Fetch-Dest` 是 `document`（缺失按浏览器导航处理）；
 *   ③ Referer 不是站内详情页；④ 没有 `confirm=1`；
 * - `all`：忽略第 ③ 条（站内详情页点击也先落页），其余不变。
 *
 * `confirm=1` 恒不落页：那是落地页「继续下载」按钮发出的请求，再落回去会形成回环。
 */
export function shouldShowLanding(
  request: DownloadLandingRequestLike | null | undefined,
  mode: DownloadLandingMode,
): boolean {
  if (mode === 'off') return false;

  const accept = readHeader(request, 'accept');
  if (!/text\/html/i.test(accept)) return false;

  // 缺失按浏览器导航处理；其它值（empty / image / script / iframe）都不是顶层导航。
  const destination = readHeader(request, 'sec-fetch-dest').toLowerCase();
  if (destination && destination !== 'document') return false;

  if (hasConfirmFlag(request)) return false;

  if (
    mode === 'external' &&
    isInternalDetailReferer(readHeader(request, 'referer'), resolveRequestHost(request))
  ) {
    return false;
  }

  return true;
}

export interface DownloadLandingTarget {
  /** 307 的 Location，同时是落地页分支的 `x-ac-path`。 */
  path: string;
  /** 本次请求签发的 `x-ac-path`：从落地页点的仍是落地页，站内其余入口仍是详情页。 */
  pagePath: string;
}

/** 从落地页发出的请求（落地页 Referer 或 `confirm=1`）都按落地页归因。 */
function isFromLandingPage(
  request: DownloadLandingRequestLike | null | undefined,
  landingPath: string,
): boolean {
  if (hasConfirmFlag(request)) return true;
  const referer = readHeader(request, 'referer');
  if (!referer) return false;
  try {
    return new URL(referer).pathname === landingPath;
  } catch {
    return false;
  }
}

/**
 * 产出落地页路径与归因值。id / channelId 不合法时返回 null，路由继续走原 302 逻辑。
 *
 * id 保持入口原样（包名或 24 位 id），与详情页 `/app/[id]` 的两种形态一致；
 * 落地页拿到数据后再用真实 pkg 生成 canonical 与「继续下载」链接。
 */
export function resolveDownloadPagePath(
  id: unknown,
  channelId: unknown,
  request?: DownloadLandingRequestLike | null,
): DownloadLandingTarget | null {
  const resolvedId = resolveDownloadRedirectId(id);
  const channel = String(channelId ?? '').trim();
  if (!resolvedId || !isDownloadChannelId(channel)) return null;

  const path = `/download/${encodeURIComponent(resolvedId.value)}/${encodeURIComponent(channel)}`;
  const pagePath = isFromLandingPage(request, path)
    ? path
    : `/app/${encodeURIComponent(resolvedId.value)}`;
  return { path, pagePath };
}

function resourceChannelId(resource: ApiDownloadResource | null | undefined): string {
  return (
    String(resource?.channel?._id || '').trim() ||
    String(resource?.channel_id || '').trim()
  );
}

/**
 * 按渠道匹配资源。同一渠道存在多条时优先 `is_latest_version`，其次 `status=1`，
 * 再退到第一条——详情接口正常只会返回一条，这里只是不让脏数据把匹配变成随机。
 */
export function selectLandingResource(
  resources: ApiDownloadResource[] | null | undefined,
  channelId: unknown,
): ApiDownloadResource | null {
  const target = String(channelId ?? '').trim();
  if (!target) return null;

  const matches = (Array.isArray(resources) ? resources : []).filter(
    (resource) => resourceChannelId(resource) === target,
  );
  if (matches.length === 0) return null;

  return (
    matches.find((resource) => resource?.is_latest_version === true) ||
    matches.find((resource) => Number(resource?.status ?? 1) === 1) ||
    matches[0]
  );
}

export interface DownloadLandingTroubleshootingLink {
  label: string;
  href: string;
}

/**
 * 用户自选的五类排障入口（Web 无法自动识别设备侧安装失败，不做「智能判断」）。
 * 网络中断没有独立章节，落到覆盖「下载失败」的解析包错误一节。
 */
export function buildInstallTroubleshootingLinks(): DownloadLandingTroubleshootingLink[] {
  return [
    { label: '网络中断 / 下载失败', href: '/help/install#parse_error' },
    { label: '存储空间不足', href: '/help/install#storage_full' },
    { label: '安装包损坏 / 签名冲突', href: '/help/install#install_failed' },
    { label: '安装权限被拒', href: '/help/install#permission' },
    { label: '其它问题', href: '/submit-resource' },
  ];
}

export interface DownloadLandingRecommendedGame {
  key: string;
  name: string;
  meta: string;
  icon: string;
  href: string;
}

const RECOMMENDED_META_SUMMARY_MAX = 60;
const RECOMMENDED_GAMES_DEFAULT_LIMIT = 6;

function formatRecommendedRating(star: unknown): string {
  const value = Number(star);
  if (!Number.isFinite(value) || value <= 0) return '';
  return `${value.toFixed(1)} 分`;
}

function clampRecommendedSummary(input?: string | null): string {
  const text = sanitizeSeoText(input);
  if (!text || text.length <= RECOMMENDED_META_SUMMARY_MAX) return text;
  return `${text.slice(0, RECOMMENDED_META_SUMMARY_MAX - 1).trim()}…`;
}

/**
 * 推荐游戏卡片模型：剔除当前游戏（`_id` 或 pkg 相同）、按 pkg 去重、最多 `limit` 条。
 * 评分与简介都来自接口真实字段，简介缺失时才退回中性文案「同类游戏推荐」。
 */
export function buildDownloadLandingRecommendedGames(
  items: ApiRecommendedGame[] | null | undefined,
  current: { _id?: unknown; pkg?: unknown } | null | undefined,
  limit = RECOMMENDED_GAMES_DEFAULT_LIMIT,
): DownloadLandingRecommendedGame[] {
  const max =
    typeof limit === 'number' && Number.isFinite(limit) && limit > 0
      ? Math.floor(limit)
      : limit === 0
        ? 0
        : RECOMMENDED_GAMES_DEFAULT_LIMIT;
  if (max <= 0) return [];

  const currentId = normalizeText(current?._id == null ? '' : String(current._id));
  const currentPkg = normalizeText(current?.pkg == null ? '' : String(current.pkg)).toLowerCase();
  const seenPackages = new Set<string>();
  const result: DownloadLandingRecommendedGame[] = [];

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const pkg = normalizeText(String(item.pkg ?? ''));
    if (!pkg) continue;
    const itemId = normalizeText(String(item._id ?? ''));
    const normalizedPkg = pkg.toLowerCase();
    if ((currentId && itemId === currentId) || (currentPkg && normalizedPkg === currentPkg)) {
      continue;
    }
    if (seenPackages.has(normalizedPkg)) continue;
    seenPackages.add(normalizedPkg);

    const name = normalizeText(String(item.name ?? '')) || pkg;
    const rating = formatRecommendedRating(item.star);
    const summary = clampRecommendedSummary(item.summary);
    const meta = rating ? `${rating} · ${summary || '同类游戏推荐'}` : summary || '同类游戏推荐';
    result.push({
      key: normalizedPkg,
      name,
      meta,
      icon: String(item.icon || '').trim(),
      href: `/app/${encodeURIComponent(pkg)}`,
    });
    if (result.length >= max) break;
  }

  return result;
}

export interface DownloadLandingView {
  gameName: string;
  icon: string;
  pkg: string;
  channelId: string;
  channelName: string;
  version: string;
  sizeText: string;
  updatedText: string;
  sourceLabel: string;
  /** 当前渠道的 SHA-256 前 12 位；没有合法校验值时为空串。 */
  signatureShort: string;
  /** 完整校验值，供复制/比对；没有时为空串。 */
  signature: string;
  trustItems: GameTrustItem[];
  summary: string;
  tags: string[];
  developer: string;
  channelDescription: string;
  screenshots: string[];
  recommendedGames: DownloadLandingRecommendedGame[];
  canonicalPath: string;
  detailHref: string;
  continueHref: string;
  troubleshooting: DownloadLandingTroubleshootingLink[];
}

export interface DownloadLandingViewInput {
  app: ApiGameDetail | null | undefined;
  resources?: ApiDownloadResource[] | null;
  channelId: unknown;
  /** URL 里的原始标识（包名或 24 位 id），app.pkg 缺失时用它兜底。 */
  fallbackId?: string | null;
  /** 列表卡直下（#315）的 `surface=list`；其它来源为空。 */
  surface?: unknown;
  recommendedGames?: ApiRecommendedGame[] | null;
}

/**
 * 落地页视图模型。渠道匹配不到返回 null，由页面渲染「该渠道暂不可用」而不是空壳。
 *
 * 版本/包大小优先取渠道资源本身，再回落到应用级字段；日期/来源/校验值口径全部
 * 交给 `buildGameTrustItems`，页面不再另算一套。
 */
export function buildDownloadLandingView(
  input: DownloadLandingViewInput,
): DownloadLandingView | null {
  const app = input.app;
  if (!app) return null;

  const resource = selectLandingResource(input.resources, input.channelId);
  if (!resource) return null;

  const pkg = String(app.pkg || input.fallbackId || '').trim();
  const channelId = String(input.channelId ?? '').trim();
  if (!pkg || !isDownloadChannelId(channelId)) return null;

  const resources = Array.isArray(input.resources) ? input.resources : [];
  const resourceSize =
    typeof resource.size === 'number' && Number.isFinite(resource.size) && resource.size > 0
      ? resource.size
      : app.file_size;

  const trustItems = buildGameTrustItems({
    version: resource.version || app.version,
    fileSize: resourceSize,
    updatedAt: app.latest_at,
    sourceType: app.source_type,
    resources,
  });
  // 展示口径与 #180 完全一致：buildGameTrustItems 已过滤 VARY 等占位版本，缺项直接为空。
  const trustValue = (key: GameTrustItem['key']) =>
    trustItems.find((item) => item.key === key)?.value || '';

  const signature = normalizeResourceSignature(resource.signature);
  // 落地页自身作为可收录页：canonical 自指（不含 query），详情页链接独立。
  const detailHref = `/app/${encodeURIComponent(pkg)}`;
  const canonicalPath = `/download/${encodeURIComponent(pkg)}/${encodeURIComponent(channelId)}`;
  // 列表卡进来的来源位要跟着「继续下载」回到 302 入口，否则落地页会把 list 归因冲掉。
  const cardSurface = readCardDownloadSurface(input.surface);
  const continueQuery = cardSurface ? `confirm=1&surface=${cardSurface}` : 'confirm=1';

  const summary = clampSeoDescription(sanitizeSeoText(app.summary || app.description), 160);
  const tags = Array.from(
    new Set(
      (Array.isArray(app.tags) ? app.tags : [])
        .map((tag) => sanitizeSeoText(tag))
        .filter(Boolean),
    ),
  ).slice(0, 6);
  const developer = normalizeText(app.developer);
  const channelDescription = normalizeText(resource.channel?.description);
  const screenshots = (Array.isArray(app.detail_images) ? app.detail_images : [])
    .map((item) => normalizeText(item))
    .filter(Boolean)
    .slice(0, 8);
  const recommendedGames = buildDownloadLandingRecommendedGames(
    input.recommendedGames,
    { _id: app._id, pkg },
    RECOMMENDED_GAMES_DEFAULT_LIMIT,
  );

  return {
    gameName: resolveGameName(app) || pkg,
    icon: String(app.icon || '').trim(),
    pkg,
    channelId,
    channelName: String(resource.channel?.name || '').trim(),
    version: trustValue('version'),
    sizeText: trustValue('size'),
    updatedText: trustValue('updated'),
    sourceLabel: trustValue('source'),
    signatureShort: signature ? signature.slice(0, 12) : '',
    signature,
    trustItems,
    summary,
    tags,
    developer,
    channelDescription,
    screenshots,
    recommendedGames,
    canonicalPath,
    detailHref,
    continueHref: `${detailHref}/download/${encodeURIComponent(channelId)}?${continueQuery}`,
    troubleshooting: buildInstallTroubleshootingLinks(),
  };
}

export interface DownloadLandingMetadataInput {
  /** 用于拼 canonical 的包名（或入口原始标识）。 */
  pkg?: unknown;
  channelId?: unknown;
  gameName?: unknown;
  channelName?: unknown;
  version?: unknown;
  sizeText?: unknown;
  updatedText?: unknown;
  summary?: unknown;
  tags?: unknown;
  siteName?: unknown;
  heroImage?: unknown;
  /** `false` 时按不可收录处理（失败页/无效页）。 */
  indexable?: unknown;
}

const DEFAULT_SITE_NAME = 'APKScc';
const NO_INDEX_DESCRIPTION = '该下载渠道暂不可用或游戏信息暂未获取到，请返回游戏详情页查看其它下载渠道。';
const PLACEHOLDER_COPY_PATTERN = /未知|暂无/;

/**
 * 落地页 metadata：可收录页输出自指 canonical + index, follow + Software 结构化描述；
 * 失败页/无效页（`indexable: false` 或缺 pkg/gameName）回落 `noindex, follow` 与详情页 canonical。
 */
export function buildDownloadLandingMetadata(input: DownloadLandingMetadataInput = {}) {
  const pkg = String(input.pkg || '').trim();
  const channelId = String(input.channelId || '').trim();
  const gameName = sanitizeSeoText(String(input.gameName ?? ''));
  const channelName = sanitizeSeoText(String(input.channelName ?? ''));
  const siteName = sanitizeSeoText(String(input.siteName ?? '')) || DEFAULT_SITE_NAME;
  const indexable = input.indexable !== false && Boolean(pkg && gameName);

  if (!indexable) {
    const canonical = pkg ? `/app/${encodeURIComponent(pkg)}` : '/app';
    return {
      title: { absolute: buildSeoTitle(gameName ? `${gameName}下载` : '游戏下载', siteName) },
      description: NO_INDEX_DESCRIPTION,
      alternates: { canonical },
      robots: { index: false, follow: true },
    };
  }

  const channelSuffix = channelName ? `（${channelName}）` : '';
  const canonicalPath = `/download/${encodeURIComponent(pkg)}/${encodeURIComponent(channelId)}`;
  const title = buildSeoTitle(
    `${gameName}下载${channelSuffix}_${gameName}安卓版APK下载`,
    siteName,
  );
  // 可选字段带「未知/暂无」占位词时整项丢弃，宁可不写也不把占位词带进 meta description。
  const rawVersion = sanitizeSeoText(String(input.version ?? ''));
  const rawSizeText = sanitizeSeoText(String(input.sizeText ?? ''));
  const rawUpdatedText = sanitizeSeoText(String(input.updatedText ?? ''));
  const rawSummary = sanitizeSeoText(String(input.summary ?? ''));
  const version = PLACEHOLDER_COPY_PATTERN.test(rawVersion) ? '' : rawVersion;
  const sizeText = PLACEHOLDER_COPY_PATTERN.test(rawSizeText) ? '' : rawSizeText;
  const updatedText = PLACEHOLDER_COPY_PATTERN.test(rawUpdatedText) ? '' : rawUpdatedText;
  const summary = PLACEHOLDER_COPY_PATTERN.test(rawSummary) ? '' : rawSummary;
  const tags = Array.from(
    new Set(
      (Array.isArray(input.tags) ? input.tags : [])
        .map((tag) => sanitizeSeoText(String(tag ?? '')))
        .filter((tag) => tag && !PLACEHOLDER_COPY_PATTERN.test(tag)),
    ),
  );
  const facts = [
    version ? `版本 ${version}` : '',
    sizeText ? `包大小 ${sizeText}` : '',
    updatedText ? `更新日期 ${updatedText}` : '',
  ].filter(Boolean);
  const lead = `${gameName}${channelSuffix}安卓版APK下载${facts.length ? `，${facts.join('，')}` : ''}`;
  const description = buildSeoDescription(
    lead,
    [
      summary,
      tags.length ? `游戏标签：${tags.join('、')}` : '',
      `${gameName}安卓APK下载，提供版本与安装包校验信息`,
    ],
    { max: 155 },
  );
  const keywords = Array.from(
    new Set(
      [
        gameName,
        `${gameName}下载`,
        `${gameName}安卓版`,
        `${gameName}APK下载`,
        channelName,
        channelName ? `${gameName}${channelName}` : '',
        ...tags,
      ]
        .map((item) => sanitizeSeoText(item))
        .filter(Boolean),
    ),
  ).slice(0, 20);
  const canonicalUrl = absoluteUrl(canonicalPath);
  const heroUrl = normalizeSeoAssetUrl(String(input.heroImage || ''));
  const openGraphImages = heroUrl
    ? [{ url: heroUrl, width: 1200, height: 630, alt: gameName }]
    : [];

  return {
    title: { absolute: title },
    description,
    keywords,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large' as const,
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    alternates: {
      canonical: canonicalPath,
      languages: {
        'zh-CN': canonicalPath,
        'x-default': canonicalPath,
      },
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'website' as const,
      locale: 'zh_CN',
      siteName,
      images: openGraphImages,
    },
    twitter: {
      card: 'summary_large_image' as const,
      title,
      description,
      images: heroUrl ? [heroUrl] : [],
    },
  };
}
