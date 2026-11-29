import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, cache } from 'react';
import { ChevronRight, Compass, MessageSquareText, ShieldCheck } from 'lucide-react';

import CommunityPageView, { type CommunityPageInitialData } from './CommunityPageView';
import {
  getCommunityFeed,
  getCommunityFeedOrThrow,
  getCommunityTopics,
  type CommunityFeedResult,
  type CommunityTopicItem,
} from '@/lib/community-api';
import {
  buildCommunityJsonLdGraph,
  buildCommunityPageMetadata,
  serializeJsonLd,
} from '@/lib/community-page';
import { rankHotPosts, rankHotTopics } from '@/lib/community-ranking';
import { absoluteUrl } from '@/lib/seo';
import { getPublicSiteConfig } from '@/lib/site-config';

const COMMUNITY_JSONLD_LIMIT = 12;
// 首屏要在 SSR HTML 里带出足够多的帖子内链：20 条帖子每条至少输出一个详情链接，
// 满足搜索引擎对列表页可发现性的最低要求；JSON-LD 仍只取前 12 条。
// 后端会过滤掉一部分帖子，所以请求 24 条保证每页 SSR 出的真实帖子数仍 ≥20。
const COMMUNITY_SSR_FEED_PAGE_SIZE = 24;
const COMMUNITY_PAGINATION_WINDOW_RADIUS = 3;

// 这个 Suspense 边界不能删（useSearchParams CSR fallback 防护），
// 骨架按 CommunityPageView 的三栏栅格 1:1 复刻以避免 hydration 位移。
function CommunityPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在加载社区动态"
      className="mx-auto w-full max-w-[1440px] px-3 py-4 sm:px-4 sm:py-5 lg:py-6"
    >
      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_312px] 2xl:grid-cols-[256px_minmax(0,1fr)_328px]">
        <div className="hidden lg:block">
          <div className="h-96 animate-pulse rounded-2xl bg-muted/60" />
        </div>
        <div className="min-w-0 space-y-3">
          <div className="h-36 animate-pulse rounded-2xl bg-muted/60" />
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-40 animate-pulse rounded-2xl bg-muted/60" />
          ))}
        </div>
        <div className="hidden xl:block">
          <div className="h-96 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      </div>
    </div>
  );
}

const EMPTY_FEED: CommunityFeedResult = {
  list: [],
  total: 0,
  page: 1,
  pageSize: COMMUNITY_SSR_FEED_PAGE_SIZE,
  hasMore: false,
};

function mergeSsrTopics(lists: CommunityTopicItem[][]): CommunityTopicItem[] {
  const map = new Map<string, CommunityTopicItem>();
  for (const list of lists) {
    for (const item of list || []) {
      const id = String(item?._id || '').trim();
      if (!id) continue;
      const prev = map.get(id);
      if (!prev || Number(item.heat_score || 0) >= Number(prev.heat_score || 0)) {
        map.set(id, item);
      }
    }
  }
  return Array.from(map.values());
}

const getCommunityPageData = cache(async (feedKeyword: string, feedPage: number): Promise<{
  config: Awaited<ReturnType<typeof getPublicSiteConfig>>;
  initialData: CommunityPageInitialData;
}> => {
  const keyword = String(feedKeyword || '').trim();
  const [
    config,
    latestFeed,
    hotFeed,
    latestReplyFeed,
    hotTopicsRes,
    activityTopicsRes,
    officialTopicsRes,
  ] = await Promise.all([
    getPublicSiteConfig(300),
    getCommunityFeedOrThrow('latest', {
      page: feedPage,
      pageSize: COMMUNITY_SSR_FEED_PAGE_SIZE,
      q: keyword || undefined,
    }),
    getCommunityFeedOrThrow('hot', {
      page: 1,
      pageSize: COMMUNITY_SSR_FEED_PAGE_SIZE,
      q: keyword || undefined,
    }),
    getCommunityFeed('latest_reply', {
      page: 1,
      pageSize: COMMUNITY_SSR_FEED_PAGE_SIZE,
      q: keyword || undefined,
    }),
    getCommunityTopics({ page: 1, pageSize: 16, sort: 'hot' }),
    getCommunityTopics({ page: 1, pageSize: 20, sort: 'activity' }),
    getCommunityTopics({ page: 1, pageSize: 10, isOfficial: true, sort: 'hot' }),
  ]);

  if (!latestFeed) {
    notFound();
  }

  const officialTopics = mergeSsrTopics([
    officialTopicsRes.list || [],
    (hotTopicsRes.list || []).filter((t) => Boolean(t.is_official)),
    (activityTopicsRes.list || []).filter((t) => Boolean(t.is_official)),
  ]);
  const rankedHotTopics = rankHotTopics(
    mergeSsrTopics([activityTopicsRes.list || [], hotTopicsRes.list || []]),
    {
      excludeOfficial: true,
      limit: COMMUNITY_JSONLD_LIMIT,
    },
  );
  const safeHotFeed = hotFeed ?? EMPTY_FEED;
  const rerankedHotList = keyword
    ? safeHotFeed.list
    : rankHotPosts([...(safeHotFeed.list || []), ...(latestReplyFeed.list || [])], {
        limit: COMMUNITY_SSR_FEED_PAGE_SIZE,
      });

  return {
    config,
    initialData: {
      latestFeed,
      hotFeed: {
        ...safeHotFeed,
        list: rerankedHotList,
      },
      latestReplyFeed,
      topics: rankedHotTopics,
      officialTopics,
    },
  };
});

type CommunityPageSearchParams = {
  q?: string;
  topicName?: string;
  page?: string;
};

function resolveFeedKeyword(params: CommunityPageSearchParams | undefined): string {
  return String(params?.q || params?.topicName || '').trim();
}

function parseFeedPageParam(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return parsed;
}

function buildCommunityPageHref(page: number, keyword: string): string {
  const params = new URLSearchParams();
  if (keyword) params.set('q', keyword);
  if (page > 1) params.set('page', String(page));
  const queryString = params.toString();
  return queryString ? `/community?${queryString}` : '/community';
}

function getCommunityPaginationWindow(currentPage: number, totalPages: number): number[] {
  if (totalPages <= 1) return [];
  const windowSize = COMMUNITY_PAGINATION_WINDOW_RADIUS * 2 + 1;
  let start = Math.max(1, currentPage - COMMUNITY_PAGINATION_WINDOW_RADIUS);
  const end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);
  const pages: number[] = [];
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

// 分页锚点必须在 SSR HTML 里：用普通 <a>（不是 Link）触发完整服务端请求，
// 保证首屏帖子、canonical 和 404 状态码都由服务端权威给出。
function CommunityPagination({
  currentPage,
  totalPages,
  keyword,
}: {
  currentPage: number;
  totalPages: number;
  keyword: string;
}) {
  const pages = getCommunityPaginationWindow(currentPage, totalPages);
  if (pages.length <= 1) return null;

  const itemClass =
    'inline-flex h-9 min-w-9 items-center justify-center rounded-xl border border-border/70 bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary';
  const activeClass = 'border-primary bg-primary text-white hover:text-white';
  const disabledClass =
    'cursor-not-allowed opacity-40 hover:border-border/70 hover:text-muted-foreground';

  return (
    <nav aria-label="社区帖子分页" className="mt-6 flex flex-wrap items-center justify-center gap-2">
      {currentPage > 1 ? (
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href={buildCommunityPageHref(currentPage - 1, keyword)} rel="prev" className={itemClass}>
          上一页
        </a>
      ) : (
        <span aria-disabled="true" className={`${itemClass} ${disabledClass}`}>
          上一页
        </span>
      )}
      {pages.map((pageNumber) => (
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a
          key={pageNumber}
          href={buildCommunityPageHref(pageNumber, keyword)}
          aria-current={pageNumber === currentPage ? 'page' : undefined}
          className={`${itemClass} ${pageNumber === currentPage ? activeClass : ''}`}
        >
          {pageNumber}
        </a>
      ))}
      {currentPage < totalPages ? (
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href={buildCommunityPageHref(currentPage + 1, keyword)} rel="next" className={itemClass}>
          下一页
        </a>
      ) : (
        <span aria-disabled="true" className={`${itemClass} ${disabledClass}`}>
          下一页
        </span>
      )}
    </nav>
  );
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<CommunityPageSearchParams>;
}): Promise<Metadata> {
  const config = await getPublicSiteConfig(300);
  const params = await searchParams;
  const siteName = String(config?.basic?.site_name || 'APKScc').trim();
  const feedKeyword = resolveFeedKeyword(params);
  const page = parseFeedPageParam(params?.page);

  return buildCommunityPageMetadata({
    siteName,
    shareImage: config?.basic?.share_image,
    siteKeywords: config?.seo?.keywords,
    feedKeyword,
    page,
  });
}

export default async function CommunityPage({
  searchParams,
}: {
  searchParams: Promise<CommunityPageSearchParams>;
}) {
  const params = await searchParams;
  const feedKeyword = resolveFeedKeyword(params);
  const feedPage = parseFeedPageParam(params?.page);
  const { config, initialData } = await getCommunityPageData(feedKeyword, feedPage);

  const siteName = String(config?.basic?.site_name || 'APKScc').trim();
  const postList = Array.isArray(initialData.latestFeed?.list) ? initialData.latestFeed.list : [];
  const topicList = Array.isArray(initialData.topics) ? initialData.topics : [];
  const officialTopics = Array.isArray(initialData.officialTopics)
    ? initialData.officialTopics
    : [];
  const feedTotal = Math.max(0, Number(initialData.latestFeed?.total || 0));
  const feedPageSize = Math.max(
    1,
    Number(initialData.latestFeed?.pageSize || COMMUNITY_SSR_FEED_PAGE_SIZE),
  );
  const totalPages = Math.max(1, Math.ceil(feedTotal / feedPageSize));
  if (feedPage > totalPages) {
    notFound();
  }
  const canonicalPath = feedPage > 1 && !feedKeyword ? `/community?page=${feedPage}` : '/community';

  const { breadcrumbJsonLd, collectionJsonLd, topicItemListJsonLd } = buildCommunityJsonLdGraph({
    siteName,
    canonicalPath,
    posts: postList,
    topics: [...officialTopics, ...topicList],
    page: feedPage,
    feedKeyword,
  });

  const headingText = feedKeyword
    ? `「${feedKeyword}」社区讨论`
    : feedPage > 1
      ? `${siteName} 玩家社区 · 第 ${feedPage} 页`
      : `${siteName} 玩家社区`;

  return (
    <>
      {feedPage > 1 ? (
        <link rel="prev" href={absoluteUrl(buildCommunityPageHref(feedPage - 1, feedKeyword))} />
      ) : null}
      {feedPage < totalPages ? (
        <link rel="next" href={absoluteUrl(buildCommunityPageHref(feedPage + 1, feedKeyword))} />
      ) : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }}
      />
      {topicItemListJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(topicItemListJsonLd) }}
        />
      ) : null}

      <header className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="rounded-2xl border border-border/60 bg-card px-4 py-3.5 shadow-sm sm:px-5 sm:py-4">
          <nav
            aria-label="面包屑导航"
            className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link href="/" className="transition-colors hover:text-primary">
              {siteName} 首页
            </Link>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium text-foreground">玩家社区</span>
            {feedPage > 1 && !feedKeyword ? (
              <>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                <span>第 {feedPage} 页</span>
              </>
            ) : null}
          </nav>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                <MessageSquareText className="h-5 w-5 shrink-0 text-primary" />
                <span className="truncate">{headingText}</span>
              </h1>
              <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">
                聚合安卓游戏攻略心得、实机兼容反馈、版本讨论与玩家官方互动频道。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-border/60 bg-muted/40 px-2.5 py-1 text-muted-foreground">
                <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                {feedTotal} 篇讨论
              </span>
              {officialTopics.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-[hsl(var(--tone-blue)/0.25)] bg-[hsl(var(--tone-blue)/0.08)] px-2.5 py-1 text-[hsl(var(--tone-blue))]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {officialTopics.length} 个官方频道
                </span>
              ) : null}
              <Link
                href="/community/topics"
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border/60 bg-background px-3 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                <Compass className="h-3.5 w-3.5 text-primary" />
                全部话题
              </Link>
            </div>
          </div>
        </div>
      </header>

      <Suspense fallback={<CommunityPageSkeleton />}>
        <CommunityPageView
          communityConfig={config?.community}
          initialData={initialData}
        />
      </Suspense>

      <div className="mx-auto w-full max-w-[1440px] px-3 pb-8 sm:px-4">
        <CommunityPagination currentPage={feedPage} totalPages={totalPages} keyword={feedKeyword} />
      </div>
    </>
  );
}
