'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  Flame,
  Gamepad2,
  Hash,
  Layers,
  MessageSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';

import Breadcrumbs from '@/components/layout/Breadcrumbs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BREADCRUMB_ROOT } from '@/lib/breadcrumbs';
import type { CommunityTopicItem } from '@/lib/community-api';
import { formatRelativeActivityTime } from '@/lib/community-ranking';
import {
  TOPICS_LIST_PAGE_SIZE,
  buildTopicsQueryHref,
  formatTopicStatCount,
  getTopicHref,
  getTopicTypeLabel,
  resolveTopicCover,
  resolveTopicDisplayName,
  resolveTopicSquareIcon,
  resolveTopicSummary,
  type CommunityTopicsPageViewProps,
  type TopicPageResult,
  type TopicSection,
  type TopicTab,
  type TopicTypeFilter,
} from '@/lib/community-topics-page';
import { cn } from '@/lib/utils';

const TAB_ITEMS: Array<{ id: TopicTab; label: string }> = [
  { id: 'all', label: '全部概览' },
  { id: 'hot', label: '热门话题' },
  { id: 'official', label: '官方版块' },
  { id: 'new', label: '最新创建' },
];

const TYPE_FILTER_ITEMS: Array<{ id: TopicTypeFilter; label: string }> = [
  { id: '', label: '全部' },
  { id: 'game', label: '游戏专题' },
  { id: 'general', label: '综合讨论' },
];

function TopicSquareAvatar({
  topic,
  size = 'md',
}: {
  topic: CommunityTopicItem;
  size?: 'sm' | 'md';
}) {
  const src = resolveTopicSquareIcon(topic);
  const displayName = resolveTopicDisplayName(topic);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const sizeClass =
    size === 'sm' ? 'h-12 w-12 rounded-xl' : 'h-14 w-14 rounded-2xl';
  const iconSizeClass = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';

  if (src && !failed) {
    return (
      <div
        className={cn(
          'relative shrink-0 overflow-hidden border border-border/60 bg-background',
          sizeClass,
        )}
      >
        <Image
          src={src}
          alt={`${displayName} 话题图标`}
          fill
          sizes={size === 'sm' ? '48px' : '56px'}
          className="object-cover"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  const isOfficial = Boolean(topic.is_official);
  const isGame = topic.type === 'game';

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-border/60 bg-muted/50 text-muted-foreground',
        sizeClass,
        isOfficial && 'bg-tone-blue/10 text-tone-blue border-tone-blue/20',
        !isOfficial && isGame && 'bg-tone-amber/10 text-tone-amber border-tone-amber/20',
      )}
      aria-hidden="true"
    >
      {isOfficial ? (
        <ShieldCheck className={iconSizeClass} />
      ) : isGame ? (
        <Gamepad2 className={iconSizeClass} />
      ) : (
        <Hash className={iconSizeClass} />
      )}
    </span>
  );
}

function TopicCoverBanner({
  topic,
  rank,
}: {
  topic: CommunityTopicItem;
  rank: number;
}) {
  const cover = resolveTopicCover(topic);
  const displayName = resolveTopicDisplayName(topic);
  const typeLabel = getTopicTypeLabel(topic);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cover]);

  return (
    <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-border/50 bg-muted/35">
      {cover && !failed ? (
        <Image
          src={cover}
          alt={`${displayName} 专题封面`}
          fill
          sizes="(max-width: 768px) 100vw, 33vw"
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="relative flex h-full w-full items-center justify-center bg-muted/30">
          <div
            className="pointer-events-none absolute inset-0 opacity-50"
            style={{
              backgroundImage:
                'linear-gradient(to right, hsl(var(--border) / 0.5) 1px, transparent 1px), linear-gradient(to bottom, hsl(var(--border) / 0.5) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 inline-flex max-w-[82%] items-center gap-2 rounded-xl border border-border/70 bg-card/95 px-3.5 py-2 shadow-sm">
            <Hash className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-xs font-semibold text-foreground sm:text-sm">
              {displayName}
            </span>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/90 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-foreground shadow-sm backdrop-blur-sm">
          <Flame className="h-3 w-3 text-tone-red" aria-hidden="true" />
          TOP {rank}
        </span>
        <span className="inline-flex items-center rounded-full border border-border/60 bg-background/90 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur-sm">
          {typeLabel}
        </span>
      </div>
    </div>
  );
}

function TopicSpotlightCard({
  topic,
  rank,
}: {
  topic: CommunityTopicItem;
  rank: number;
}) {
  const displayName = resolveTopicDisplayName(topic);
  const summary = resolveTopicSummary(topic, 96);
  const activityTime = formatRelativeActivityTime(
    topic.last_activity_at || topic.last_post_at,
  );
  const postCount = formatTopicStatCount(topic.post_count);
  const heatScore = formatTopicStatCount(topic.heat_score);

  return (
    <Link
      href={getTopicHref(topic)}
      prefetch={false}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm transition-colors hover:border-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <TopicCoverBanner topic={topic} rank={rank} />

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <TopicSquareAvatar topic={topic} size="sm" />
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-1 text-base font-semibold leading-snug text-foreground transition-colors group-hover:text-primary">
              {displayName}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {activityTime ? `活跃于 ${activityTime}` : '社区热门专题'}
            </p>
          </div>
        </div>

        <p className="mt-2.5 line-clamp-2 min-h-[3rem] text-[13.5px] leading-6 text-muted-foreground">
          {summary}
        </p>

        <div className="mt-4 flex items-center justify-between border-t border-border/50 pt-3 text-xs text-muted-foreground tabular-nums">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3.5 w-3.5 text-tone-blue" aria-hidden="true" />
              {postCount} 帖
            </span>
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-tone-amber" aria-hidden="true" />
              热度 {heatScore}
            </span>
          </div>
          <span className="inline-flex items-center gap-0.5 font-medium text-foreground/80 transition-colors group-hover:text-primary">
            进入
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  );
}

function TopicHorizontalCard({
  topic,
  variant = 'standard',
}: {
  topic: CommunityTopicItem;
  variant?: 'standard' | 'official' | 'compact';
}) {
  const displayName = resolveTopicDisplayName(topic);
  const summary = resolveTopicSummary(topic, variant === 'compact' ? 72 : 90);
  const typeLabel = getTopicTypeLabel(topic);
  const postCount = formatTopicStatCount(topic.post_count);
  const followersCount = formatTopicStatCount(topic.followers_count);
  const heatScore = formatTopicStatCount(topic.heat_score);
  const activityTime = formatRelativeActivityTime(
    topic.last_activity_at || topic.last_post_at,
  );
  const isCompact = variant === 'compact';

  return (
    <Link
      href={getTopicHref(topic)}
      prefetch={false}
      className="group flex items-start gap-3.5 rounded-2xl border border-border/60 bg-card p-4 shadow-sm transition-colors hover:border-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <TopicSquareAvatar topic={topic} size={isCompact ? 'sm' : 'md'} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <h3
            className={cn(
              'line-clamp-1 font-semibold text-foreground transition-colors group-hover:text-primary',
              isCompact ? 'text-sm sm:text-[15px]' : 'text-[15px]',
            )}
          >
            {displayName}
          </h3>
          {variant === 'official' ? (
            <Badge
              variant="secondary"
              className="shrink-0 border border-tone-blue/25 bg-tone-blue/10 px-2 py-0 text-[11px] font-medium text-tone-blue"
            >
              官方
            </Badge>
          ) : isCompact ? (
            <Badge
              variant="secondary"
              className="shrink-0 px-2 py-0 text-[11px] font-medium text-muted-foreground"
            >
              {typeLabel}
            </Badge>
          ) : null}
        </div>

        <p
          className={cn(
            'mt-1.5 text-[13px] leading-5 text-muted-foreground',
            isCompact ? 'line-clamp-2 min-h-[2.5rem]' : 'line-clamp-2 min-h-[2.5rem]',
          )}
        >
          {summary}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            {postCount} 帖
          </span>
          {variant === 'official' ? (
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {followersCount} 关注
            </span>
          ) : isCompact ? (
            activityTime ? (
              <span>· {activityTime}</span>
            ) : null
          ) : (
            <>
              <span className="inline-flex items-center gap-1">
                <Flame className="h-3.5 w-3.5 text-tone-amber" aria-hidden="true" />
                热度 {heatScore}
              </span>
              {activityTime ? <span>· {activityTime}</span> : null}
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

function TopicsPager({
  page,
  total,
  pageSize,
  previousHref,
  nextHref,
  moreHref,
  moreLabel,
}: {
  page: number;
  total: number;
  pageSize: number;
  previousHref: string;
  nextHref: string;
  moreHref?: string;
  moreLabel?: string;
}) {
  const safePage = Math.max(1, Number(page || 1));
  const safePageSize = Math.max(1, Number(pageSize || TOPICS_LIST_PAGE_SIZE));
  const safeTotal = Math.max(0, Number(total || 0));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const hasPrevious = safePage > 1;
  const hasNext = safePage < totalPages;

  if (totalPages <= 1 && !moreHref) {
    return null;
  }

  return (
    <div className="mt-5 flex flex-col gap-3 border-t border-border/50 pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3 tabular-nums">
        <span>
          第 {safePage} / {totalPages} 页 · 共 {formatTopicStatCount(safeTotal)} 个话题
        </span>
        {moreHref && moreLabel ? (
          <Link
            href={moreHref}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {moreLabel}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {totalPages > 1 ? (
        <div className="flex items-center gap-2">
          {hasPrevious ? (
            <Button asChild variant="outline" size="sm" className="h-9 rounded-xl px-3 sm:h-9">
              <Link href={previousHref} rel="prev">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                上一页
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className="h-9 rounded-xl px-3 opacity-50 sm:h-9"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              上一页
            </Button>
          )}

          {hasNext ? (
            <Button asChild variant="outline" size="sm" className="h-9 rounded-xl px-3 sm:h-9">
              <Link href={nextHref} rel="next">
                下一页
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className="h-9 rounded-xl px-3 opacity-50 sm:h-9"
            >
              下一页
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function EmptyTopicsState({
  title,
  description,
  resetHref,
  resetLabel,
}: {
  title: string;
  description: string;
  resetHref?: string;
  resetLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/60 px-6 py-12 text-center">
      <span
        className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-border/60 bg-muted/50 text-muted-foreground"
        aria-hidden="true"
      >
        <Hash className="h-6 w-6" />
      </span>
      <p className="text-base font-semibold text-foreground">{title}</p>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{description}</p>
      {resetHref && resetLabel ? (
        <Button asChild variant="outline" size="sm" className="mt-4 h-9 rounded-xl">
          <Link href={resetHref}>{resetLabel}</Link>
        </Button>
      ) : null}
    </div>
  );
}

function SectionHeader({
  icon,
  title,
  description,
  total,
  viewAllHref,
  viewAllLabel,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  total: number;
  viewAllHref?: string;
  viewAllLabel?: string;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
            {icon}
            {title}
          </h2>
          <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-xs tabular-nums">
            {formatTopicStatCount(total)}
          </Badge>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">
          {description}
        </p>
      </div>
      {viewAllHref && viewAllLabel ? (
        <Link
          href={viewAllHref}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline sm:text-sm"
        >
          {viewAllLabel}
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

export default function CommunityTopicsPageView({
  q,
  sort,
  tab,
  typeFilter,
  page,
  searchResult,
  activeTabResult,
  sections,
  hotQuickLinks,
}: CommunityTopicsPageViewProps) {
  const router = useRouter();
  const [keyword, setKeyword] = useState(q);

  useEffect(() => {
    setKeyword(q);
  }, [q]);

  const officialSection = sections.find((item) => item.id === 'official');
  const hotSection = sections.find((item) => item.id === 'hot');
  const newSection = sections.find((item) => item.id === 'new');

  const hotTotal = Number(hotSection?.result.total || 0);
  const officialTotal = Number(officialSection?.result.total || 0);
  const newTotal = Number(newSection?.result.total || 0);

  const hasSearch = Boolean(q);
  const isOverview = !hasSearch && tab === 'all';
  const showTypeFilters = hasSearch || tab === 'hot' || tab === 'new';

  const baseOverviewQuery: Record<string, string | number | undefined> = {
    hotPage: hotSection?.result.page || 1,
    officialPage: officialSection?.result.page || 1,
    newPage: newSection?.result.page || 1,
  };

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextKeyword = keyword.trim();
    if (!nextKeyword) {
      router.push(
        buildTopicsQueryHref({
          tab: tab === 'all' ? undefined : tab,
          type: typeFilter || undefined,
        }),
      );
      return;
    }
    router.push(
      buildTopicsQueryHref({
        q: nextKeyword,
        sort,
        type: typeFilter || undefined,
        page: 1,
      }),
    );
  }

  function handleClearKeyword() {
    setKeyword('');
    if (hasSearch) {
      router.push(
        buildTopicsQueryHref({
          tab: tab === 'all' ? undefined : tab,
          type: typeFilter || undefined,
        }),
      );
    }
  }

  function getTabCount(tabId: TopicTab): number | null {
    if (tabId === 'hot') return hotTotal;
    if (tabId === 'official') return officialTotal;
    if (tabId === 'new') return newTotal;
    return null;
  }

  function renderDedicatedList(
    result: TopicPageResult,
    variant: 'standard' | 'official',
    queryBase: Record<string, string | number | undefined>,
    emptyTitle: string,
    emptyDescription: string,
    resetHref?: string,
    resetLabel?: string,
  ) {
    const safePage = Math.max(1, Number(result.page || page || 1));
    if (!result.list.length) {
      return (
        <EmptyTopicsState
          title={emptyTitle}
          description={emptyDescription}
          resetHref={resetHref}
          resetLabel={resetLabel}
        />
      );
    }

    return (
      <>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {result.list.map((topic) => (
            <TopicHorizontalCard
              key={String(topic._id || topic.slug || topic.name)}
              topic={topic}
              variant={variant}
            />
          ))}
        </div>
        <TopicsPager
          page={safePage}
          total={result.total}
          pageSize={result.pageSize}
          previousHref={buildTopicsQueryHref(queryBase, {
            page: Math.max(1, safePage - 1),
          })}
          nextHref={buildTopicsQueryHref(queryBase, { page: safePage + 1 })}
        />
      </>
    );
  }

  const hotList = hotSection?.result.list || [];
  const hotPage = Math.max(1, Number(hotSection?.result.page || 1));
  const showSpotlight = hotPage === 1 && hotList.length >= 3;
  const spotlightTopics = showSpotlight ? hotList.slice(0, 3) : [];
  const remainingHotTopics = showSpotlight ? hotList.slice(3) : hotList;

  const activeDedicatedMeta: Record<
    Exclude<TopicTab, 'all'>,
    { title: string; description: string; icon: React.ReactNode; variant: 'standard' | 'official' }
  > = {
    hot: {
      title: '热门话题',
      description: '按实时讨论热度与近期活跃度排序的玩家专题。',
      icon: <Flame className="h-5 w-5 text-tone-red" aria-hidden="true" />,
      variant: 'standard',
    },
    official: {
      title: '官方版块',
      description: '由社区运营与游戏官方团队维护的常驻讨论版块。',
      icon: <ShieldCheck className="h-5 w-5 text-tone-blue" aria-hidden="true" />,
      variant: 'official',
    },
    new: {
      title: '最新创建',
      description: '最近新增的游戏专区与玩家自建讨论话题。',
      icon: <Sparkles className="h-5 w-5 text-tone-green" aria-hidden="true" />,
      variant: 'standard',
    },
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-4 sm:px-6 sm:py-6 lg:py-8">
      {/* Top Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Breadcrumbs
          items={[
            BREADCRUMB_ROOT,
            { name: '社区', href: '/community' },
            { name: '话题', href: '/community/topics' },
          ]}
        />
        <Link
          href="/community"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          返回社区
        </Link>
      </div>

      {/* Hero Header Card */}
      <section className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm sm:p-7">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-center lg:gap-8">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/45 px-3 py-1 text-xs font-medium text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-tone-blue" aria-hidden="true" />
              社区专题目录
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground sm:text-[30px]">
              社区话题
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-[15px]">
              按热度、官方版块与最新创建浏览玩家专题，快速直达你关注的游戏攻略与讨论区。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-3 py-1 font-medium text-foreground/85">
                <Flame className="h-3.5 w-3.5 text-tone-amber" aria-hidden="true" />
                共 {formatTopicStatCount(hotTotal)} 个活跃专题
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-tone-blue/25 bg-tone-blue/10 px-3 py-1 font-medium text-tone-blue">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                官方维护 {formatTopicStatCount(officialTotal)} 个
              </span>
            </div>
          </div>

          <div className="min-w-0">
            <form onSubmit={handleSearch} className="flex w-full items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索游戏名或话题关键词"
                  aria-label="搜索话题"
                  maxLength={40}
                  className="h-10 rounded-xl border-border/60 bg-background pl-10 pr-9 sm:h-11"
                />
                {(keyword || hasSearch) ? (
                  <button
                    type="button"
                    onClick={handleClearKeyword}
                    aria-label="清空搜索"
                    className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <Button type="submit" className="h-10 shrink-0 rounded-xl px-4 sm:h-11 sm:px-5">
                搜索
              </Button>
            </form>

            {hotQuickLinks.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-muted-foreground">热搜话题：</span>
                {hotQuickLinks.slice(0, 5).map((topic) => (
                  <Link
                    key={String(topic._id || topic.slug || topic.name)}
                    href={getTopicHref(topic)}
                    prefetch={false}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2.5 text-xs font-medium text-foreground/85 transition-colors hover:border-primary/40 hover:bg-muted hover:text-primary"
                  >
                    <Hash className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                    <span className="max-w-[9rem] truncate">
                      {resolveTopicDisplayName(topic)}
                    </span>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Segmented Navigation & Type Filter Bar */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label="话题分类导航"
          className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border/60 bg-muted/40 p-1"
        >
          {TAB_ITEMS.map((item) => {
            const isActive = !hasSearch && tab === item.id;
            const count = getTabCount(item.id);
            const href = buildTopicsQueryHref({
              tab: item.id === 'all' ? undefined : item.id,
              type: item.id === 'hot' || item.id === 'new' ? typeFilter || undefined : undefined,
            });

            return (
              <Link
                key={item.id}
                href={href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition-colors sm:text-sm',
                  isActive
                    ? 'border border-border/60 bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{item.label}</span>
                {count !== null ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[11px] tabular-nums',
                      isActive
                        ? 'bg-muted text-foreground'
                        : 'bg-background/60 text-muted-foreground',
                    )}
                  >
                    {formatTopicStatCount(count)}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {showTypeFilters ? (
            <div className="flex items-center gap-1 rounded-xl border border-border/60 bg-card p-1">
              {TYPE_FILTER_ITEMS.map((item) => {
                const isSelected = typeFilter === item.id;
                const href = hasSearch
                  ? buildTopicsQueryHref({
                      q,
                      sort,
                      type: item.id || undefined,
                      page: 1,
                    })
                  : buildTopicsQueryHref({
                      tab: tab === 'all' ? undefined : tab,
                      type: item.id || undefined,
                      page: 1,
                    });

                return (
                  <Link
                    key={item.id || 'all-types'}
                    href={href}
                    className={cn(
                      'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium transition-colors',
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ) : null}

          {hasSearch ? (
            <div className="flex items-center gap-1 rounded-xl border border-border/60 bg-card p-1">
              <Link
                href={buildTopicsQueryHref({
                  q,
                  sort: 'hot',
                  type: typeFilter || undefined,
                  page: 1,
                })}
                className={cn(
                  'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium transition-colors',
                  sort === 'hot'
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                按热度
              </Link>
              <Link
                href={buildTopicsQueryHref({
                  q,
                  sort: 'new',
                  type: typeFilter || undefined,
                  page: 1,
                })}
                className={cn(
                  'inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium transition-colors',
                  sort === 'new'
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                按最新
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      {/* Main Content */}
      <div className="mt-6 space-y-10">
        {hasSearch && searchResult ? (
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  <Search className="h-5 w-5 text-tone-blue" aria-hidden="true" />
                  “{q}” 的搜索结果
                </h2>
                <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                  共找到 {formatTopicStatCount(searchResult.total)} 个相关话题
                </p>
              </div>
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
                <Link href="/community/topics">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  清除搜索
                </Link>
              </Button>
            </div>

            {renderDedicatedList(
              searchResult,
              'standard',
              { q, sort, type: typeFilter || undefined },
              '没有找到匹配的话题',
              '换个关键词试试，或清除筛选返回全部社区话题。',
              '/community/topics',
              '查看全部话题',
            )}
          </section>
        ) : !isOverview && tab !== 'all' ? (
          <section>
            <SectionHeader
              icon={activeDedicatedMeta[tab].icon}
              title={activeDedicatedMeta[tab].title}
              description={activeDedicatedMeta[tab].description}
              total={activeTabResult?.total || 0}
            />
            {renderDedicatedList(
              activeTabResult || {
                list: [],
                total: 0,
                page,
                pageSize: TOPICS_LIST_PAGE_SIZE,
              },
              activeDedicatedMeta[tab].variant,
              {
                tab,
                type: tab === 'hot' || tab === 'new' ? typeFilter || undefined : undefined,
              },
              '当前分类暂无话题',
              '可以切换其他分类或调整筛选条件查看更多社区话题。',
              '/community/topics',
              '返回全部概览',
            )}
          </section>
        ) : (
          <>
            {/* 1. 官方版块 Strip */}
            {officialSection && officialSection.result.list.length > 0 ? (
              <section>
                <SectionHeader
                  icon={<ShieldCheck className="h-5 w-5 text-tone-blue" aria-hidden="true" />}
                  title={officialSection.title}
                  description={officialSection.description}
                  total={officialSection.result.total}
                  viewAllHref={
                    officialSection.result.total > officialSection.result.list.length
                      ? buildTopicsQueryHref({ tab: 'official' })
                      : undefined
                  }
                  viewAllLabel="查看全部"
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {officialSection.result.list.map((topic) => (
                    <TopicHorizontalCard
                      key={String(topic._id || topic.slug || topic.name)}
                      topic={topic}
                      variant="official"
                    />
                  ))}
                </div>

                {officialSection.result.total > officialSection.result.pageSize ? (
                  <TopicsPager
                    page={officialSection.result.page}
                    total={officialSection.result.total}
                    pageSize={officialSection.result.pageSize}
                    previousHref={buildTopicsQueryHref(baseOverviewQuery, {
                      officialPage: Math.max(1, officialSection.result.page - 1),
                    })}
                    nextHref={buildTopicsQueryHref(baseOverviewQuery, {
                      officialPage: officialSection.result.page + 1,
                    })}
                    moreHref={buildTopicsQueryHref({ tab: 'official' })}
                    moreLabel="进入全部官方版块"
                  />
                ) : null}
              </section>
            ) : null}

            {/* 2. 热门话题 Section */}
            {hotSection ? (
              <section>
                <SectionHeader
                  icon={<Flame className="h-5 w-5 text-tone-red" aria-hidden="true" />}
                  title={hotSection.title}
                  description={hotSection.description}
                  total={hotSection.result.total}
                  viewAllHref={buildTopicsQueryHref({ tab: 'hot' })}
                  viewAllLabel="进入全部热门话题"
                />

                {hotList.length === 0 ? (
                  <EmptyTopicsState
                    title="暂无热门话题"
                    description="社区讨论正在积累中，稍后再来看看吧。"
                  />
                ) : (
                  <div className="space-y-5">
                    {spotlightTopics.length > 0 ? (
                      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                        {spotlightTopics.map((topic, index) => (
                          <TopicSpotlightCard
                            key={String(topic._id || topic.slug || topic.name)}
                            topic={topic}
                            rank={index + 1}
                          />
                        ))}
                      </div>
                    ) : null}

                    {remainingHotTopics.length > 0 ? (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {remainingHotTopics.map((topic) => (
                          <TopicHorizontalCard
                            key={String(topic._id || topic.slug || topic.name)}
                            topic={topic}
                            variant="standard"
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}

                <TopicsPager
                  page={hotSection.result.page}
                  total={hotSection.result.total}
                  pageSize={hotSection.result.pageSize}
                  previousHref={buildTopicsQueryHref(baseOverviewQuery, {
                    hotPage: Math.max(1, hotSection.result.page - 1),
                  })}
                  nextHref={buildTopicsQueryHref(baseOverviewQuery, {
                    hotPage: hotSection.result.page + 1,
                  })}
                  moreHref={buildTopicsQueryHref({ tab: 'hot' })}
                  moreLabel="进入全部热门话题"
                />
              </section>
            ) : null}

            {/* 3. 最新创建 Section */}
            {newSection ? (
              <section>
                <SectionHeader
                  icon={<Sparkles className="h-5 w-5 text-tone-green" aria-hidden="true" />}
                  title={newSection.title}
                  description={newSection.description}
                  total={newSection.result.total}
                  viewAllHref={buildTopicsQueryHref({ tab: 'new' })}
                  viewAllLabel="查看全部最新话题"
                />

                {newSection.result.list.length === 0 ? (
                  <EmptyTopicsState
                    title="暂无最新话题"
                    description="还没有新创建的专题，欢迎去社区发帖发起讨论。"
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {newSection.result.list.map((topic) => (
                      <TopicHorizontalCard
                        key={String(topic._id || topic.slug || topic.name)}
                        topic={topic}
                        variant="compact"
                      />
                    ))}
                  </div>
                )}

                <TopicsPager
                  page={newSection.result.page}
                  total={newSection.result.total}
                  pageSize={newSection.result.pageSize}
                  previousHref={buildTopicsQueryHref(baseOverviewQuery, {
                    newPage: Math.max(1, newSection.result.page - 1),
                  })}
                  nextHref={buildTopicsQueryHref(baseOverviewQuery, {
                    newPage: newSection.result.page + 1,
                  })}
                  moreHref={buildTopicsQueryHref({ tab: 'new' })}
                  moreLabel="查看全部最新话题"
                />
              </section>
            ) : null}
          </>
        )}

        {/* Bottom Internal-Link Directory Strip */}
        <section
          aria-label="站点导航捷径"
          className="rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">探索更多精彩内容</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                前往社区动态参与互动，或在游戏库与排行榜发现热门安卓新作。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
                <Link href="/community">
                  <MessageSquare className="h-3.5 w-3.5 text-tone-blue" aria-hidden="true" />
                  返回社区动态
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
                <Link href="/rankings">
                  <Trophy className="h-3.5 w-3.5 text-tone-amber" aria-hidden="true" />
                  查看游戏排行榜
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
                <Link href="/app">
                  <Compass className="h-3.5 w-3.5 text-tone-green" aria-hidden="true" />
                  浏览游戏库
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
