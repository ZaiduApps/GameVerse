import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { cache } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock3,
  Crown,
  Flame,
  Info,
  Layers,
  Medal,
  Star,
  TrendingUp,
  Trophy,
} from 'lucide-react';

import Breadcrumbs from '@/components/layout/Breadcrumbs';
import { trackedApiFetch } from '@/lib/api';
import { BREADCRUMB_ROOT } from '@/lib/breadcrumbs';
import { CATEGORY_PAGES, buildCategoryPath, categoryDisplayName } from '@/lib/category-pages';
import { resolveGameName } from '@/lib/game-display-name';
import { getPreviewImageUrl } from '@/lib/image-preview';
import {
  DEFAULT_RANKING_LIMIT,
  RANKING_LIMIT_OPTIONS,
  RANKING_TABS,
  buildRankingsHref,
  buildRankingsJsonLd,
  buildRankingsMetadata,
  clampRankingLimit,
  cleanRankingTags,
  formatRankingDate,
  getRankingGameHref,
  getRankingTabMeta,
  normalizeRankingTab,
  serializeRankingJsonLd,
  toRankingRow,
  type RankingApiGame,
  type RankingRow,
  type RankingTab,
} from '@/lib/rankings-page';
import { getPublicSiteConfig } from '@/lib/site-config';
import { cn } from '@/lib/utils';

type RankingsPayload = {
  code?: number;
  data?: {
    rating?: RankingApiGame[];
    downloads?: RankingApiGame[];
    latest?: RankingApiGame[];
    hot?: RankingApiGame[];
    updated_at?: string;
  };
};

type RankingsData = {
  rating: RankingRow[];
  downloads: RankingRow[];
  latest: RankingRow[];
  hot: RankingRow[];
  updatedAt: string;
  tags: string[];
};

type RankingsSearchParams = {
  tag?: string;
  limit?: string;
  tab?: string;
  showTags?: string;
};

const FALLBACK_ICON = '/favicon.ico';
const RANKINGS_TIMEOUT_MS = 6000;
const BASE_CATEGORY_TAGS = CATEGORY_PAGES.slice(0, 10).map((item) => item.name);

const TAB_ICONS: Record<RankingTab, typeof Flame> = {
  hot: Flame,
  downloads: TrendingUp,
  rating: Star,
  latest: Clock3,
};

function dedupeRows(rows: RankingRow[]): RankingRow[] {
  const map = new Map<string, RankingRow>();
  for (const row of rows) {
    const key = String(row.pkg || row.id).trim();
    if (!key || map.has(key)) continue;
    map.set(key, row);
  }
  return Array.from(map.values());
}

function mapApiRows(games: RankingApiGame[] | undefined, limit: number): RankingRow[] {
  const list = Array.isArray(games) ? games : [];
  return dedupeRows(
    list.map((game, index) => {
      const row = toRankingRow(game, index);
      return {
        ...row,
        title: resolveGameName(game) || row.title,
      };
    }),
  ).slice(0, limit);
}

const getRankingsData = cache(async (limit = DEFAULT_RANKING_LIMIT, tag = ''): Promise<RankingsData> => {
  const fallback: RankingsData = {
    rating: [],
    downloads: [],
    latest: [],
    hot: [],
    updatedAt: '',
    tags: BASE_CATEGORY_TAGS,
  };

  try {
    const params = new URLSearchParams({ limit: String(limit) });
    if (tag) {
      params.set('tag', tag);
    }
    const res = await trackedApiFetch(`/game/rankings?${params.toString()}`, {
      cache: 'force-cache',
      next: { revalidate: 900 },
      timeoutMs: RANKINGS_TIMEOUT_MS,
      logKey: 'rankings-page',
    });
    if (!res.ok) return fallback;

    const json = (await res.json()) as RankingsPayload;
    if (Number(json?.code ?? -1) !== 0) return fallback;

    const ratingGames = Array.isArray(json?.data?.rating) ? json.data.rating : [];
    const downloadGames = Array.isArray(json?.data?.downloads) ? json.data.downloads : [];
    const latestGames = Array.isArray(json?.data?.latest) ? json.data.latest : [];
    const hotGames = Array.isArray(json?.data?.hot) ? json.data.hot : [];

    const liveTags = cleanRankingTags(
      [...hotGames, ...downloadGames, ...ratingGames, ...latestGames].flatMap((row) =>
        Array.isArray(row?.tags) ? row.tags : [],
      ),
      16,
    );
    const mergedTags = Array.from(new Set([...BASE_CATEGORY_TAGS, ...liveTags])).slice(0, 18);

    return {
      rating: mapApiRows(ratingGames, limit).sort((a, b) => b.ratingValue - a.ratingValue),
      downloads: mapApiRows(downloadGames, limit).sort(
        (a, b) => b.downloadsScore - a.downloadsScore,
      ),
      latest: mapApiRows(latestGames, limit),
      hot: mapApiRows(hotGames, limit),
      updatedAt: String(json?.data?.updated_at || '').trim(),
      tags: mergedTags,
    };
  } catch {
    return fallback;
  }
});

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<RankingsSearchParams>;
}): Promise<Metadata> {
  const params = await searchParams;
  const activeTag = String(params?.tag || '').trim();
  const activeLimit = clampRankingLimit(params?.limit, DEFAULT_RANKING_LIMIT);
  const activeTab = normalizeRankingTab(params?.tab);
  const hasParamPage = Boolean(
    activeTag ||
      String(params?.limit || '').trim() ||
      String(params?.tab || '').trim() ||
      String(params?.showTags || '').trim(),
  );

  const [config, rankingData] = await Promise.all([
    getPublicSiteConfig(300),
    getRankingsData(activeLimit, activeTag),
  ]);
  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';
  const shareImage = String(config?.basic?.share_image || '').trim();
  const hasData =
    rankingData.hot.length > 0 ||
    rankingData.downloads.length > 0 ||
    rankingData.rating.length > 0 ||
    rankingData.latest.length > 0;

  return buildRankingsMetadata({
    siteName,
    shareImage,
    activeTag,
    activeTab,
    hasParamPage,
    hasData,
  });
}

function getPrimaryMetricBadge(row: RankingRow, tab: RankingTab): {
  label: string;
  toneClass: string;
} {
  if (tab === 'downloads') {
    return {
      label: row.downloadsText ? `下载 ${row.downloadsText}` : row.ratingText ? `评分 ${row.ratingText}` : '热门下载',
      toneClass: 'border-tone-blue/30 bg-tone-blue/10 text-tone-blue',
    };
  }
  if (tab === 'rating') {
    return {
      label: row.ratingText ? `${row.ratingText} 分` : '高分推荐',
      toneClass: 'border-tone-amber/35 bg-tone-amber/10 text-tone-amber',
    };
  }
  if (tab === 'latest') {
    return {
      label: row.latestDateText || '近期更新',
      toneClass: 'border-tone-cyan/30 bg-tone-cyan/10 text-tone-cyan',
    };
  }
  return {
    label: row.downloadsText
      ? row.downloadsText
      : row.ratingText
        ? `${row.ratingText} 分`
        : row.isHot
          ? '站内精选'
          : '热门推荐',
    toneClass: 'border-tone-red/30 bg-tone-red/10 text-tone-red',
  };
}

function PodiumCard({
  row,
  rank,
  tab,
}: {
  row: RankingRow;
  rank: 1 | 2 | 3;
  tab: RankingTab;
}) {
  const href = getRankingGameHref(row);
  const iconSrc = getPreviewImageUrl(row.imageUrl, 160) || FALLBACK_ICON;
  const metric = getPrimaryMetricBadge(row, tab);

  const podiumStyles = {
    1: {
      orderClass: 'md:order-2 md:-mt-1',
      topBarClass: 'bg-tone-amber',
      rankTextClass: 'text-tone-amber',
      cornerClass: 'border-tone-amber/60',
      badgeLabel: 'TOP 01',
      Icon: Crown,
    },
    2: {
      orderClass: 'md:order-1',
      topBarClass: 'bg-tone-blue',
      rankTextClass: 'text-tone-blue',
      cornerClass: 'border-tone-blue/50',
      badgeLabel: 'TOP 02',
      Icon: Medal,
    },
    3: {
      orderClass: 'md:order-3',
      topBarClass: 'bg-tone-red',
      rankTextClass: 'text-tone-red',
      cornerClass: 'border-tone-red/50',
      badgeLabel: 'TOP 03',
      Icon: Medal,
    },
  }[rank];

  const RankIcon = podiumStyles.Icon;

  return (
    <article
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-border/60 bg-card p-5 shadow-sm transition-colors [@media(hover:hover)]:hover:border-primary/45',
        podiumStyles.orderClass,
      )}
    >
      <div className={cn('absolute inset-x-0 top-0 h-0.5', podiumStyles.topBarClass)} aria-hidden="true" />
      <span
        className={cn('pointer-events-none absolute right-2.5 top-2.5 h-3 w-3 border-r-2 border-t-2', podiumStyles.cornerClass)}
        aria-hidden="true"
      />
      <span
        className={cn('pointer-events-none absolute bottom-2.5 left-2.5 h-3 w-3 border-b-2 border-l-2', podiumStyles.cornerClass)}
        aria-hidden="true"
      />

      <div className="flex items-center justify-between gap-2">
        <div className={cn('inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wider', podiumStyles.rankTextClass)}>
          <RankIcon className="h-4 w-4" aria-hidden="true" />
          <span>{podiumStyles.badgeLabel}</span>
        </div>
        <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums', metric.toneClass)}>
          {metric.label}
        </span>
      </div>

      <div className="mt-4 flex items-start gap-3.5">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted">
          <Image
            src={iconSrc}
            alt={`${row.title} 图标`}
            width={64}
            height={64}
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="min-w-0 flex-1 truncate text-base font-bold text-foreground">
              <Link
                href={href}
                prefetch={false}
                className="after:absolute after:inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [@media(hover:hover)]:group-hover:text-primary"
              >
                {row.title}
              </Link>
            </h2>
            {row.region ? (
              <span className="shrink-0 rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {row.region}
              </span>
            ) : null}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            {row.tags.map((tag) => (
              <span key={`${row.id}-${tag}`} className="rounded-full bg-muted px-2 py-0.5">
                {tag}
              </span>
            ))}
            {row.ratingText && tab !== 'rating' ? (
              <span className="inline-flex items-center gap-0.5 font-semibold text-foreground tabular-nums">
                <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" aria-hidden="true" />
                {row.ratingText}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <p className="mt-3 line-clamp-1 text-xs leading-5 text-muted-foreground">
        {row.summary || '查看最新版本记录、截图与可用下载渠道'}
      </p>

      <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2.5 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {row.latestDateText ? `更新 ${row.latestDateText}` : row.version ? `v${row.version}` : '已收录'}
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-primary">
          进入详情
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
    </article>
  );
}

function RankingListRow({
  row,
  rank,
  tab,
}: {
  row: RankingRow;
  rank: number;
  tab: RankingTab;
}) {
  const href = getRankingGameHref(row);
  const iconSrc = getPreviewImageUrl(row.imageUrl, 128) || FALLBACK_ICON;
  const metric = getPrimaryMetricBadge(row, tab);
  const rankLabel = String(rank).padStart(2, '0');

  return (
    <li className="group relative [contain-intrinsic-size:auto_76px] [content-visibility:auto]">
      <Link
        href={href}
        prefetch={false}
        className="flex items-center gap-3 px-4 py-3.5 transition-colors sm:gap-4 sm:px-5 [@media(hover:hover)]:hover:bg-muted/40"
      >
        <span className="w-7 shrink-0 text-center font-mono text-sm font-bold tabular-nums text-muted-foreground">
          {rankLabel}
        </span>
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted">
          <Image
            src={iconSrc}
            alt={`${row.title} 图标`}
            width={48}
            height={48}
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="max-w-full truncate text-sm font-semibold text-foreground [@media(hover:hover)]:group-hover:text-primary sm:text-base">
              {row.title}
            </span>
            {row.region ? (
              <span className="rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {row.region}
              </span>
            ) : null}
            {row.tags.map((tag) => (
              <span
                key={`${row.id}-row-${tag}`}
                className="hidden rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground sm:inline-flex"
              >
                {tag}
              </span>
            ))}
          </div>
          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
            {row.summary || '点击查看 APK 版本、截图与社区讨论'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          {row.ratingText && tab !== 'rating' ? (
            <span className="hidden items-center gap-1 text-xs font-semibold text-foreground tabular-nums md:inline-flex">
              <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" aria-hidden="true" />
              {row.ratingText}
            </span>
          ) : null}
          {row.latestDateText && tab !== 'latest' ? (
            <span className="hidden text-xs text-muted-foreground tabular-nums lg:inline">
              {row.latestDateText}
            </span>
          ) : null}
          <span className={cn('rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums', metric.toneClass)}>
            {metric.label}
          </span>
          <ArrowRight className="h-4 w-4 text-muted-foreground transition-colors [@media(hover:hover)]:group-hover:text-primary" aria-hidden="true" />
        </div>
      </Link>
    </li>
  );
}

export default async function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<RankingsSearchParams>;
}) {
  const params = await searchParams;
  const activeTag = String(params?.tag || '').trim();
  const activeLimit = clampRankingLimit(params?.limit, DEFAULT_RANKING_LIMIT);
  const activeTab = normalizeRankingTab(params?.tab);
  const showAllTags = String(params?.showTags || '') === '1';

  const [config, rankingData] = await Promise.all([
    getPublicSiteConfig(300),
    getRankingsData(activeLimit, activeTag),
  ]);
  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';

  const boardMap: Record<RankingTab, RankingRow[]> = {
    hot: rankingData.hot,
    downloads: rankingData.downloads,
    rating: rankingData.rating,
    latest: rankingData.latest,
  };
  const currentRows = boardMap[activeTab] ?? rankingData.hot;
  const currentTabMeta = getRankingTabMeta(activeTab);
  const podiumRows = currentRows.slice(0, 3);
  const restRows = currentRows.slice(3);
  const otherTabs = RANKING_TABS.filter((item) => item.id !== activeTab);

  const tagOptions = rankingData.tags;
  const visibleTags = showAllTags ? tagOptions : tagOptions.slice(0, 10);
  const updatedDateText = formatRankingDate(rankingData.updatedAt) || '每日更新';

  const rankingsJsonLd = buildRankingsJsonLd({
    siteName,
    tabLabel: currentTabMeta.label,
    rows: currentRows,
  });

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[BREADCRUMB_ROOT, { name: '排行榜', href: '/rankings' }]} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeRankingJsonLd(rankingsJsonLd) }}
      />

      <section className="relative overflow-hidden rounded-2xl border border-border/60 bg-card p-5 shadow-sm sm:p-6">
        <div
          className={cn('absolute inset-x-0 top-0 h-0.5', currentTabMeta.accentBarClass)}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,hsl(var(--border)/0.3)_1px,transparent_1px),linear-gradient(to_bottom,hsl(var(--border)/0.3)_1px,transparent_1px)] bg-[size:28px_28px] opacity-40"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute left-3 top-3 h-3 w-3 border-l-2 border-t-2 border-primary/50"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute right-3 top-3 h-3 w-3 border-r-2 border-t-2 border-primary/50"
          aria-hidden="true"
        />

        <div className="relative space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border/70 bg-background/90 text-primary shadow-sm">
                  <Trophy className="h-5 w-5" aria-hidden="true" />
                </span>
                <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  {siteName} 游戏排行榜
                  {activeTag ? ` · ${activeTag}` : ''}
                </h1>
              </div>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                实时聚合高人气国际服、二次元与精品安卓手游榜单，当前查看「{currentTabMeta.label}」
                {activeTag ? `（题材：${activeTag}）` : ''}。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/90 px-3 py-1.5 font-medium text-muted-foreground tabular-nums">
                <Clock3 className="h-3.5 w-3.5 text-tone-cyan" aria-hidden="true" />
                同步 {updatedDateText}
              </span>
              <div className="inline-flex items-center rounded-full border border-border/70 bg-background/90 p-0.5">
                {RANKING_LIMIT_OPTIONS.map((size) => {
                  const active = activeLimit === size;
                  return (
                    <Link
                      key={size}
                      href={buildRankingsHref({
                        tag: activeTag,
                        limit: size,
                        tab: activeTab,
                        showTags: showAllTags,
                      })}
                      prefetch={false}
                      className={cn(
                        'rounded-full px-2.5 py-1 font-semibold tabular-nums transition-colors',
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Top {size}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>

          <nav aria-label="排行榜维度切换" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {RANKING_TABS.map((item) => {
              const Icon = TAB_ICONS[item.id];
              const isActive = item.id === activeTab;
              const boardCount = boardMap[item.id].length;
              return (
                <Link
                  key={item.id}
                  href={buildRankingsHref({
                    tag: activeTag,
                    limit: activeLimit,
                    tab: item.id,
                    showTags: showAllTags,
                  })}
                  prefetch={false}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'relative flex items-center justify-between gap-2 overflow-hidden rounded-xl border px-3.5 py-2.5 transition-colors',
                    isActive
                      ? item.activeTabClass
                      : 'border-border/70 bg-background/85 text-foreground hover:border-primary/40',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <Icon
                      className={cn('h-4 w-4 shrink-0', isActive ? item.accentTextClass : 'text-muted-foreground')}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-bold tabular-nums opacity-75">
                    {boardCount}
                  </span>
                  {isActive ? (
                    <span className={cn('absolute inset-x-0 bottom-0 h-0.5', item.accentBarClass)} aria-hidden="true" />
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              题材筛选
            </span>
            <Link
              href={buildRankingsHref({ limit: activeLimit, tab: activeTab, showTags: showAllTags })}
              prefetch={false}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                !activeTag
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border/70 bg-background/85 text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              全部题材
            </Link>
            {visibleTags.map((tag) => {
              const active = activeTag === tag;
              return (
                <Link
                  key={tag}
                  href={buildRankingsHref({
                    tag,
                    limit: activeLimit,
                    tab: activeTab,
                    showTags: showAllTags,
                  })}
                  prefetch={false}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                    active
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border/70 bg-background/85 text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                >
                  {tag}
                </Link>
              );
            })}
            {activeTag ? (
              <Link
                href={buildRankingsHref({ limit: activeLimit, tab: activeTab, showTags: showAllTags })}
                prefetch={false}
                className="rounded-full border border-tone-red/40 bg-tone-red/10 px-3 py-1 text-xs font-semibold text-tone-red"
              >
                清空筛选
              </Link>
            ) : null}
            {tagOptions.length > 10 ? (
              <Link
                href={buildRankingsHref({
                  tag: activeTag,
                  limit: activeLimit,
                  tab: activeTab,
                  showTags: !showAllTags,
                })}
                prefetch={false}
                className="rounded-full border border-border/70 bg-background/85 px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-foreground"
              >
                {showAllTags ? '收起标签' : `展开 (${tagOptions.length})`}
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {currentRows.length > 0 ? (
        <section aria-label={currentTabMeta.label} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {podiumRows.map((row, index) => (
              <PodiumCard
                key={`${activeTab}-podium-${row.id}`}
                row={row}
                rank={(index + 1) as 1 | 2 | 3}
                tab={activeTab}
              />
            ))}
          </div>

          {restRows.length > 0 ? (
            <ol className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
              {restRows.map((row, index) => (
                <RankingListRow
                  key={`${activeTab}-row-${row.id}`}
                  row={row}
                  rank={index + 4}
                  tab={activeTab}
                />
              ))}
            </ol>
          ) : null}
        </section>
      ) : (
        <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center shadow-sm">
          <p className="text-base font-semibold text-foreground">当前筛选条件下暂无榜单数据</p>
          <p className="mt-1.5 text-sm text-muted-foreground">
            可以切换其它榜单维度，或回到默认全部题材榜单查看推荐游戏。
          </p>
          <Link
            href="/rankings"
            prefetch={false}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground"
          >
            回到默认排行榜
          </Link>
        </section>
      )}

      <section aria-label="其它榜单速览" className="grid gap-4 lg:grid-cols-3">
        {otherTabs.map((tabItem) => {
          const TabIcon = TAB_ICONS[tabItem.id];
          const previewRows = boardMap[tabItem.id].slice(0, 3);
          return (
            <div
              key={`preview-${tabItem.id}`}
              className="relative overflow-hidden rounded-2xl border border-border/60 bg-card p-4 shadow-sm"
            >
              <div className={cn('absolute inset-x-0 top-0 h-0.5', tabItem.accentBarClass)} aria-hidden="true" />
              <div className="flex items-center justify-between gap-2 pb-3">
                <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <TabIcon className={cn('h-4 w-4', tabItem.accentTextClass)} aria-hidden="true" />
                  {tabItem.label}
                </h2>
                <Link
                  href={buildRankingsHref({ tag: activeTag, limit: activeLimit, tab: tabItem.id })}
                  prefetch={false}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  查看全部
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
              {previewRows.length > 0 ? (
                <ol className="divide-y divide-border/50 border-t border-border/50">
                  {previewRows.map((row, idx) => {
                    const metric = getPrimaryMetricBadge(row, tabItem.id);
                    const iconSrc = getPreviewImageUrl(row.imageUrl, 96) || FALLBACK_ICON;
                    return (
                      <li key={`${tabItem.id}-preview-${row.id}`}>
                        <Link
                          href={getRankingGameHref(row)}
                          prefetch={false}
                          className="group flex items-center gap-2.5 py-2.5 transition-colors [@media(hover:hover)]:hover:text-primary"
                        >
                          <span className="w-5 shrink-0 font-mono text-xs font-bold tabular-nums text-muted-foreground">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <Image
                            src={iconSrc}
                            alt={`${row.title} 图标`}
                            width={32}
                            height={32}
                            decoding="async"
                            className="h-8 w-8 shrink-0 rounded-lg border border-border/60 object-cover"
                          />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground [@media(hover:hover)]:group-hover:text-primary">
                            {row.title}
                          </span>
                          <span className="shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">
                            {metric.label}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="border-t border-border/50 pt-3 text-xs text-muted-foreground">暂无数据</p>
              )}
            </div>
          );
        })}
      </section>

      <section className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">按分类浏览完整游戏</h2>
          <div className="flex items-center gap-3 text-xs font-semibold text-primary">
            <Link href="/app" prefetch={false} className="hover:underline">
              进入游戏库
            </Link>
            <Link href="/updates" prefetch={false} className="hover:underline">
              近 7 天更新榜
            </Link>
          </div>
        </div>
        <div className="mt-3.5 flex flex-wrap gap-2">
          {CATEGORY_PAGES.slice(0, 12).map((item) => (
            <Link
              key={item.slug}
              href={buildCategoryPath(item.slug)}
              prefetch={false}
              className="inline-flex min-h-9 items-center rounded-full border border-border/70 bg-background/80 px-3.5 text-sm text-muted-foreground transition-colors [@media(hover:hover)]:hover:border-primary/40 [@media(hover:hover)]:hover:text-primary"
            >
              {categoryDisplayName(item.name)}
            </Link>
          ))}
        </div>

        <details className="group mt-5 border-t border-border/60 pt-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
            <span className="inline-flex items-center gap-2">
              <Info className="h-4 w-4 text-primary" aria-hidden="true" />
              榜单口径与排名说明
            </span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {RANKING_TABS.map((item) => (
              <div key={`rule-${item.id}`} className="rounded-xl border border-border/60 bg-muted/30 p-3.5">
                <p className="text-xs font-bold text-foreground">{item.label}</p>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{item.ruleSummary}</p>
              </div>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
