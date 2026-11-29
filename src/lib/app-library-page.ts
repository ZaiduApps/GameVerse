import type { Metadata } from 'next';

import { resolveGameName } from '@/lib/game-display-name';
import { GAME_LIBRARY_BROWSE_MAX_PAGES } from '@/lib/game-library';
import {
  absoluteUrl,
  buildSeoDescription,
  getSiteShareImageUrl,
  normalizeSeoAssetUrl,
} from '@/lib/seo';
import type { ApiGame } from '@/types';

const NOISE_TAG_PATTERN = /^#|创收最高|热门免费|热门付费/;
const MAX_SLIM_TAGS = 8;
const MAX_JSONLD_GAMES = 12;

export function parseAppLibraryPageParam(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return parsed;
}

export function resolveLibraryMaxPage(input: {
  totals: Array<{ total: number; pageSize: number }>;
  browseMode: boolean;
  maxBrowsePages?: number;
}): number {
  const rawMax = (Array.isArray(input.totals) ? input.totals : []).reduce((max, item) => {
    const total = Number(item?.total || 0);
    const pageSize = Math.max(1, Number(item?.pageSize || 1));
    if (!Number.isFinite(total) || total <= 0) return max;
    return Math.max(max, Math.ceil(total / pageSize));
  }, 1);

  if (!input.browseMode) {
    return Math.max(1, rawMax);
  }

  const browseCap = Math.max(
    1,
    Math.floor(Number(input.maxBrowsePages ?? GAME_LIBRARY_BROWSE_MAX_PAGES) || GAME_LIBRARY_BROWSE_MAX_PAGES),
  );
  return Math.max(1, Math.min(rawMax, browseCap));
}

function normalizeSlimTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const rawTag of tags) {
    const tag = String(rawTag ?? '').trim();
    if (!tag || NOISE_TAG_PATTERN.test(tag) || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
    if (result.length >= MAX_SLIM_TAGS) break;
  }
  return result;
}

function slimGameMetadata(metadata: ApiGame['metadata']): ApiGame['metadata'] | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;

  const chs = String(metadata.chs || '').trim();
  const cht = String(metadata.cht || '').trim();
  const en = String(metadata.en || '').trim();
  const region = String(metadata.region || '').trim();
  const deviceList = Array.isArray(metadata.deviceList)
    ? Array.from(
        new Set(
          metadata.deviceList
            .map((device) => String(device || '').trim())
            .filter(Boolean),
        ),
      )
    : [];

  const next: NonNullable<ApiGame['metadata']> = {};
  if (chs) next.chs = chs;
  if (cht) next.cht = cht;
  if (en) next.en = en;
  if (region) next.region = region;
  if (deviceList.length > 0) next.deviceList = deviceList;

  return Object.keys(next).length > 0 ? next : undefined;
}

/** 裁剪传给客户端组件的单条游戏字段，剔除未用的 keywords / _score / original_url 等大字段。 */
export function slimLibraryGame(game: ApiGame): ApiGame {
  const slimmed: ApiGame = {
    _id: String(game._id || ''),
    pkg: String(game.pkg || ''),
    name: String(game.name || ''),
    summary: String(game.summary || ''),
    star: Number(game.star || 0),
    icon: String(game.icon || ''),
    header_image: String(game.header_image || ''),
    tags: normalizeSlimTags(game.tags),
  };

  if (game.version) slimmed.version = String(game.version).trim();
  if (game.latest_at) slimmed.latest_at = String(game.latest_at).trim();
  if (typeof game.file_size === 'number' && Number.isFinite(game.file_size)) {
    slimmed.file_size = game.file_size;
  } else if (game.file_size === null) {
    slimmed.file_size = null;
  }
  if (game.source_type) slimmed.source_type = String(game.source_type).trim();

  const metadata = slimGameMetadata(game.metadata);
  if (metadata) {
    slimmed.metadata = metadata;
  }

  return slimmed;
}

export function buildAppLibraryPageHref(page: number, keyword: string, category: string): string {
  const params = new URLSearchParams();
  const cleanKeyword = String(keyword || '').trim();
  const cleanCategory = String(category || '').trim();
  if (cleanKeyword) params.set('q', cleanKeyword);
  if (cleanCategory && cleanCategory !== 'all') params.set('category', cleanCategory);
  if (page > 1) params.set('page', String(page));
  const queryString = params.toString();
  return queryString ? `/app?${queryString}` : '/app';
}

export function buildAppLibraryDescription(siteName: string): string {
  const safeSiteName = String(siteName || 'APKScc').trim() || 'APKScc';
  return buildSeoDescription(
    `浏览 ${safeSiteName} 游戏库，发现热门国际服与精品安卓游戏、应用下载资源`,
    [
      '支持按分类、评分、关键词和热度快速筛选作品',
      '每个详情页提供 APK 版本、更新时间、截图素材、资源入口和社区反馈，方便比较近期值得安装与持续关注的内容',
      '适合查找国际服手游、热门应用、二次元 RPG、射击竞技、MMO、休闲益智和更新活跃的安卓资源',
    ],
  );
}

export function buildAppLibraryMetadata(input: {
  siteName: string;
  shareImage?: string | null;
  page: number;
  keyword: string;
  category: string;
  ready: boolean;
}): Metadata {
  const siteName = String(input.siteName || 'APKScc').trim() || 'APKScc';
  const keyword = String(input.keyword || '').trim();
  const category = String(input.category || '').trim();
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  const hasCategory = Boolean(category && category !== 'all');
  const hasQuery = Boolean(keyword || hasCategory);
  const pageTitleSuffix = page > 1 ? `（第 ${page} 页）` : '';

  const title = keyword
    ? `搜索「${keyword}」 - ${siteName} 游戏库${pageTitleSuffix}`
    : hasCategory
      ? `${category} - ${siteName} 游戏库${pageTitleSuffix}`
      : `${siteName} 游戏库 - 热门安卓游戏与应用下载${pageTitleSuffix}`;

  const description = buildAppLibraryDescription(siteName);
  const shareImage = getSiteShareImageUrl(input.shareImage);
  const canonicalPath = hasQuery ? '/app' : page > 1 ? `/app?page=${page}` : '/app';

  const robots: Metadata['robots'] = hasQuery
    ? { index: false, follow: false }
    : page > 1 || !input.ready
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
        };

  return {
    title: { absolute: title },
    description,
    keywords: ['安卓游戏下载', '游戏库', '国际服手游', '热门APK下载', '精品安卓应用', siteName],
    robots,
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
      images: [shareImage],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [shareImage],
    },
  };
}

function getGameHref(game: ApiGame): string {
  const target = String(game.pkg || game._id || '').trim();
  return target ? `/app/${encodeURIComponent(target)}` : '/app';
}

export function buildAppLibraryJsonLd(input: {
  siteName: string;
  description: string;
  canonicalPath: string;
  page: number;
  games: ApiGame[];
}) {
  const siteName = String(input.siteName || 'APKScc').trim() || 'APKScc';
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  const pageSuffix = page > 1 ? `（第 ${page} 页）` : '';
  const visibleGames = (Array.isArray(input.games) ? input.games : []).slice(0, MAX_JSONLD_GAMES);

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${siteName} 游戏库${pageSuffix}`,
    description: input.description,
    inLanguage: 'zh-CN',
    url: absoluteUrl(input.canonicalPath),
    isPartOf: {
      '@type': 'WebSite',
      name: siteName,
      url: absoluteUrl('/'),
    },
  };

  if (visibleGames.length > 0) {
    jsonLd.mainEntity = {
      '@type': 'ItemList',
      name: `${siteName} 热门游戏列表${pageSuffix}`,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      numberOfItems: visibleGames.length,
      itemListElement: visibleGames.map((game, index) => {
        const image = normalizeSeoAssetUrl(game.header_image || game.icon);
        return {
          '@type': 'ListItem',
          position: index + 1,
          url: absoluteUrl(getGameHref(game)),
          name: resolveGameName(game) || '热门游戏',
          ...(image ? { image } : {}),
        };
      }),
    };
  }

  return jsonLd;
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
