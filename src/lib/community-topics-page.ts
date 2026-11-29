import type { Metadata } from 'next';

import type { CommunityTopicItem } from '@/lib/community-api';
import { isNoiseCommunityTopic } from '@/lib/community-ranking';
import { resolveGameName } from '@/lib/game-display-name';
import {
  absoluteUrl,
  buildSeoDescription,
  clampSeoDescription,
  getSiteShareImageUrl,
  normalizeSeoAssetUrl,
  sanitizeSeoText,
} from '@/lib/seo';

export type TopicSort = 'hot' | 'new';
export type TopicTab = 'all' | 'hot' | 'official' | 'new';
export type TopicTypeFilter = '' | 'game' | 'general';

export interface TopicPageResult {
  list: CommunityTopicItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TopicSection {
  id: 'hot' | 'official' | 'new';
  title: string;
  description: string;
  icon: 'hot' | 'official' | 'new';
  result: TopicPageResult;
  pageParam: 'hotPage' | 'officialPage' | 'newPage';
}

export interface CommunityTopicsPageViewProps {
  q: string;
  sort: TopicSort;
  tab: TopicTab;
  typeFilter: TopicTypeFilter;
  page: number;
  searchResult: TopicPageResult | null;
  activeTabResult: TopicPageResult | null;
  sections: TopicSection[];
  hotQuickLinks: CommunityTopicItem[];
}

export const TOPICS_OVERVIEW_HOT_SIZE = 12;
export const TOPICS_OVERVIEW_NEW_SIZE = 12;
export const TOPICS_LIST_PAGE_SIZE = 16;

export const TOPICS_PAGE_DESCRIPTION = buildSeoDescription(
  '浏览 APKScc 社区话题专题目录，发现热门游戏圈子、官方维护版块与最新玩家讨论主题',
  [
    '涵盖安卓游戏攻略交流、版本更新反馈、安装兼容排查与高活跃度玩法讨论专题',
    '支持按热度、最新创建、游戏专题或综合讨论快速筛选，直达对应社区话题与实时动态',
  ],
);

export function clampTopicPage(input?: string): number {
  const parsed = Number(input || 1);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.floor(parsed);
}

export function normalizeTopicSort(input?: string): TopicSort {
  return input === 'new' ? 'new' : 'hot';
}

export function normalizeTopicTab(input?: string): TopicTab {
  if (input === 'hot' || input === 'official' || input === 'new') {
    return input;
  }
  return 'all';
}

export function normalizeTopicTypeFilter(input?: string): TopicTypeFilter {
  if (input === 'game' || input === 'general') {
    return input;
  }
  return '';
}

export function getTopicHref(topic: CommunityTopicItem): string {
  const target = String(topic?.slug || topic?._id || '').trim();
  return target ? `/community/topic/${encodeURIComponent(target)}` : '/community/topics';
}

export function resolveTopicDisplayName(topic: CommunityTopicItem): string {
  const directName = String(topic?.name || '').trim();
  if (directName) return directName;
  if (topic?.app_info) {
    const resolvedGame = resolveGameName(topic.app_info).trim();
    if (resolvedGame) return resolvedGame;
  }
  return '社区话题';
}

export function resolveTopicSquareIcon(topic: CommunityTopicItem): string {
  return String(topic?.app_info?.icon || topic?.icon || '').trim();
}

export function resolveTopicCover(topic: CommunityTopicItem): string {
  return String(topic?.cover || '').trim();
}

export function resolveTopicSummary(topic: CommunityTopicItem, max = 120): string {
  const raw = String(topic?.description || '').trim() || String(topic?.app_info?.summary || '').trim();
  const cleaned = clampSeoDescription(raw, max);
  if (cleaned) return cleaned;
  return clampSeoDescription('玩家讨论、攻略交流与问题反馈专题', max);
}

export function getTopicTypeLabel(topic: CommunityTopicItem): string {
  if (topic?.is_official) return '官方版块';
  if (topic?.type === 'game' || Boolean(topic?.app_id || topic?.app_info)) return '游戏专题';
  if (topic?.type === 'event') return '活动专题';
  return '综合讨论';
}

export function formatTopicStatCount(value?: number | null): string {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  }
  return Math.max(0, Math.round(n)).toLocaleString('zh-CN');
}

export function buildTopicsQueryHref(
  base: Record<string, string | number | undefined>,
  patch?: Record<string, string | number | undefined>,
): string {
  const merged = { ...base, ...(patch || {}) };
  const hasKeyword = Boolean(String(merged.q ?? '').trim());
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(merged)) {
    const raw = String(value ?? '').trim();
    if (!raw) continue;
    if ((key === 'page' || key.endsWith('Page')) && raw === '1') continue;
    if (key === 'tab' && raw === 'all') continue;
    if (key === 'type' && raw === '') continue;
    if (key === 'sort' && raw === 'hot' && !hasKeyword) continue;
    params.set(key, raw);
  }

  const query = params.toString();
  return query ? `/community/topics?${query}` : '/community/topics';
}

export function resolveCommunityTopicsCanonicalPath(params: {
  q?: string;
  tab: TopicTab;
  typeFilter: TopicTypeFilter;
  page: number;
  hotPage: number;
  officialPage: number;
  newPage: number;
}): string {
  const q = String(params.q || '').trim();
  if (q || params.typeFilter) {
    return '/community/topics';
  }
  if (params.tab !== 'all') {
    return buildTopicsQueryHref({ tab: params.tab, page: params.page });
  }
  return buildTopicsQueryHref({
    hotPage: params.hotPage,
    officialPage: params.officialPage,
    newPage: params.newPage,
  });
}

function getTabTitleLabel(tab: TopicTab): string {
  if (tab === 'official') return '官方版块';
  if (tab === 'new') return '最新话题';
  if (tab === 'hot') return '热门话题';
  return '社区话题';
}

export function buildCommunityTopicsMetadata(params: {
  siteName: string;
  shareImage?: string | null;
  q?: string;
  tab: TopicTab;
  typeFilter: TopicTypeFilter;
  page: number;
  hotPage: number;
  officialPage: number;
  newPage: number;
  hotTopics?: CommunityTopicItem[];
}): Metadata {
  const siteName = String(params.siteName || 'APKScc').trim() || 'APKScc';
  const q = String(params.q || '').trim();
  const tab = params.tab;
  const typeFilter = params.typeFilter;
  const page = Math.max(1, Number(params.page || 1));
  const hotPage = Math.max(1, Number(params.hotPage || 1));
  const officialPage = Math.max(1, Number(params.officialPage || 1));
  const newPage = Math.max(1, Number(params.newPage || 1));

  const canonicalPath = resolveCommunityTopicsCanonicalPath({
    q,
    tab,
    typeFilter,
    page,
    hotPage,
    officialPage,
    newPage,
  });

  const isNoindex = Boolean(q || typeFilter);
  const typePrefix = typeFilter === 'game' ? '游戏专题 - ' : typeFilter === 'general' ? '综合讨论 - ' : '';

  let title: string;
  let description: string;

  if (q) {
    const safeKeyword = sanitizeSeoText(q) || q;
    title = `${siteName} 社区话题搜索 - ${safeKeyword}`;
    description = `搜索「${safeKeyword}」相关社区话题，查看安卓游戏讨论专题、攻略交流和玩家反馈。`;
  } else if (tab === 'official') {
    const pageSuffix = page > 1 ? `（第 ${page} 页）` : '';
    title = `${typePrefix}${siteName} 官方社区版块${pageSuffix} - 公告与反馈专题`;
    description = TOPICS_PAGE_DESCRIPTION;
  } else if (tab === 'new') {
    const pageSuffix = page > 1 ? `（第 ${page} 页）` : '';
    title = `${typePrefix}${siteName} 最新社区话题${pageSuffix} - 新游讨论与玩家专题`;
    description = TOPICS_PAGE_DESCRIPTION;
  } else if (tab === 'hot') {
    const pageSuffix = page > 1 ? `（第 ${page} 页）` : '';
    title = `${typePrefix}${siteName} 热门社区话题${pageSuffix} - 高热游戏专题排行`;
    description = TOPICS_PAGE_DESCRIPTION;
  } else {
    const overviewPage = Math.max(hotPage, officialPage, newPage);
    const pageSuffix = overviewPage > 1 ? `（第 ${overviewPage} 页）` : '';
    title = `${typePrefix}${siteName} 社区话题${pageSuffix} - 热门专题、官方版块与玩家讨论`;
    description = TOPICS_PAGE_DESCRIPTION;
  }

  const hotTopicKeywords = (params.hotTopics || [])
    .filter((topic) => !isNoiseCommunityTopic(topic))
    .map((topic) => sanitizeSeoText(resolveTopicDisplayName(topic)))
    .filter(Boolean)
    .slice(0, 4);

  const keywords = Array.from(
    new Set([
      `${siteName}社区话题`,
      '社区话题',
      '安卓游戏专题',
      '官方版块',
      '手游讨论圈',
      '游戏攻略交流',
      ...hotTopicKeywords,
    ]),
  );

  const shareImage = getSiteShareImageUrl(params.shareImage);

  return {
    title: { absolute: title },
    description,
    keywords,
    robots: isNoindex
      ? { index: false, follow: true }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-image-preview': 'large',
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
      url: absoluteUrl(canonicalPath),
      siteName,
      type: 'website',
      locale: 'zh_CN',
      images: shareImage
        ? [{ url: shareImage, width: 1200, height: 630, alt: `${siteName} 社区话题` }]
        : [],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: shareImage ? [shareImage] : [],
    },
  };
}

export function buildCommunityTopicsJsonLdGraph(params: {
  siteName: string;
  canonicalPath: string;
  q?: string;
  tab: TopicTab;
  page: number;
  topics: CommunityTopicItem[];
}): {
  breadcrumbJsonLd: Record<string, unknown>;
  collectionJsonLd: Record<string, unknown>;
  itemListJsonLd: Record<string, unknown> | null;
} {
  const siteName = String(params.siteName || 'APKScc').trim() || 'APKScc';
  const canonicalUrl = absoluteUrl(params.canonicalPath);
  const q = String(params.q || '').trim();
  const tab = params.tab;
  const page = Math.max(1, Number(params.page || 1));

  const dedupedMap = new Map<string, CommunityTopicItem>();
  for (const topic of params.topics || []) {
    const key = String(topic?._id || topic?.slug || '').trim();
    if (!key || dedupedMap.has(key)) continue;
    dedupedMap.set(key, topic);
    if (dedupedMap.size >= 36) break;
  }
  const dedupedTopics = Array.from(dedupedMap.values());

  let latestModified: string | undefined;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const topic of dedupedTopics) {
    const candidate = String(topic.last_activity_at || topic.last_post_at || '').trim();
    if (!candidate) continue;
    const parsed = Date.parse(candidate);
    if (Number.isFinite(parsed) && parsed > latestMs) {
      latestMs = parsed;
      latestModified = candidate;
    }
  }

  const breadcrumbItems: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: siteName,
      item: absoluteUrl('/'),
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: `${siteName} 社区`,
      item: absoluteUrl('/community'),
    },
    {
      '@type': 'ListItem',
      position: 3,
      name: '社区话题',
      item: absoluteUrl('/community/topics'),
    },
  ];

  if (!q && (tab !== 'all' || page > 1)) {
    const tabLabel = tab !== 'all' ? getTabTitleLabel(tab) : '';
    const leafName = tabLabel
      ? page > 1
        ? `${tabLabel}（第 ${page} 页）`
        : tabLabel
      : `第 ${page} 页`;
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 4,
      name: leafName,
      item: canonicalUrl,
    });
  }

  const breadcrumbJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const itemListId = `${canonicalUrl}#itemlist`;
  const itemListJsonLd: Record<string, unknown> | null =
    dedupedTopics.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          '@id': itemListId,
          name: q ? `${siteName} 社区话题搜索：${q}` : `${siteName} 社区话题专题`,
          itemListOrder: 'https://schema.org/ItemListOrderDescending',
          numberOfItems: dedupedTopics.length,
          itemListElement: dedupedTopics.map((topic, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: absoluteUrl(getTopicHref(topic)),
            name: resolveTopicDisplayName(topic),
            description: resolveTopicSummary(topic, 140) || undefined,
            image:
              normalizeSeoAssetUrl(
                resolveTopicSquareIcon(topic) || resolveTopicCover(topic),
              ) || undefined,
          })),
        }
      : null;

  const collectionName = q
    ? `${siteName} 社区话题搜索：${q}`
    : tab !== 'all'
      ? `${siteName} ${getTabTitleLabel(tab)}${page > 1 ? `（第 ${page} 页）` : ''}`
      : `${siteName} 社区话题${page > 1 ? `（第 ${page} 页）` : ''}`;

  const collectionJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonicalUrl}#collection`,
    name: collectionName,
    description: TOPICS_PAGE_DESCRIPTION,
    inLanguage: 'zh-CN',
    url: canonicalUrl,
    ...(latestModified ? { dateModified: latestModified } : {}),
    isPartOf: {
      '@type': 'WebSite',
      name: siteName,
      url: absoluteUrl('/'),
    },
    ...(itemListJsonLd ? { mainEntity: { '@id': itemListId } } : {}),
  };

  return {
    breadcrumbJsonLd,
    collectionJsonLd,
    itemListJsonLd,
  };
}

export function serializeTopicsJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
