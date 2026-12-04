import { trackedApiFetch, type TrackedFetchInit } from '@/lib/api';
import { authedFetch } from '@/lib/authed-fetch';
import { resolveGameName } from '@/lib/game-display-name';
import { decodeRouteSegment, isCommunityPostId, isCommunityTopicIdentifier } from '@/lib/route-identifier';
import { buildTrackingHeaders } from '@/lib/tracking-headers';
import type { CommunityPost } from '@/types';

const FALLBACK_AVATAR = '/favicon.ico';
const MONGO_OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

export interface CommunityTopicItem {
  _id: string;
  name: string;
  slug: string;
  type?: 'event' | 'game' | 'general';
  is_official?: boolean;
  app_id?: null | string;
  description?: string;
  icon?: string;
  cover?: string;
  status?: 'active' | 'disabled';
  post_count?: number;
  followers_count?: number;
  heat_score?: number;
  last_post_at?: null | string;
  last_activity_at?: null | string;
  is_locked?: boolean;
  is_recommended?: boolean;
  announcement?: string;
  pinned_post_id?: null | string;
  moderator_ids?: string[];
  moderator_infos?: Array<{
    _id: string;
    username?: string;
    name?: string;
    avatar?: string;
  }>;
  app_info?: {
    _id?: string;
    name?: string;
    pkg?: string;
    icon?: string;
    summary?: string;
    metadata?: {
      region?: string;
      chs?: string;
      cht?: string;
      en?: string;
    } | null;
  } | null;
}

export interface ApiCommunityPost {
  _id?: string;
  author_id?: string;
  author_type?: string;
  author_username?: string;
  title?: string;
  summary?: string;
  content?: string;
  cover?: string;
  display_cover?: string;
  media_urls?: string[];
  preview_images?: string[];
  source?: string;
  author_name?: string;
  author_avatar?: string;
  like_count?: number;
  dislike_count?: number;
  comment_count?: number;
  view_count?: number;
  publish_at?: string;
  last_commented_at?: string;
  created_at?: string;
  updated_at?: string;
  app_info?: {
    _id?: string;
    name?: string;
    pkg?: string;
    icon?: string;
    summary?: string;
    metadata?: {
      region?: string;
      chs?: string;
      cht?: string;
      en?: string;
    };
    tag_names?: string[];
  } | null;
  topic_info?: {
    _id?: string;
    name?: string;
  } | null;
  topic_infos?: Array<{
    _id?: string;
    name?: string;
    slug?: string;
  }>;
  topic_id?: string;
  topic_ids?: string[];
  is_top?: boolean;
  is_recommended?: boolean;
  heat_score?: number;
  view_sources?: Record<string, number>;
  link_click_count?: number;
  link_clicks?: Record<string, number>;
  link_click_stats?: Array<{
    click_key?: string;
    count?: number;
    host?: string;
    url?: string;
  }>;
  link_previews?: Array<{
    url?: string;
    title?: string;
    description?: string;
    image?: string;
    icon?: string;
    site_name?: string;
  }>;
}

export interface ApiCommunityComment {
  _id?: string;
  user_id?: string;
  user_username?: string;
  user_name?: string;
  user_avatar?: string;
  content?: string;
  created_at?: string;
  like_count?: number;
  replies?: ApiCommunityComment[];
  reply_to_user_name?: string;
  reply_total?: number;
  reply_has_more?: boolean;
  reply_page_size?: number;
}

export interface CommunityCommentItem {
  id: string;
  user: {
    id?: string;
    username?: string;
    name: string;
    avatarUrl: string;
    dataAiHint?: string;
    profileHref?: string;
  };
  timestamp: string;
  createdAt?: string;
  text: string;
  likeCount: number;
}

export interface CommunityCommentThread extends CommunityCommentItem {
  replies: CommunityCommentItem[];
  replyTotal: number;
  replyHasMore: boolean;
  replyPageSize: number;
}

interface CreateCommunityPostParams {
  token: string;
  title?: string;
  content: string;
  summary?: string;
  appId?: string;
  source?: string;
  topicIds?: string[];
  topicNames?: string[];
  /** 客户端幂等键：异步发布重试时避免重复建帖 */
  clientRequestId?: string;
}

interface UpdateCommunityPostParams extends CreateCommunityPostParams {
  postId: string;
}

interface TopicListParams {
  page?: number;
  pageSize?: number;
  q?: string;
  sort?: 'activity' | 'hot' | 'manual' | 'new';
  appId?: string;
  type?: 'event' | 'game' | 'general';
  isOfficial?: boolean;
}

export interface CommunityReadFetchOptions {
  cache?: TrackedFetchInit['cache'];
  next?: TrackedFetchInit['next'];
  timeoutMs?: number;
  retries?: number;
  logKey?: string;
  warnStatuses?: number[];
  warnOnFailure?: boolean;
}

interface TopicFollowResult {
  followed: boolean;
  topic_id: string;
  followers_count: number;
}

export interface ModeratorTopicPatch {
  announcement?: string;
  is_locked?: boolean;
  is_recommended?: boolean;
  pinned_post_id?: string | null;
}

const COMMUNITY_READ_TIMEOUT_MS = 12000;
const COMMUNITY_READ_RETRIES = 1;
const COMMUNITY_FEED_REVALIDATE_SECONDS = 120;
const COMMUNITY_TOPIC_REVALIDATE_SECONDS = 180;
const SEARCH_ENGINE_HOST_PATTERN =
  /(^|\.)((google|bing|baidu|sogou|yahoo)\.[a-z0-9.-]+|so\.com|360\.cn)$/i;

function isSafePublicHttpUrl(value: string): boolean {
  const url = String(value || '').trim();
  if (!/^https?:\/\//i.test(url) || /%(?![0-9a-fA-F]{2})/.test(url)) return false;
  try {
    decodeURI(url);
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseApiResponseMessage(json: any, fallback: string) {
  const message = String(json?.message || '').trim();
  return message || fallback;
}

export function normalizeTopicItem(input: CommunityTopicItem | null | undefined): CommunityTopicItem {
  const item = input || ({} as CommunityTopicItem);
  return {
    ...item,
    _id: String(item._id || '').trim(),
    name: String(item.name || '').trim(),
    slug: String(item.slug || '').trim(),
    is_official: Boolean(item.is_official),
  };
}

function formatTimestamp(value?: string): string {
  if (!value) return '刚刚';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

export function resolveCommunityPostViewSource(referrer?: string): 'direct' | 'referral' | 'search' {
  const raw = String(referrer || '').trim();
  if (!raw) return 'direct';
  try {
    const host = new URL(raw).hostname.trim().toLowerCase();
    if (SEARCH_ENGINE_HOST_PATTERN.test(host)) return 'search';
    return 'referral';
  } catch {
    return /google|bing|baidu|sogou|so\.com|yahoo|360\.cn/i.test(raw)
      ? 'search'
      : 'referral';
  }
}

function normalizeRawTimestamp(value?: string): string | undefined {
  const normalized = String(value || '').trim();
  if (!normalized) return undefined;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return undefined;
  const year = date.getUTCFullYear();
  if (year < 2005 || year > 2100) return undefined;
  return date.toISOString();
}

function normalizePlainText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1')
    .replace(/!\[([^\]]*)\]\((?:[^)]+)\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/<img[^>]*>/gi, ' ')
    .replace(/\b(?:https?|acbox|uu-mobile):\/\/[^\s<>"')\]]+/gi, ' ')
    .replace(/^>+\s?/gm, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^---+$/gm, ' ')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/[`*_~]/g, '')
    .replace(/<\/?(?:p|div|section|article|blockquote|li|ul|ol|h[1-6]|span|strong|em|code|pre)[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripCommunityMarkdownCodeSegments(text: string): string {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/`[^`]*`/g, ' ');
}

function extractSummary(
  summaryInput?: string,
  contentInput?: string,
  maxLength = 160,
): string {
  const preferred = normalizePlainText(String(summaryInput || ''));
  const fallback = normalizePlainText(String(contentInput || ''));
  const source = preferred || fallback || '暂无内容';
  return source.length > maxLength ? `${source.slice(0, maxLength)}...` : source;
}

export function isDecorativeCommunityImageUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  return (
    /https?:\/\/s\.w\.org\/images\/core\/emoji\//i.test(trimmed) ||
    /https?:\/\/twemoji\.maxcdn\.com\//i.test(trimmed) ||
    /\/twemoji\//i.test(trimmed) ||
    /\/emoji\/[^?#]*\/\d+x\d+\//i.test(trimmed) ||
    /\/favicon\.ico(\?.*)?$/i.test(trimmed) ||
    /https?:\/\/(?:www\.)?google\.com\/s2\/favicons/i.test(trimmed) ||
    /https?:\/\/icons\.duckduckgo\.com\/ip[23]\//i.test(trimmed) ||
    /https?:\/\/img\.shields\.io\//i.test(trimmed) ||
    /https?:\/\/badgen\.net\//i.test(trimmed)
  );
}

function extractFirstImageFromText(text: string): string | undefined {
  const searchableText = stripCommunityMarkdownCodeSegments(text);
  for (const match of searchableText.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+[^)]*)?\)/gi)) {
    const candidate = String(match[1] || '').trim();
    if (candidate && !isDecorativeCommunityImageUrl(candidate)) return candidate;
  }
  for (const match of searchableText.matchAll(/<img[^>]*src=["'](https?:\/\/[^"']+)["'][^>]*>/gi)) {
    const candidate = String(match[1] || '').trim();
    if (candidate && !isDecorativeCommunityImageUrl(candidate)) return candidate;
  }
  return undefined;
}

export function toCommunityPost(item: ApiCommunityPost): CommunityPost {
  const rawContent = String(item.content || '').trim();
  const rawSummary = String(item.summary || '').trim();
  const content = rawContent || rawSummary || '暂无内容';
  const summary = extractSummary(rawSummary, rawContent);
  const candidatePool = [
    item.display_cover,
    item.cover,
    ...(Array.isArray(item.preview_images) ? item.preview_images : []),
    ...(Array.isArray(item.media_urls) ? item.media_urls : []),
  ]
    .map((url) => String(url || '').trim())
    .filter((url) => Boolean(url) && !isDecorativeCommunityImageUrl(url));
  const fallbackFromContent = extractFirstImageFromText(rawContent);
  if (fallbackFromContent && !candidatePool.includes(fallbackFromContent)) {
    candidatePool.push(fallbackFromContent);
  }
  const previewImages = Array.from(new Set(candidatePool)).slice(0, 9);
  const firstImage = previewImages[0] || undefined;
  const topicNames = [
    item.topic_info?.name,
    ...((item.topic_infos || []).map((topic) => topic?.name) || []),
  ]
    .map((topic) => String(topic || '').trim())
    .filter(Boolean);
  const tags = [
    ...topicNames,
    ...(item.app_info?.tag_names || []),
  ].filter((tag): tag is string => Boolean(tag && tag.trim()));
  // app_info 有两种形态：实时 join 的带完整 metadata，建帖时存下的旧快照
  // 只有 region。统一在这里解析一次展示名，下游不必再各自判断。
  const appInfo = item.app_info || null;
  const appInfoName = resolveGameName(appInfo);
  const uniqueTags = Array.from(new Set(tags));
  const topicIds = Array.from(
    new Set(
      [
        item.topic_info?._id,
        item.topic_id,
        ...(Array.isArray(item.topic_ids) ? item.topic_ids : []),
        ...((item.topic_infos || []).map((topic) => topic?._id) || []),
      ]
        .map((id) => String(id || '').trim())
        .filter(Boolean),
    ),
  );
  const uniqueTopicNames = Array.from(new Set(topicNames));
  const topicLinks = (() => {
    const map = new Map<string, { id?: string; slug?: string; name: string }>();
    const pushLink = (entry: { _id?: string; slug?: string; name?: string } | null | undefined) => {
      const name = String(entry?.name || '').trim();
      if (!name) return;
      const key = String(entry?._id || entry?.slug || name).trim().toLowerCase();
      if (!key || map.has(key)) return;
      map.set(key, {
        id: String(entry?._id || '').trim() || undefined,
        slug: String(entry?.slug || '').trim() || undefined,
        name,
      });
    };
    pushLink(item.topic_info);
    (item.topic_infos || []).forEach((topic) => pushLink(topic));
    return Array.from(map.values());
  })();

  // 发布时间语义：publish_at 是入库/审核通过时确定的发布时间（后端信息流也按它排序），
  // 缺则退回文档创建时间；last_commented_at 是「最后回复时间」，只作最后兜底。
  // 早前把它排在首位，导致有过回复的帖子把 datePublished / article:published_time
  // 输出成最后回复时间，且与 dateModified 恰好相等。
  const rawTimestamp = normalizeRawTimestamp(
    item.publish_at || item.created_at || item.last_commented_at,
  );
  const lastCommentedAt = normalizeRawTimestamp(item.last_commented_at);
  const updatedAt = normalizeRawTimestamp(item.updated_at);
  const authorProfileTarget = String(item.author_username || item.author_id || '').trim();
  return {
    id: String(item._id || ''),
    authorId: String(item.author_id || '').trim() || undefined,
    authorType: String(item.author_type || '').trim() || undefined,
    authorUsername: String(item.author_username || '').trim() || undefined,
    user: {
      name: item.author_name?.trim() || '匿名用户',
      avatarUrl: item.author_avatar?.trim() || FALLBACK_AVATAR,
      dataAiHint: 'user avatar',
      profileHref: authorProfileTarget ? `/u/${encodeURIComponent(authorProfileTarget)}` : undefined,
    },
    timestamp: formatTimestamp(
      item.publish_at || item.created_at || item.last_commented_at,
    ),
    rawTimestamp,
    lastCommentedAt,
    updatedAt,
    source: item.source?.trim() || undefined,
    title: item.title?.trim() || undefined,
    summary,
    content,
    imageUrl: firstImage,
    imageAiHint: firstImage ? 'community post image' : undefined,
    previewImages,
    tags: uniqueTags.slice(0, 4),
    topicIds,
    topicNames: uniqueTopicNames,
    topicLinks,
    category: topicNames[0] || appInfoName || '社区',
    commentsCount: Number(item.comment_count || 0),
    likesCount: Number(item.like_count || 0),
    dislikesCount: Number(item.dislike_count || 0),
    viewsCount: Number(item.view_count || 0),
    heatScore: Number(item.heat_score || 0),
    viewSources: item.view_sources || undefined,
    linkClickCount: Number(item.link_click_count || 0),
    linkClicks: item.link_clicks || undefined,
    linkClickStats: Array.isArray(item.link_click_stats)
      ? item.link_click_stats
          .map((stat) => ({
            click_key: String(stat?.click_key || '').trim(),
            count: Number(stat?.count || 0),
            host: String(stat?.host || '').trim() || undefined,
            url: String(stat?.url || '').trim() || undefined,
          }))
          .filter((stat) => stat.click_key && stat.count > 0)
          .slice(0, 10)
      : undefined,
    linkPreviews: Array.isArray(item.link_previews)
      ? item.link_previews
          .map((preview) => ({
            url: String(preview?.url || '').trim(),
            title: String(preview?.title || '').trim() || undefined,
            description: String(preview?.description || '').trim() || undefined,
            image: String(preview?.image || '').trim() || undefined,
            icon: String(preview?.icon || '').trim() || undefined,
            site_name: String(preview?.site_name || '').trim() || undefined,
          }))
          .filter((preview) => isSafePublicHttpUrl(preview.url))
          .slice(0, 5)
      : [],
    isTop: Boolean(item.is_top),
    isRecommended: Boolean(item.is_recommended),
    relatedApp: appInfo
      ? {
          id: appInfo._id,
          name: appInfoName,
          pkg: appInfo.pkg,
          icon: appInfo.icon,
          summary: appInfo.summary,
          regionTag: appInfo.metadata?.region,
          tags: (appInfo.tag_names || []).slice(0, 3),
        }
      : undefined,
  };
}

export function toPostComments(list: ApiCommunityComment[]): Array<{
  id: string;
  user: { name: string; avatarUrl: string; dataAiHint?: string };
  timestamp: string;
  text: string;
}> {
  const result: Array<{
    id: string;
    user: { name: string; avatarUrl: string; dataAiHint?: string };
    timestamp: string;
    text: string;
  }> = [];

  list.forEach((root) => {
    const rootUser = root.user_name?.trim() || '匿名用户';
    result.push({
      id: String(root._id || `c-${result.length + 1}`),
      user: {
        name: rootUser,
        avatarUrl: root.user_avatar?.trim() || FALLBACK_AVATAR,
        dataAiHint: 'user avatar',
      },
      timestamp: formatTimestamp(root.created_at),
      text: root.content?.trim() || '',
    });

    (root.replies || []).forEach((reply) => {
      const replyUser = reply.user_name?.trim() || '匿名用户';
      const replyTo = reply.reply_to_user_name?.trim();
      result.push({
        id: String(reply._id || `c-${result.length + 1}`),
        user: {
          name: replyUser,
          avatarUrl: reply.user_avatar?.trim() || FALLBACK_AVATAR,
          dataAiHint: 'user avatar',
        },
        timestamp: formatTimestamp(reply.created_at),
        text: `${replyTo ? `回复 @${replyTo}: ` : ''}${reply.content?.trim() || ''}`,
      });
    });
  });

  return result;
}

function toCommentItem(input: ApiCommunityComment): CommunityCommentItem {
  const userId = String(input.user_id || '').trim();
  const username = String(input.user_username || '').trim();
  const profileTarget = username || (MONGO_OBJECT_ID_PATTERN.test(userId) ? userId : '');
  return {
    id: String(input._id || ''),
    user: {
      id: userId || undefined,
      username: username || undefined,
      name: input.user_name?.trim() || '匿名用户',
      avatarUrl: input.user_avatar?.trim() || FALLBACK_AVATAR,
      dataAiHint: 'user avatar',
      profileHref: profileTarget ? `/u/${encodeURIComponent(profileTarget)}` : undefined,
    },
    timestamp: formatTimestamp(input.created_at),
    createdAt: normalizeRawTimestamp(input.created_at),
    text: input.content?.trim() || '',
    likeCount: Number(input.like_count || 0),
  };
}

function toThreadReplyItem(reply: ApiCommunityComment): CommunityCommentItem {
  const item = toCommentItem(reply);
  const replyTo = reply.reply_to_user_name?.trim();
  return {
    ...item,
    text: `${replyTo ? `回复 @${replyTo}: ` : ''}${item.text}`,
  };
}

export function toCommentThreads(list: ApiCommunityComment[]): CommunityCommentThread[] {
  return (list || []).map((root) => {
    const rootItem = toCommentItem(root);
    const replies = (root.replies || []).map(toThreadReplyItem);
    const replyTotal = Math.max(
      Number(root.reply_total ?? replies.length),
      replies.length,
    );
    const replyPageSize = Math.max(
      1,
      Number(root.reply_page_size || replies.length || 20),
    );
    const replyHasMore =
      typeof root.reply_has_more === 'boolean'
        ? root.reply_has_more
        : replyTotal > replies.length;
    return {
      ...rootItem,
      replies,
      replyTotal,
      replyHasMore,
      replyPageSize,
    };
  });
}

function isTimeoutLikeError(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error ? String((error as { name?: unknown }).name || '') : '';
  const message = error instanceof Error ? error.message : String(error);
  return name === 'TimeoutError' || /timeout/i.test(message);
}

function resolveCommunityReadFetchOptions(
  fetchOptions: CommunityReadFetchOptions | undefined,
  defaults?: Partial<CommunityReadFetchOptions>,
): Required<Pick<CommunityReadFetchOptions, 'cache' | 'timeoutMs' | 'retries' | 'logKey'>> &
  Pick<CommunityReadFetchOptions, 'next' | 'warnStatuses' | 'warnOnFailure'> {
  const isServer = typeof window === 'undefined';
  const cache =
    fetchOptions?.cache ??
    defaults?.cache ??
    (isServer ? 'force-cache' : 'no-store');
  const next =
    fetchOptions?.next ??
    defaults?.next ??
    (isServer ? { revalidate: COMMUNITY_FEED_REVALIDATE_SECONDS } : undefined);
  const timeoutMs =
    Number(fetchOptions?.timeoutMs ?? defaults?.timeoutMs ?? COMMUNITY_READ_TIMEOUT_MS);
  const retries =
    Number(fetchOptions?.retries ?? defaults?.retries ?? COMMUNITY_READ_RETRIES);
  const logKey = String(fetchOptions?.logKey || defaults?.logKey || 'community-api').trim();
  const warnStatuses = Array.from(
    new Set([
      ...(Array.isArray(defaults?.warnStatuses) ? defaults!.warnStatuses : []),
      ...(Array.isArray(fetchOptions?.warnStatuses) ? fetchOptions!.warnStatuses : []),
    ]),
  ).filter((status) => Number.isInteger(status) && status >= 100 && status <= 599);
  const warnOnFailure = fetchOptions?.warnOnFailure ?? defaults?.warnOnFailure ?? false;

  return {
    cache,
    next,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : COMMUNITY_READ_TIMEOUT_MS,
    retries: Number.isFinite(retries) && retries >= 0 ? retries : COMMUNITY_READ_RETRIES,
    logKey,
    warnStatuses,
    warnOnFailure,
  };
}

export type CommunityApiResultKind =
  | 'ok'
  | 'notFound'
  | 'httpError'
  | 'timeout'
  | 'invalidPayload'
  | 'networkError';

export interface CommunityApiResult<T> {
  /** 后端业务数据；失败时为 null。 */
  data: T | null;
  /** 上游 HTTP 状态码；网络异常 / 超时拿不到响应时为 null。 */
  status: number | null;
  /** 失败分类：只有 notFound 才允许上层按「资源不存在」处理。 */
  kind: CommunityApiResultKind;
}

/**
 * 取数失败（且不是「资源不存在」）时抛出，交给 error.tsx / 500。
 * 把「后端故障」与「资源不存在」彻底分开：后端抖动不能被折叠成 notFound()，
 * 否则一次 5xx / 超时就会给爬虫一个带 noindex 的永久 404。
 */
export class CommunityReadError extends Error {
  readonly path: string;
  readonly kind: CommunityApiResultKind;
  readonly status: number | null;

  constructor(path: string, result: CommunityApiResult<unknown>) {
    super('[community-api] ' + path + ' 读取失败：kind=' + result.kind + ' status=' + String(result.status));
    this.name = 'CommunityReadError';
    this.path = path;
    this.kind = result.kind;
    this.status = result.status;
  }
}

/**
 * 带状态的取数入口：请求 / 重试 / 日志逻辑与 getApiData 一致，额外告诉调用方
 * 「为什么失败」。不要改 getApiData 的签名——其余调用方依赖「失败即 null」。
 */
export async function getApiDataWithStatus<T>(
  path: string,
  fetchOptions?: CommunityReadFetchOptions,
  defaults?: Partial<CommunityReadFetchOptions>,
): Promise<CommunityApiResult<T>> {
  const resolved = resolveCommunityReadFetchOptions(fetchOptions, defaults);
  const maxAttempts = Math.max(1, resolved.retries + 1);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const startedAt = Date.now();
    try {
      const res = await trackedApiFetch(path, {
        cache: resolved.cache,
        next: resolved.next,
        timeoutMs: resolved.timeoutMs,
      });
      const durationMs = Date.now() - startedAt;

      if (!res.ok) {
        const logPayload = {
          path,
          attempt,
          maxAttempts,
          status: res.status,
          statusText: res.statusText,
          durationMs,
        };
        if (resolved.warnOnFailure || resolved.warnStatuses?.includes(res.status)) {
          console.warn(`[${resolved.logKey}] expected non-200 response`, logPayload);
        } else {
          console.error(`[${resolved.logKey}] non-200 response`, logPayload);
        }
        if (attempt < maxAttempts && res.status >= 500) continue;
        // 只有明确的 404 才是「资源不存在」，其余 4xx / 5xx 都算故障
        return {
          data: null,
          status: res.status,
          kind: res.status === 404 ? 'notFound' : 'httpError',
        };
      }

      const json = await res.json().catch(() => null);
      if (!json || json?.code !== 0) {
        const logPayload = {
          path,
          attempt,
          maxAttempts,
          durationMs,
          code: json && typeof json === 'object' ? (json as { code?: unknown }).code ?? null : null,
          message:
            json && typeof json === 'object'
              ? String((json as { message?: unknown }).message || '').trim() || null
              : null,
        };
        if (resolved.warnOnFailure) {
          console.warn(`[${resolved.logKey}] optional invalid-payload`, logPayload);
        } else {
          console.error(`[${resolved.logKey}] invalid-payload`, logPayload);
        }
        if (attempt < maxAttempts) continue;
        return { data: null, status: res.status, kind: 'invalidPayload' };
      }

      if (attempt > 1) {
        console.warn(`[${resolved.logKey}] retry-recovered`, {
          path,
          attempt,
          maxAttempts,
          durationMs,
        });
      }

      return { data: (json?.data ?? null) as T | null, status: res.status, kind: 'ok' };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const logPayload = {
        path,
        attempt,
        maxAttempts,
        durationMs,
        errorType: isTimeoutLikeError(error) ? 'timeout' : 'exception',
        error: error instanceof Error ? error.message : String(error),
      };
      if (resolved.warnOnFailure) {
        console.warn(`[${resolved.logKey}] optional request exception`, logPayload);
      } else {
        console.error(`[${resolved.logKey}] request exception`, logPayload);
      }
      // 与 getApiData 一致：网络层抛错后不再重试同一个 URL（Next 15.0.7 fetch 缓存锁）
      return {
        data: null,
        status: null,
        kind: isTimeoutLikeError(error) ? 'timeout' : 'networkError',
      };
    }
  }

  return { data: null, status: null, kind: 'networkError' };
}

async function getApiData<T>(
  path: string,
  fetchOptions?: CommunityReadFetchOptions,
  defaults?: Partial<CommunityReadFetchOptions>,
): Promise<T | null> {
  const resolved = resolveCommunityReadFetchOptions(fetchOptions, defaults);
  const maxAttempts = Math.max(1, resolved.retries + 1);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const startedAt = Date.now();
    try {
      const res = await trackedApiFetch(path, {
        cache: resolved.cache,
        next: resolved.next,
        timeoutMs: resolved.timeoutMs,
      });
      const durationMs = Date.now() - startedAt;

      if (!res.ok) {
        const logPayload = {
          path,
          attempt,
          maxAttempts,
          status: res.status,
          statusText: res.statusText,
          durationMs,
        };
        if (resolved.warnOnFailure || resolved.warnStatuses?.includes(res.status)) {
          console.warn(`[${resolved.logKey}] expected non-200 response`, logPayload);
        } else {
          console.error(`[${resolved.logKey}] non-200 response`, logPayload);
        }
        if (attempt < maxAttempts && res.status >= 500) continue;
        return null;
      }

      const json = await res.json().catch(() => null);
      if (!json || json?.code !== 0) {
        const logPayload = {
          path,
          attempt,
          maxAttempts,
          durationMs,
          code: json && typeof json === 'object' ? (json as { code?: unknown }).code ?? null : null,
          message:
            json && typeof json === 'object'
              ? String((json as { message?: unknown }).message || '').trim() || null
              : null,
        };
        if (resolved.warnOnFailure) {
          console.warn(`[${resolved.logKey}] optional invalid-payload`, logPayload);
        } else {
          console.error(`[${resolved.logKey}] invalid-payload`, logPayload);
        }
        if (attempt < maxAttempts) continue;
        return null;
      }

      if (attempt > 1) {
        console.warn(`[${resolved.logKey}] retry-recovered`, {
          path,
          attempt,
          maxAttempts,
          durationMs,
        });
      }

      return (json?.data ?? null) as T | null;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const logPayload = {
        path,
        attempt,
        maxAttempts,
        durationMs,
        errorType: isTimeoutLikeError(error) ? 'timeout' : 'exception',
        error: error instanceof Error ? error.message : String(error),
      };
      if (resolved.warnOnFailure) {
        console.warn(`[${resolved.logKey}] optional request exception`, logPayload);
      } else {
        console.error(`[${resolved.logKey}] request exception`, logPayload);
      }
      // 网络层抛错后不再重试同一个 URL：Next 15.0.7 在 origin fetch reject 时不会释放该
      // cacheKey 的 fetch 缓存锁，同 URL 的第二次 fetch 会永久等在锁上，整个渲染挂死。
      // 5xx / 脏数据（fetch 已 resolve）仍然走上面的重试。
      return null;
    }
  }

  return null;
}

interface CommunityFeedData {
  list?: ApiCommunityPost[];
  total?: number;
  page?: number;
  pageSize?: number;
  hasMore?: boolean;
  has_more?: boolean;
  pagination?: {
    total?: number;
    page?: number;
    pageSize?: number;
    hasMore?: boolean;
    has_more?: boolean;
  };
}

export interface CommunityFeedResult {
  list: CommunityPost[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

function buildCommunityFeedRequest(
  sort: 'latest' | 'hot' | 'latest_reply',
  options?: {
    page?: number;
    pageSize?: number;
    q?: string;
    topicId?: string;
  },
): { path: string; page: number; pageSize: number } {
  const page = Math.max(1, Number(options?.page || 1));
  const pageSize = Math.min(50, Math.max(1, Number(options?.pageSize || 20)));
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sort,
    view: 'card',
  });
  const topicId = String(options?.topicId || '').trim();
  const keyword = String(options?.q || '').trim();
  if (topicId) query.set('topic_id', topicId);
  if (keyword) query.set('q', keyword);
  return { path: `/content/feed?${query.toString()}`, page, pageSize };
}

function mapCommunityFeedPayload(
  data: CommunityFeedData | null,
  page: number,
  pageSize: number,
): CommunityFeedResult {
  const pagination = data?.pagination || {};
  const rawList = Array.isArray(data?.list) ? data.list : [];
  const list = rawList.map(toCommunityPost).filter((item) => Boolean(item.id));
  const total = Number(
    data?.total ??
      (data as any)?.total_count ??
      pagination.total ??
      0,
  );
  const rawCurrentPage = Number(
    data?.page ??
      (data as any)?.current ??
      (data as any)?.pageNo ??
      (data as any)?.page_num ??
      pagination.page ??
      page,
  );
  const rawCurrentPageSize = Number(
    data?.pageSize ??
      (data as any)?.size ??
      (data as any)?.limit ??
      pagination.pageSize ??
      pageSize,
  );
  const currentPage = (() => {
    if (!Number.isFinite(rawCurrentPage) || rawCurrentPage < 0) return page;
    if (rawCurrentPage === 0 && page >= 1) return 1;
    if (rawCurrentPage === page - 1 && page > 1) return page;
    return rawCurrentPage;
  })();
  const currentPageSize =
    Number.isFinite(rawCurrentPageSize) && rawCurrentPageSize > 0
      ? rawCurrentPageSize
      : pageSize;
  const hasMoreByFlag =
    typeof data?.hasMore === 'boolean'
      ? data.hasMore
      : typeof data?.has_more === 'boolean'
        ? data.has_more
        : typeof pagination.hasMore === 'boolean'
          ? pagination.hasMore
          : typeof pagination.has_more === 'boolean'
            ? pagination.has_more
            : undefined;
  const hasMoreByTotal =
    total > 0 ? currentPage * currentPageSize < total : list.length >= currentPageSize;

  return {
    list,
    total: Number.isFinite(total) ? Math.max(0, total) : 0,
    page: Number.isFinite(currentPage) && currentPage > 0 ? currentPage : page,
    pageSize:
      Number.isFinite(currentPageSize) && currentPageSize > 0
        ? currentPageSize
        : pageSize,
    hasMore: typeof hasMoreByFlag === 'boolean' ? hasMoreByFlag : hasMoreByTotal,
  };
}

export async function getCommunityFeed(
  sort: 'latest' | 'hot' | 'latest_reply',
  options?: {
    page?: number;
    pageSize?: number;
    q?: string;
    topicId?: string;
  },
  fetchOptions?: CommunityReadFetchOptions,
): Promise<CommunityFeedResult> {
  const request = buildCommunityFeedRequest(sort, options);
  const data = await getApiData<CommunityFeedData>(
    request.path,
    fetchOptions,
    { logKey: 'community-feed', next: { revalidate: COMMUNITY_FEED_REVALIDATE_SECONDS } },
  );
  return mapCommunityFeedPayload(data, request.page, request.pageSize);
}

/**
 * 页面专用（/community 列表）：上游明确 404 返回 null 让调用方 notFound()，
 * 其余失败（超时 / 5xx / 网络 / 脏数据）抛 CommunityReadError 走 error.tsx / 500。
 * 后端故障不能被折叠成 total: 0 的空列表——那会让 `feedPage > totalPages` 把
 * 已收录的分页 URL 打成永久 404。客户端刷新路径继续用 getCommunityFeed。
 */
export async function getCommunityFeedOrThrow(
  sort: 'latest' | 'hot' | 'latest_reply',
  options?: {
    page?: number;
    pageSize?: number;
    q?: string;
    topicId?: string;
  },
  fetchOptions?: CommunityReadFetchOptions,
): Promise<CommunityFeedResult | null> {
  const request = buildCommunityFeedRequest(sort, options);
  const result = await getApiDataWithStatus<CommunityFeedData>(request.path, fetchOptions, {
    logKey: 'community-feed',
    next: { revalidate: COMMUNITY_FEED_REVALIDATE_SECONDS },
  });
  if (result.kind === 'notFound') return null;
  if (result.kind !== 'ok') {
    throw new CommunityReadError(request.path, result);
  }
  return mapCommunityFeedPayload(result.data, request.page, request.pageSize);
}

interface GetCommunityPostsByGameOptions {
  sort: 'latest' | 'hot';
  pageSize?: number;
  appId?: string;
  pkg?: string;
  gameName?: string;
  fetchOptions?: CommunityReadFetchOptions;
  maxQueryCandidates?: number;
}

const matchesRelatedGame = (
  post: CommunityPost,
  options: Pick<GetCommunityPostsByGameOptions, 'appId' | 'pkg' | 'gameName'>,
): boolean => {
  const postAppId = post.relatedApp?.id?.trim().toLowerCase();
  const postPkg = post.relatedApp?.pkg?.trim().toLowerCase();
  const optionAppId = options.appId?.trim().toLowerCase();
  const optionPkg = options.pkg?.trim().toLowerCase();
  const optionName = options.gameName?.trim().toLowerCase();

  if (optionAppId && postAppId && postAppId === optionAppId) return true;
  if (optionPkg && postPkg && postPkg === optionPkg) return true;

  if (optionPkg) {
    const title = (post.title || '').toLowerCase();
    const content = (post.content || '').toLowerCase();
    // 正文/标题里直接写了包名的帖子同样算「提到该游戏」：游戏详情页「社区动态」
    // 依赖这条回链，不能只认 app_info 绑定。
    if (title.includes(optionPkg) || content.includes(optionPkg)) return true;
  }

  if (optionName) {
    const title = (post.title || '').toLowerCase();
    const content = (post.content || '').toLowerCase();
    // relatedApp.name 已经过 resolveGameName，与传进来的 options.gameName 同为
    // 展示名；早前这里存的是 Google Play 原名，拿中文名去 includes 原名永远
    // 匹配不上，只有 app_id / pkg 命中时才能找到该游戏的帖子。
    const relatedName = (post.relatedApp?.name || '').toLowerCase();
    if (relatedName.includes(optionName) || title.includes(optionName) || content.includes(optionName)) {
      return true;
    }
  }

  return false;
};

function isSeoSafeRelatedPost(post: CommunityPost): boolean {
  const title = String(post.title || '').trim();
  const summary = String(post.summary || '').trim();
  const content = String(post.content || '').trim();
  const combined = [title, summary, content].filter(Boolean).join(' ');

  if (!post.id || !title || !combined) return false;
  if (!post.rawTimestamp) return false;
  if (/测试|測試|开发中|開發中|beta|demo|smoke|feedback|反馈/i.test(combined)) {
    return false;
  }
  if (/^https?:\/\//i.test(combined)) return false;
  if (/(.)\1{5,}/.test(combined)) return false;
  return true;
}

async function fetchCommunityFeedByQuery(
  query: URLSearchParams,
  fetchOptions?: CommunityReadFetchOptions,
): Promise<ApiCommunityPost[]> {
  const data = await getApiData<{ list?: ApiCommunityPost[] }>(
    `/content/feed?${query.toString()}`,
    fetchOptions,
  );
  return data?.list || [];
}

export async function getCommunityPostsByGame(
  options: GetCommunityPostsByGameOptions,
): Promise<CommunityPost[]> {
  const pageSize = options.pageSize ?? 20;
  const baseEntries: Array<[string, string]> = [
    ['page', '1'],
    ['pageSize', String(pageSize)],
    ['sort', options.sort],
    ['view', 'card'],
  ];

  // 后端 /content/feed 只认 app_id 与 q。早前这里发的是 app_pkg / pkg / keyword，
  // 三个都被后端静默忽略，返回的是未过滤的全站信息流（实测 total 与不带任何
  // 过滤时完全一致），于是每张详情页都先浪费一次全站请求，再由
  // matchesRelatedGame 在客户端兜底筛选。
  // 候选顺序即优先级：app_id 精确命中 → q 走服务端标题/摘要/正文检索 →
  // 正文包名回链 → 全站流只作最后兜底（那时模糊匹配才有意义）。
  const queryCandidates: URLSearchParams[] = [];
  if (options.appId) queryCandidates.push(new URLSearchParams([...baseEntries, ['app_id', options.appId]]));
  if (options.gameName) queryCandidates.push(new URLSearchParams([...baseEntries, ['q', options.gameName]]));
  const pkgKeyword = String(options.pkg || '').trim();
  if (pkgKeyword) {
    // 包名回链要检查正文是否真的写了 pkg，card 视图不带 content，这一路必须取 full。
    const pkgEntries = baseEntries.map(([key, value]) =>
      key === 'view' ? (['view', 'full'] as [string, string]) : ([key, value] as [string, string]),
    );
    queryCandidates.push(new URLSearchParams([...pkgEntries, ['q', pkgKeyword]]));
  }
  queryCandidates.push(new URLSearchParams(baseEntries));

  const maxQueryCandidates = Math.max(
    1,
    Math.min(queryCandidates.length, Number(options.maxQueryCandidates || queryCandidates.length)),
  );
  for (const query of queryCandidates.slice(0, maxQueryCandidates)) {
    const rawList = await fetchCommunityFeedByQuery(query, options.fetchOptions);
    if (rawList.length === 0) continue;

    const mapped = rawList.map(toCommunityPost).filter((item) => Boolean(item.id));
    const filtered = mapped.filter(
      (post) => matchesRelatedGame(post, options) && isSeoSafeRelatedPost(post),
    );
    if (filtered.length > 0) return filtered;
  }

  return [];
}

export async function getCommunityPostById(
  id: string,
): Promise<CommunityPost | null> {
  // 形状不对的 id 不发上游请求：随机参数只会打一次必然 404 的请求并在 fetch 缓存里造条目。
  const postId = decodeRouteSegment(id) ?? '';
  if (!isCommunityPostId(postId)) return null;
  const path = `/content/public/${encodeURIComponent(postId)}`;
  const result = await getApiDataWithStatus<ApiCommunityPost>(path, undefined, {
    logKey: 'community-post',
    warnStatuses: [404],
  });
  if (result.kind === 'notFound') return null;
  if (result.kind !== 'ok') {
    throw new CommunityReadError(path, result);
  }
  if (!result.data || !result.data._id) return null;
  return toCommunityPost(result.data);
}

export async function recordCommunityPostView(params: {
  postId: string;
  referrer?: string;
  source?: string;
}): Promise<{ view_count?: number; heat_score?: number } | null> {
  const postId = String(params.postId || '').trim();
  if (!postId) return null;
  try {
    const res = await trackedApiFetch(`/content/public/${encodeURIComponent(postId)}/view`, {
      method: 'POST',
      headers: {
        ...buildTrackingHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        referrer: String(params.referrer || '').trim(),
        source: String(params.source || '').trim() || undefined,
      }),
      cache: 'no-store',
      timeoutMs: 5000,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) return null;
    return json?.data || null;
  } catch {
    return null;
  }
}

export async function recordCommunityPostLinkClick(params: {
  postId: string;
  url: string;
  referrer?: string;
}): Promise<{ link_click_count?: number; heat_score?: number } | null> {
  const postId = String(params.postId || '').trim();
  const url = String(params.url || '').trim();
  if (!postId || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await trackedApiFetch(`/content/public/${encodeURIComponent(postId)}/link-click`, {
      method: 'POST',
      headers: {
        ...buildTrackingHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url,
        referrer: String(params.referrer || '').trim(),
      }),
      cache: 'no-store',
      keepalive: true,
      timeoutMs: 5000,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) return null;
    return json?.data || null;
  } catch {
    return null;
  }
}

export async function getCommunityComments(
  postId: string,
  pageSize = 20,
): Promise<
  Array<{
    id: string;
    user: { name: string; avatarUrl: string; dataAiHint?: string };
    timestamp: string;
    text: string;
  }>
> {
  const query = new URLSearchParams({
    page: '1',
    pageSize: String(pageSize),
    sort: 'latest',
  });
  const data = await getApiData<{ list?: ApiCommunityComment[] }>(
    `/content/public/${postId}/comments?${query.toString()}`,
  );
  return toPostComments(data?.list || []);
}

export async function getCommunityCommentThreads(
  postId: string,
  pageSize = 20,
  replyPageSize = 20,
): Promise<CommunityCommentThread[]> {
  const query = new URLSearchParams({
    page: '1',
    pageSize: String(pageSize),
    replyPageSize: String(replyPageSize),
    sort: 'latest',
  });
  const data = await getApiData<{ list?: ApiCommunityComment[] }>(
    `/content/public/${postId}/comments?${query.toString()}`,
  );
  return toCommentThreads(data?.list || []);
}

export async function getCommunityCommentReplies(
  postId: string,
  rootCommentId: string,
  page = 1,
  pageSize = 20,
  sort: 'latest' | 'hot' = 'latest',
): Promise<{
  rootComment: CommunityCommentItem | null;
  list: CommunityCommentItem[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const query = new URLSearchParams({
    page: String(Math.max(1, Number(page) || 1)),
    pageSize: String(Math.min(100, Math.max(1, Number(pageSize) || 20))),
    sort,
  });
  const data = await getApiData<{
    root_comment?: ApiCommunityComment | null;
    list?: ApiCommunityComment[];
    total?: number;
    page?: number;
    pageSize?: number;
  }>(
    `/content/public/${postId}/comments/${rootCommentId}/replies?${query.toString()}`,
  );

  return {
    rootComment: data?.root_comment ? toCommentItem(data.root_comment) : null,
    list: Array.isArray(data?.list) ? data!.list!.map(toThreadReplyItem) : [],
    total: Number(data?.total || 0),
    page: Number(data?.page || page || 1),
    pageSize: Number(data?.pageSize || pageSize || 20),
  };
}

export async function getCommunityCommentContext(
  postId: string,
  commentId: string,
): Promise<CommunityCommentThread | null> {
  const safePostId = String(postId || '').trim();
  const safeCommentId = String(commentId || '').trim();
  if (!safePostId || !safeCommentId) return null;

  const data = await getApiData<{
    root_comment?: ApiCommunityComment | null;
    list?: ApiCommunityComment[];
    total?: number;
    pageSize?: number;
  }>(
    `/content/public/${safePostId}/comments/${safeCommentId}/context`,
  );
  if (!data?.root_comment) return null;

  const replies = Array.isArray(data.list) ? data.list : [];
  return toCommentThreads([
    {
      ...data.root_comment,
      replies,
      reply_total: Math.max(Number(data.total || 0), replies.length),
      reply_has_more: Number(data.total || 0) > replies.length,
      reply_page_size: Math.max(1, Number(data.pageSize || replies.length || 20)),
    },
  ])[0] || null;
}

export async function getCommunityPostLikeStatus(params: {
  token: string;
  postId: string;
}): Promise<boolean | null> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  if (!token || !postId) return null;

  try {
    const res = await authedFetch(`/content/${postId}/like-status`, { cache: 'no-store' }, {
      token,
      method: 'GET',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) return null;
    return Boolean(json?.data?.liked);
  } catch {
    return null;
  }
}

export async function getCommunityCommentLikeStatuses(params: {
  token: string;
  commentIds: string[];
}): Promise<Record<string, boolean>> {
  const token = String(params.token || '').trim();
  const commentIds = Array.from(
    new Set(
      (params.commentIds || [])
        .map((id) => String(id || '').trim())
        .filter((id) => Boolean(id) && MONGO_OBJECT_ID_PATTERN.test(id)),
    ),
  ).slice(0, 200);
  if (!token || commentIds.length === 0) return {};

  try {
    const res = await authedFetch('/content/comments/like-status-batch', { cache: 'no-store' }, {
      token,
      method: 'POST',
      body: JSON.stringify({ ids: commentIds }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) return {};
    const likedIds = Array.isArray(json?.data?.liked_ids)
      ? json.data.liked_ids
          .map((id: unknown) => String(id || '').trim())
          .filter(Boolean)
      : [];
    const statusMap: Record<string, boolean> = {};
    likedIds.forEach((id: string) => {
      statusMap[id] = true;
    });
    return statusMap;
  } catch {
    return {};
  }
}

export async function getCommunityTopics(
  params: TopicListParams = {},
  fetchOptions?: CommunityReadFetchOptions,
): Promise<{
  list: CommunityTopicItem[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const query = new URLSearchParams({
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 20),
    sort: params.sort || 'hot',
  });
  const keyword = String(params.q || '').trim();
  if (keyword) query.set('q', keyword);
  if (params.appId) query.set('app_id', params.appId);
  if (params.type) query.set('type', params.type);
  if (params.isOfficial !== undefined) query.set('is_official', params.isOfficial ? 'true' : 'false');

  const data = await getApiData<{
    list?: CommunityTopicItem[];
    total?: number;
    page?: number;
    pageSize?: number;
  }>(
    `/content/topics/public?${query.toString()}`,
    fetchOptions,
    { logKey: 'community-topics', next: { revalidate: COMMUNITY_TOPIC_REVALIDATE_SECONDS } },
  );

  return {
    list: Array.isArray(data?.list) ? data!.list!.map((item) => normalizeTopicItem(item)) : [],
    total: Number(data?.total || 0),
    page: Number(data?.page || params.page || 1),
    pageSize: Number(data?.pageSize || params.pageSize || 20),
  };
}

async function requestCommunityTopicDetail(
  idOrSlug: string,
  fetchOptions?: CommunityReadFetchOptions,
): Promise<CommunityApiResult<CommunityTopicItem>> {
  const target = decodeRouteSegment(String(idOrSlug || '')) ?? '';
  // 形状不对的话题段按「不存在」处理，不发上游请求。
  if (!target || !isCommunityTopicIdentifier(target)) {
    return { data: null, status: null, kind: 'notFound' };
  }
  return getApiDataWithStatus<CommunityTopicItem>(
    `/content/topics/public/${encodeURIComponent(target)}`,
    fetchOptions,
    { logKey: 'community-topic-detail', next: { revalidate: COMMUNITY_TOPIC_REVALIDATE_SECONDS } },
  );
}

/** 客户端刷新用：失败一律 null，保持既有行为不变。 */
export async function getCommunityTopicDetail(
  idOrSlug: string,
  fetchOptions?: CommunityReadFetchOptions,
): Promise<CommunityTopicItem | null> {
  const result = await requestCommunityTopicDetail(idOrSlug, fetchOptions);
  return result.kind === 'ok' && result.data ? normalizeTopicItem(result.data) : null;
}

/**
 * 页面 / metadata 专用：只有后端明确 404（或成功但无该话题）才返回 null 让调用方
 * notFound()，其余失败（5xx / 429 / 超时 / 异常 / 业务码异常）抛错走 error.tsx / 500。
 */
export async function getCommunityTopicDetailOrThrow(
  idOrSlug: string,
  fetchOptions?: CommunityReadFetchOptions,
): Promise<CommunityTopicItem | null> {
  const result = await requestCommunityTopicDetail(idOrSlug, fetchOptions);
  if (result.kind === 'notFound') return null;
  if (result.kind !== 'ok') {
    throw new CommunityReadError(
      '/content/topics/public/' + encodeURIComponent(String(idOrSlug || '').trim()),
      result,
    );
  }
  return result.data ? normalizeTopicItem(result.data) : null;
}

export async function getCommunityTopicSuggestions(params: {
  q: string;
  limit?: number;
  appId?: string;
}): Promise<CommunityTopicItem[]> {
  const keyword = String(params.q || '').trim();
  if (!keyword) return [];

  const query = new URLSearchParams({
    q: keyword,
    limit: String(params.limit || 10),
  });
  if (params.appId) query.set('app_id', params.appId);

  const data = await getApiData<{ list?: CommunityTopicItem[] }>(
    `/content/topics/suggest?${query.toString()}`,
  );
  return Array.isArray(data?.list) ? data!.list!.map((item) => normalizeTopicItem(item)) : [];
}

export async function quickCreateCommunityTopic(params: {
  token: string;
  name: string;
  appId?: string;
}): Promise<{
  ok: boolean;
  created: boolean;
  topic: CommunityTopicItem | null;
  message: string;
}> {
  const token = String(params.token || '').trim();
  const name = String(params.name || '').trim();
  if (!token) {
    return {
      ok: false,
      created: false,
      topic: null,
      message: '请先登录后再创建话题',
    };
  }
  if (!name) {
    return {
      ok: false,
      created: false,
      topic: null,
      message: '话题名称不能为空',
    };
  }

  try {
    const res = await authedFetch('/content/topics/quick-create', {}, {
      token,
      method: 'POST',
      body: JSON.stringify({
        name,
        app_id: params.appId || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        created: false,
        topic: null,
        message: parseApiResponseMessage(json, '创建话题失败'),
      };
    }
    return {
      ok: true,
      created: Boolean(json?.data?.created),
      topic: json?.data?.topic ? normalizeTopicItem(json.data.topic as CommunityTopicItem) : null,
      message: parseApiResponseMessage(json, '操作成功'),
    };
  } catch {
    return {
      ok: false,
      created: false,
      topic: null,
      message: '创建话题失败，请稍后重试',
    };
  }
}

export async function createCommunityPost(
  params: CreateCommunityPostParams,
): Promise<{
  ok: boolean;
  message: string;
  postId?: string;
  reviewStatus?: string;
  status?: number;
  statusCode?: number;
}> {
  const token = String(params.token || '').trim();
  const content = String(params.content || '').trim();
  if (!token) {
    return { ok: false, message: '请先登录后再发布' };
  }
  if (!content) {
    return { ok: false, message: '帖子内容不能为空' };
  }

  try {
    const res = await authedFetch('/content/posts', {}, {
      token,
      method: 'POST',
      body: JSON.stringify({
        title: String(params.title || '').trim() || undefined,
        summary: String(params.summary || '').trim() || undefined,
        content,
        app_id: params.appId || undefined,
        source: String(params.source || 'web').trim() || 'web',
        topic_ids: Array.isArray(params.topicIds)
          ? params.topicIds.filter((id) => String(id || '').trim())
          : [],
        topic_names: Array.isArray(params.topicNames)
          ? params.topicNames
              .map((name) => String(name || '').trim())
              .filter(Boolean)
          : [],
        client_request_id: String(params.clientRequestId || '').trim() || undefined,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '发布失败'),
        statusCode: res.status,
      };
    }

    return {
      ok: true,
      message: parseApiResponseMessage(json, '发布成功'),
      postId: String(json?.data?._id || '').trim() || undefined,
      reviewStatus: String(json?.data?.review_status || '').trim() || undefined,
      status: Number(json?.data?.status ?? NaN),
    };
  } catch {
    return { ok: false, message: '发布失败，请稍后重试' };
  }
}

export async function updateMyCommunityPost(
  params: UpdateCommunityPostParams,
): Promise<{
  ok: boolean;
  message: string;
  post?: CommunityPost;
  reviewReason?: string;
  reviewStatus?: string;
  status?: number;
  updatedAt?: string;
  topicItems?: CommunityTopicItem[];
}> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  const content = String(params.content || '').trim();
  if (!token || !postId) {
    return { ok: false, message: '参数不完整' };
  }
  if (!content) {
    return { ok: false, message: '帖子内容不能为空' };
  }

  try {
    const res = await authedFetch(`/content/my/posts/${postId}`, {}, {
      token,
      method: 'PUT',
      body: JSON.stringify({
        title: String(params.title || '').trim() || undefined,
        summary: String(params.summary || '').trim() || undefined,
        content,
        app_id: params.appId || undefined,
        source: String(params.source || 'web').trim() || 'web',
        topic_ids: Array.isArray(params.topicIds)
          ? params.topicIds.filter((id) => String(id || '').trim())
          : [],
        topic_names: Array.isArray(params.topicNames)
          ? params.topicNames
              .map((name) => String(name || '').trim())
              .filter(Boolean)
          : [],
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0 || !json?.data) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '保存失败'),
      };
    }

    const rawItem = json.data as ApiCommunityPost & {
      review_reason?: string;
      review_status?: string;
      status?: number;
      updated_at?: string;
    };
    const topicItems = Array.isArray(rawItem.topic_infos)
      ? rawItem.topic_infos
          .map((topic) =>
            normalizeTopicItem({
              _id: String(topic?._id || '').trim(),
              name: String(topic?.name || '').trim(),
              slug: String(topic?.slug || '').trim(),
              app_id: rawItem.app_info?._id,
            }),
          )
          .filter((topic) => Boolean(topic._id))
      : [];

    return {
      ok: true,
      message: parseApiResponseMessage(json, '保存成功'),
      post: toCommunityPost(rawItem),
      reviewReason: String(rawItem.review_reason || '').trim() || undefined,
      reviewStatus: String(rawItem.review_status || '').trim() || undefined,
      status: Number(rawItem.status || 0),
      updatedAt: String(rawItem.updated_at || '').trim() || undefined,
      topicItems,
    };
  } catch {
    return { ok: false, message: '保存失败，请稍后重试' };
  }
}

export async function getMyFollowedTopics(params: {
  token: string;
  page?: number;
  pageSize?: number;
}): Promise<CommunityTopicItem[]> {
  const token = String(params.token || '').trim();
  if (!token) return [];

  const query = new URLSearchParams({
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 50),
  });

  try {
    const res = await authedFetch(`/content/my/topics/follows?${query.toString()}`, { cache: 'no-store' }, {
      token,
      method: 'GET',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) return [];
    return Array.isArray(json?.data?.list)
      ? (json.data.list as CommunityTopicItem[]).map((item) => normalizeTopicItem(item))
      : [];
  } catch {
    return [];
  }
}

export async function getTopicFollowStatus(params: {
  token: string;
  topicId: string;
}): Promise<TopicFollowResult | null> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  if (!token || !topicId) return null;

  try {
    const res = await authedFetch(`/content/topics/${topicId}/follow-status`, { cache: 'no-store' }, {
      token,
      method: 'GET',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0 || !json?.data) return null;
    return json.data as TopicFollowResult;
  } catch {
    return null;
  }
}

export async function followTopic(params: {
  token: string;
  topicId: string;
}): Promise<{ ok: boolean; message: string; data: TopicFollowResult | null }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  if (!token || !topicId) {
    return { ok: false, message: '参数不完整', data: null };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/follow`, {}, {
      token,
      method: 'POST',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '关注失败'),
        data: null,
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '关注成功'),
      data: (json?.data as TopicFollowResult) || null,
    };
  } catch {
    return { ok: false, message: '关注失败，请稍后重试', data: null };
  }
}

export async function unfollowTopic(params: {
  token: string;
  topicId: string;
}): Promise<{ ok: boolean; message: string; data: TopicFollowResult | null }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  if (!token || !topicId) {
    return { ok: false, message: '参数不完整', data: null };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/follow`, {}, {
      token,
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '取消关注失败'),
        data: null,
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '已取消关注'),
      data: (json?.data as TopicFollowResult) || null,
    };
  } catch {
    return { ok: false, message: '取消关注失败，请稍后重试', data: null };
  }
}

export async function moderatorUpdateTopic(params: {
  token: string;
  topicId: string;
  patch: ModeratorTopicPatch;
}): Promise<{ ok: boolean; message: string; topic: CommunityTopicItem | null }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  if (!token || !topicId) {
    return { ok: false, message: '参数不完整', topic: null };
  }

  const payload: ModeratorTopicPatch = {};
  if (params.patch.announcement !== undefined) {
    payload.announcement = String(params.patch.announcement || '').trim();
  }
  if (params.patch.is_locked !== undefined) {
    payload.is_locked = Boolean(params.patch.is_locked);
  }
  if (params.patch.is_recommended !== undefined) {
    payload.is_recommended = Boolean(params.patch.is_recommended);
  }
  if (params.patch.pinned_post_id !== undefined) {
    const rawPinnedPostId = String(params.patch.pinned_post_id || '').trim();
    payload.pinned_post_id = rawPinnedPostId || null;
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/moderation`, {}, {
      token,
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '保存失败'),
        topic: null,
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '保存成功'),
      topic: (json?.data as CommunityTopicItem) || null,
    };
  } catch {
    return { ok: false, message: '保存失败，请稍后重试', topic: null };
  }
}

export async function moderatorDeleteTopicPost(params: {
  token: string;
  topicId: string;
  postId: string;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  const postId = String(params.postId || '').trim();
  if (!token || !topicId || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/moderation/posts/${postId}`, {}, {
      token,
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '删除失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '删除成功'),
    };
  } catch {
    return { ok: false, message: '删除失败，请稍后重试' };
  }
}

export async function deleteMyCommunityPost(params: {
  token: string;
  postId: string;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  if (!token || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/my/posts/${postId}`, {}, {
      token,
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '删除失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '删除成功'),
    };
  } catch {
    return { ok: false, message: '删除失败，请稍后重试' };
  }
}

export async function setMyCommunityPostStatus(params: {
  token: string;
  postId: string;
  status: 0 | 1;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  const status = params.status === 0 ? 0 : 1;
  if (!token || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/my/posts/${postId}/status`, {}, {
      token,
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '状态更新失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, status === 0 ? '已隐藏' : '已显示'),
    };
  } catch {
    return { ok: false, message: '状态更新失败，请稍后重试' };
  }
}

export async function adminDeleteCommunityPost(params: {
  token: string;
  postId: string;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  if (!token || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/admin/${postId}`, {}, {
      token,
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '删除失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '删除成功'),
    };
  } catch {
    return { ok: false, message: '删除失败，请稍后重试' };
  }
}

export async function adminSetCommunityPostStatus(params: {
  token: string;
  postId: string;
  status: 0 | 1;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const postId = String(params.postId || '').trim();
  const status = params.status === 0 ? 0 : 1;
  if (!token || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/admin/${postId}/status`, {}, {
      token,
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '状态更新失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, status === 0 ? '已隐藏' : '已显示'),
    };
  } catch {
    return { ok: false, message: '状态更新失败，请稍后重试' };
  }
}

export async function moderatorSetTopicPostStatus(params: {
  token: string;
  topicId: string;
  postId: string;
  status: 0 | 1;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  const postId = String(params.postId || '').trim();
  const status = params.status === 0 ? 0 : 1;
  if (!token || !topicId || !postId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/moderation/posts/${postId}/status`, {}, {
      token,
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '状态更新失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, status === 0 ? '已下线' : '已上线'),
    };
  } catch {
    return { ok: false, message: '状态更新失败，请稍后重试' };
  }
}

export async function moderatorDeleteTopicComment(params: {
  token: string;
  topicId: string;
  commentId: string;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  const commentId = String(params.commentId || '').trim();
  if (!token || !topicId || !commentId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/moderation/comments/${commentId}`, {}, {
      token,
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '删除失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, '删除成功'),
    };
  } catch {
    return { ok: false, message: '删除失败，请稍后重试' };
  }
}

export async function moderatorSetTopicCommentStatus(params: {
  token: string;
  topicId: string;
  commentId: string;
  status: 0 | 1;
}): Promise<{ ok: boolean; message: string }> {
  const token = String(params.token || '').trim();
  const topicId = String(params.topicId || '').trim();
  const commentId = String(params.commentId || '').trim();
  const status = params.status === 0 ? 0 : 1;
  if (!token || !topicId || !commentId) {
    return { ok: false, message: '参数不完整' };
  }

  try {
    const res = await authedFetch(`/content/topics/${topicId}/moderation/comments/${commentId}/status`, {}, {
      token,
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.code !== 0) {
      return {
        ok: false,
        message: parseApiResponseMessage(json, '状态更新失败'),
      };
    }
    return {
      ok: true,
      message: parseApiResponseMessage(json, status === 0 ? '已下线' : '已上线'),
    };
  } catch {
    return { ok: false, message: '状态更新失败，请稍后重试' };
  }
}


