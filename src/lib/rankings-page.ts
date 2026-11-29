import type { Metadata } from 'next';

import { resolveGameName } from '@/lib/game-display-name';
import {
  absoluteUrl,
  buildSeoDescription,
  getSiteShareImageUrl,
  normalizeSeoAssetUrl,
} from '@/lib/seo';
import type { ApiGame } from '@/types';

export type RankingTab = 'hot' | 'downloads' | 'rating' | 'latest';

export interface RankingTabMeta {
  id: RankingTab;
  label: string;
  shortLabel: string;
  metricLabel: string;
  accentBarClass: string;
  accentTextClass: string;
  activeTabClass: string;
  ruleSummary: string;
}

export const DEFAULT_RANKING_TAB: RankingTab = 'hot';
export const DEFAULT_RANKING_LIMIT = 20;
export const RANKING_LIMIT_OPTIONS = [10, 20, 30] as const;

export const RANKING_TABS: readonly RankingTabMeta[] = [
  {
    id: 'hot',
    label: '综合热门榜',
    shortLabel: '热门榜',
    metricLabel: '热度',
    accentBarClass: 'bg-tone-red',
    accentTextClass: 'text-tone-red',
    activeTabClass: 'border-tone-red/60 bg-tone-red/10 text-tone-red',
    ruleSummary: '聚合站内运营重点推荐与玩家高关注国际服/二次元新作，按活跃更新时间排序。',
  },
  {
    id: 'downloads',
    label: '下载热度榜',
    shortLabel: '热度榜',
    metricLabel: '下载量',
    accentBarClass: 'bg-tone-blue',
    accentTextClass: 'text-tone-blue',
    activeTabClass: 'border-tone-blue/60 bg-tone-blue/10 text-tone-blue',
    ruleSummary: '按真实累计下载量级降序排列，同量级下优先参考口碑评分与近期更新活跃度。',
  },
  {
    id: 'rating',
    label: '口碑评分榜',
    shortLabel: '评分榜',
    metricLabel: '评分',
    accentBarClass: 'bg-tone-amber',
    accentTextClass: 'text-tone-amber',
    activeTabClass: 'border-tone-amber/60 bg-tone-amber/10 text-tone-amber',
    ruleSummary: '按站内玩家评分从高到低排列，同分优先展示下载规模更大、社区活跃度更高的作品。',
  },
  {
    id: 'latest',
    label: '最近更新榜',
    shortLabel: '更新榜',
    metricLabel: '更新日期',
    accentBarClass: 'bg-tone-cyan',
    accentTextClass: 'text-tone-cyan',
    activeTabClass: 'border-tone-cyan/60 bg-tone-cyan/10 text-tone-cyan',
    ruleSummary: '按最近版本更新时间倒序排列，便于第一时间追踪版本迭代与新开服动态。',
  },
] as const;

export interface RankingApiGame extends ApiGame {
  download_count?: number;
  is_hot?: boolean;
}

export interface RankingRow {
  id: string;
  pkg: string;
  title: string;
  summary: string;
  imageUrl: string;
  region: string;
  tags: string[];
  ratingText: string;
  ratingValue: number;
  downloadsText: string;
  downloadsScore: number;
  latestDateText: string;
  isHot: boolean;
  version?: string;
}

const NOISE_TAG_PATTERN = /^#|创收最高|热门免费|热门付费/;
const PLACEHOLDER_DOWNLOAD_PATTERN = /^(?:未知下载量|暂无|unknown|n\/a|--|0)$/i;

export function normalizeRankingTab(input: unknown): RankingTab {
  const value = String(input ?? '').trim();
  if (value === 'downloads' || value === 'rating' || value === 'latest' || value === 'hot') {
    return value;
  }
  return DEFAULT_RANKING_TAB;
}

export function clampRankingLimit(input: unknown, fallback = DEFAULT_RANKING_LIMIT): number {
  const parsed = Number(input);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(50, Math.max(5, Math.floor(parsed)));
}

export function getRankingTabMeta(tab: RankingTab): RankingTabMeta {
  return RANKING_TABS.find((item) => item.id === tab) ?? RANKING_TABS[0];
}

export function formatRankingRating(star: unknown): string {
  const value = Number(star);
  if (!Number.isFinite(value) || value <= 0 || value > 5) return '';
  return value.toFixed(1);
}

export function parseRankingDownloadScore(downloadCount: unknown, downloadCountShow: unknown): number {
  const numeric = Number(downloadCount);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;

  const text = String(downloadCountShow ?? '').trim();
  if (!text || PLACEHOLDER_DOWNLOAD_PATTERN.test(text)) return 0;

  const cleaned = text.replace(/,/g, '');
  const yiMatch = cleaned.match(/^([\d.]+)\s*亿/u);
  if (yiMatch) {
    const val = Number(yiMatch[1]) * 1e8;
    return Number.isFinite(val) ? val : 0;
  }
  const wanMatch = cleaned.match(/^([\d.]+)\s*万/u);
  if (wanMatch) {
    const val = Number(wanMatch[1]) * 1e4;
    return Number.isFinite(val) ? val : 0;
  }
  const plain = Number(cleaned.replace(/[^\d.]/g, ''));
  return Number.isFinite(plain) && plain > 0 ? plain : 0;
}

export function formatRankingDownloads(downloadCount: unknown, downloadCountShow: unknown): string {
  const rawText = String(downloadCountShow ?? '').trim();
  if (rawText && PLACEHOLDER_DOWNLOAD_PATTERN.test(rawText) && !Number(downloadCount)) {
    return '';
  }

  const score = parseRankingDownloadScore(downloadCount, rawText);
  if (score <= 0) return '';

  const hasPlus = rawText.includes('+') || score >= 1000;
  const suffix = hasPlus ? '+' : '';

  if (score >= 1e8) {
    const yi = score / 1e8;
    const formatted = Number.isInteger(yi) ? yi.toLocaleString('en-US') : yi.toFixed(1);
    return `${formatted}亿${suffix}`;
  }
  if (score >= 1e4) {
    const wan = Math.round(score / 1e4);
    return `${wan.toLocaleString('en-US')}万${suffix}`;
  }
  return `${Math.round(score).toLocaleString('en-US')}${suffix}`;
}

/** 固定以北京时间（UTC+8）格式化为 YYYY-MM-DD，确保 SSR/CSR 一致。 */
export function formatRankingDate(iso: unknown): string {
  const raw = String(iso ?? '').trim();
  if (!raw) return '';
  const date = new Date(raw);
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return '';
  const shanghai = new Date(ms + 8 * 3600_000);
  return shanghai.toISOString().slice(0, 10);
}

/** 过滤噪声标签并合并「角色扮演 / 角色扮演游戏」类重复词，最多保留 max 条。 */
export function cleanRankingTags(tags: unknown, max = 2): string[] {
  if (!Array.isArray(tags)) return [];
  const candidates: string[] = [];
  for (const raw of tags) {
    const tag = String(raw ?? '').trim();
    if (!tag || NOISE_TAG_PATTERN.test(tag)) continue;
    if (!candidates.includes(tag)) candidates.push(tag);
  }

  const result: string[] = [];
  for (const tag of candidates) {
    const base = tag.endsWith('游戏') && tag.length > 2 ? tag.slice(0, -2) : tag;
    const hasShorterSibling =
      tag !== base && candidates.some((other) => other === base);
    if (hasShorterSibling) continue;
    if (!result.includes(tag)) result.push(tag);
    if (result.length >= max) break;
  }
  return result;
}

export function buildRankingsHref(input: {
  tag?: string;
  limit?: number;
  tab?: RankingTab;
  showTags?: boolean;
}): string {
  const params = new URLSearchParams();
  const tag = String(input.tag || '').trim();
  const limit = Number(input.limit || 0);
  const tab = normalizeRankingTab(input.tab);

  if (tag) params.set('tag', tag);
  if (Number.isFinite(limit) && limit > 0 && limit !== DEFAULT_RANKING_LIMIT) {
    params.set('limit', String(limit));
  }
  if (tab !== DEFAULT_RANKING_TAB) params.set('tab', tab);
  if (input.showTags) params.set('showTags', '1');

  const query = params.toString();
  return query ? `/rankings?${query}` : '/rankings';
}

export function buildRankingsMetadata(input: {
  siteName: string;
  shareImage?: string | null;
  activeTag: string;
  activeTab: RankingTab;
  hasParamPage: boolean;
  hasData: boolean;
}): Metadata {
  const siteName = String(input.siteName || 'APKScc').trim() || 'APKScc';
  const activeTag = String(input.activeTag || '').trim();
  const tabMeta = getRankingTabMeta(input.activeTab);

  const title = activeTag
    ? `${siteName} ${activeTag}${tabMeta.shortLabel} - 热门安卓游戏排行榜`
    : `${siteName} 热门安卓游戏排行榜 - 国际服与高分手游推荐`;

  const description = activeTag
    ? buildSeoDescription(`查看 ${siteName} ${activeTag} 相关游戏${tabMeta.label}`, [
        '按口碑评分、累计下载热度、近期更新与站内热门聚合整理',
        '支持直达详情页核对版本、安装包体积、下载渠道与社区评价',
        `适合快速发现高口碑${activeTag}安卓手游与实用资源`,
      ])
    : buildSeoDescription(`查看 ${siteName} 热门安卓游戏排行榜`, [
        '涵盖综合热门榜、下载热度榜、口碑评分榜与最近更新榜四维榜单',
        '支持按游戏题材筛选并直达详情页核对 APK 版本、更新时间、截图与可用下载入口',
        '帮助玩家快速锁定近期高人气国际服、二次元手游与热门精品安卓应用',
      ]);

  const shareImage = getSiteShareImageUrl(input.shareImage);
  const indexable = !input.hasParamPage && input.hasData;

  return {
    title: { absolute: title },
    description,
    keywords: [
      '安卓游戏排行榜',
      '热门手游榜',
      '国际服手游排行',
      '高分安卓游戏',
      '下载热度榜',
      siteName,
    ],
    robots: indexable
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-image-preview': 'large',
            'max-snippet': -1,
            'max-video-preview': -1,
          },
        }
      : {
          index: false,
          follow: true,
        },
    alternates: {
      canonical: '/rankings',
      languages: {
        'zh-CN': '/rankings',
        'x-default': '/rankings',
      },
    },
    openGraph: {
      title,
      description,
      url: absoluteUrl('/rankings'),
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

export function getRankingGameHref(game: Pick<RankingRow, 'id' | 'pkg'>): string {
  const target = String(game.pkg || game.id || '').trim();
  return target ? `/app/${encodeURIComponent(target)}` : '/app';
}

export function buildRankingsJsonLd(input: {
  siteName: string;
  tabLabel: string;
  rows: RankingRow[];
}) {
  const siteName = String(input.siteName || 'APKScc').trim() || 'APKScc';
  const listed = (Array.isArray(input.rows) ? input.rows : []).slice(0, 20);

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${siteName} 热门安卓游戏排行榜`,
    description: `按${input.tabLabel}整理的 ${siteName} 热门安卓游戏榜单，支持直达详情页核对版本与下载资源。`,
    inLanguage: 'zh-CN',
    url: absoluteUrl('/rankings'),
    isPartOf: {
      '@type': 'WebSite',
      name: siteName,
      url: absoluteUrl('/'),
    },
  };

  if (listed.length > 0) {
    jsonLd.mainEntity = {
      '@type': 'ItemList',
      name: `${siteName} ${input.tabLabel}`,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      numberOfItems: listed.length,
      itemListElement: listed.map((game, index) => {
        const image = normalizeSeoAssetUrl(game.imageUrl);
        return {
          '@type': 'ListItem',
          position: index + 1,
          url: absoluteUrl(getRankingGameHref(game)),
          name: game.title,
          ...(image ? { image } : {}),
        };
      }),
    };
  }

  return jsonLd;
}

export function serializeRankingJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function toRankingRow(game: RankingApiGame, index: number): RankingRow {
  const title = resolveGameName(game) || '未命名游戏';
  const ratingNum = Number(game.star || 0);
  const ratingText = formatRankingRating(ratingNum);
  const downloadsScore = parseRankingDownloadScore(game.download_count, game.download_count_show);
  const downloadsText = formatRankingDownloads(game.download_count, game.download_count_show);

  return {
    id: String(game._id || `ranking-${index}`),
    pkg: String(game.pkg || '').trim(),
    title,
    summary: String(game.summary || '').trim(),
    imageUrl: String(game.icon || '').trim() || '/favicon.ico',
    region: String(game.metadata?.region || '').trim(),
    tags: cleanRankingTags(game.tags, 2),
    ratingText,
    ratingValue: Number.isFinite(ratingNum) ? ratingNum : 0,
    downloadsText,
    downloadsScore,
    latestDateText: formatRankingDate(game.latest_at),
    isHot: Boolean(game.is_hot),
    version: String(game.version || '').trim() || undefined,
  };
}
