import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowRight } from 'lucide-react';

import AppLibraryView from './AppLibraryView';
import Breadcrumbs from '@/components/layout/Breadcrumbs';
import { trackedApiFetch } from '@/lib/api';
import {
  buildAppLibraryDescription,
  buildAppLibraryJsonLd,
  buildAppLibraryMetadata,
  buildAppLibraryPageHref,
  parseAppLibraryPageParam,
  resolveLibraryMaxPage,
  serializeJsonLd,
  slimLibraryGame,
} from '@/lib/app-library-page';
import { BREADCRUMB_ROOT } from '@/lib/breadcrumbs';
import { CATEGORY_PAGES, buildCategoryPath, categoryDisplayName } from '@/lib/category-pages';
import {
  GAME_LIBRARY_BROWSE_PAGE_SIZE,
  GAME_LIBRARY_BROWSE_QUERIES,
  GAME_LIBRARY_PAGE_SIZE,
} from '@/lib/game-library';
import { absoluteUrl } from '@/lib/seo';
import { getPublicSiteConfig } from '@/lib/site-config';
import type { ApiGame } from '@/types';

const GAME_JSONLD_PAGE_SIZE = 12;
const LIBRARY_FETCH_TIMEOUT_MS = 6000;
const PAGINATION_WINDOW_RADIUS = 3;

type GameQueryPayload = {
  code?: number;
  data?: {
    list?: ApiGame[];
    total?: number;
    page?: number;
    pageSize?: number;
  };
};

type LibraryQueryResult = {
  list: ApiGame[];
  total: number;
  page: number;
  pageSize: number;
};

type InitialLibraryData = {
  games: ApiGame[];
  hasMorePages: boolean;
  ready: boolean;
  page: number;
  totalPages: number;
};

type HomeFallbackPayload = {
  code?: number;
  data?: {
    albums?: Array<{
      games?: ApiGame[];
    }>;
  };
};

type GamesPageSearchParams = {
  q?: string;
  category?: string;
  page?: string;
};

type LibraryBounds = {
  browseMode: boolean;
  pageSize: number;
  /** 每个查询词的第 1 页结果；请求失败为 null。 */
  firstPages: Array<{ query: string; result: LibraryQueryResult | null }>;
  /** 真实最大有效页（浏览模式已收敛到合理抓取预算上限）。 */
  maxPage: number;
  /** 至少有一个查询词拿到了第 1 页数据。 */
  ready: boolean;
};

const APP_TOPIC_CLUSTERS = [
  {
    title: '近 7 天更新榜',
    description: '查看近期活跃更新版本与安装包体积、来源校验信息。',
    href: '/updates',
  },
  {
    title: '热门游戏排行榜',
    description: '按评分口碑与下载热度浏览本周最受关注的安卓作品。',
    href: '/rankings',
  },
  {
    title: '角色扮演与二次元',
    description: '聚焦 RPG 养成、剧情冒险与高口碑国际服佳作。',
    href: '/category/rpg',
  },
] as const;

async function getHomeFallbackGames(): Promise<ApiGame[]> {
  try {
    const res = await trackedApiFetch('/home', {
      cache: 'force-cache',
      next: { revalidate: 900 },
      timeoutMs: LIBRARY_FETCH_TIMEOUT_MS,
      logKey: 'app-library-fallback',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as HomeFallbackPayload;
    if (Number(json?.code ?? -1) !== 0) return [];

    const albums = Array.isArray(json?.data?.albums) ? json.data.albums : [];
    const deduped = new Map<string, ApiGame>();
    for (const album of albums) {
      const games = Array.isArray(album?.games) ? album.games : [];
      for (const game of games) {
        const key = String(game?.pkg || game?._id || '').trim();
        if (!key || deduped.has(key)) continue;
        deduped.set(key, game);
        if (deduped.size >= GAME_JSONLD_PAGE_SIZE) {
          return Array.from(deduped.values());
        }
      }
    }
    return Array.from(deduped.values());
  } catch {
    return [];
  }
}

async function fetchLibraryQuery(
  query: string,
  pageSize: number,
  page: number,
  cacheable: boolean,
): Promise<LibraryQueryResult | null> {
  try {
    const params = new URLSearchParams({
      q: query,
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await trackedApiFetch(
      `/game/q?${params.toString()}`,
      cacheable
        ? {
            cache: 'force-cache',
            next: { revalidate: 900 },
            timeoutMs: LIBRARY_FETCH_TIMEOUT_MS,
            logKey: 'app-library',
          }
        : {
            cache: 'no-store',
            timeoutMs: LIBRARY_FETCH_TIMEOUT_MS,
            logKey: 'app-library',
          },
    );
    if (!res.ok) return null;

    const json = (await res.json()) as GameQueryPayload;
    if (Number(json?.code ?? -1) !== 0) return null;
    const list = Array.isArray(json?.data?.list) ? json.data.list : [];
    const total = Number(json?.data?.total ?? 0);
    const responsePage = Math.max(1, Number(json?.data?.page ?? page));
    const responsePageSize = Math.max(1, Number(json?.data?.pageSize ?? pageSize));
    return {
      list,
      total: Number.isFinite(total) ? total : 0,
      page: responsePage,
      pageSize: responsePageSize,
    };
  } catch {
    return null;
  }
}

const getLibraryBounds = cache(async (keyword: string): Promise<LibraryBounds> => {
  const normalizedKeyword = String(keyword || '').trim();
  const browseMode = !normalizedKeyword;
  const queries = browseMode ? [...GAME_LIBRARY_BROWSE_QUERIES] : [normalizedKeyword];
  const pageSize = browseMode ? GAME_LIBRARY_BROWSE_PAGE_SIZE : GAME_LIBRARY_PAGE_SIZE;

  const firstPages = await Promise.all(
    queries.map(async (query) => ({
      query,
      result: await fetchLibraryQuery(query, pageSize, 1, browseMode),
    })),
  );

  const successful = firstPages
    .map((entry) => entry.result)
    .filter((result): result is LibraryQueryResult => result !== null);

  const maxPage = resolveLibraryMaxPage({
    totals: successful.map((result) => ({
      total: result.total,
      pageSize: result.pageSize,
    })),
    browseMode,
  });

  return {
    browseMode,
    pageSize,
    firstPages,
    maxPage,
    ready: successful.length > 0,
  };
});

const getInitialLibraryData = cache(
  async (keyword: string, requestedPage: number): Promise<InitialLibraryData> => {
    const normalizedKeyword = String(keyword || '').trim();
    const { browseMode, pageSize, firstPages, maxPage } = await getLibraryBounds(normalizedKeyword);

    // 第 2 页起按第 1 页去重；已失败或总条数不足以覆盖 requestedPage 的查询词直接跳过，避免无效并发查询。
    const resultGroups = await Promise.all(
      firstPages.map(async ({ query, result: firstPage }) => {
        if (requestedPage === 1) {
          return firstPage ? [firstPage] : [];
        }
        if (!firstPage || firstPage.total <= (requestedPage - 1) * pageSize) {
          return [];
        }
        const current = await fetchLibraryQuery(query, pageSize, requestedPage, browseMode);
        return current ? [firstPage, current] : [];
      }),
    );

    const results = resultGroups.map((group) => group[group.length - 1] ?? null);
    const successfulResults = results.filter((result): result is LibraryQueryResult => result !== null);

    if (successfulResults.length === 0) {
      const fallbackGames = browseMode ? (await getHomeFallbackGames()).map(slimLibraryGame) : [];
      return {
        games: fallbackGames,
        hasMorePages: false,
        ready: fallbackGames.length > 0,
        page: 1,
        totalPages: 1,
      };
    }

    const firstPageKeys = new Set<string>();
    if (requestedPage > 1) {
      resultGroups.forEach((group) => {
        const firstPageResult = group[0];
        if (!firstPageResult) return;
        firstPageResult.list.forEach((game) => {
          const key = String(game.pkg || game._id || '').trim();
          if (key) firstPageKeys.add(key);
        });
      });
    }

    const gamesByKey = new Map<string, ApiGame>();
    successfulResults.forEach((result) => {
      result.list.forEach((game) => {
        const key = String(game.pkg || game._id || '').trim();
        if (!key || firstPageKeys.has(key) || gamesByKey.has(key)) return;
        gamesByKey.set(key, slimLibraryGame(game));
      });
    });

    const responsePage = successfulResults.reduce(
      (max, result) => Math.max(max, result.page),
      requestedPage,
    );

    return {
      games: Array.from(gamesByKey.values()),
      hasMorePages:
        responsePage < maxPage &&
        successfulResults.some((result) => result.total > result.page * result.pageSize),
      ready: true,
      page: Math.max(1, responsePage),
      totalPages: Math.max(1, maxPage),
    };
  },
);

function getPaginationWindow(currentPage: number, totalPages: number): number[] {
  if (totalPages <= 1) return [];
  const windowSize = PAGINATION_WINDOW_RADIUS * 2 + 1;
  let start = Math.max(1, currentPage - PAGINATION_WINDOW_RADIUS);
  const end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);
  const pages: number[] = [];
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

function LibraryPagination({
  currentPage,
  totalPages,
  keyword,
  category,
}: {
  currentPage: number;
  totalPages: number;
  keyword: string;
  category: string;
}) {
  const pages = getPaginationWindow(currentPage, totalPages);
  if (pages.length <= 1) return null;

  const itemClass =
    'inline-flex h-9 min-w-9 items-center justify-center rounded-full border border-border/70 bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary';
  const activeClass = 'border-primary bg-primary text-white hover:text-white';
  const disabledClass =
    'cursor-not-allowed opacity-40 hover:border-border/70 hover:text-muted-foreground';

  return (
    <nav aria-label="游戏库分页" className="mt-10 flex flex-wrap items-center justify-center gap-2">
      {currentPage > 1 ? (
        <Link
          href={buildAppLibraryPageHref(currentPage - 1, keyword, category)}
          prefetch={false}
          rel="prev"
          className={itemClass}
        >
          上一页
        </Link>
      ) : (
        <span aria-disabled="true" className={`${itemClass} ${disabledClass}`}>
          上一页
        </span>
      )}
      {pages.map((pageNumber) => (
        <Link
          key={pageNumber}
          href={buildAppLibraryPageHref(pageNumber, keyword, category)}
          prefetch={false}
          aria-current={pageNumber === currentPage ? 'page' : undefined}
          className={`${itemClass} ${pageNumber === currentPage ? activeClass : ''}`}
        >
          {pageNumber}
        </Link>
      ))}
      {currentPage < totalPages ? (
        <Link
          href={buildAppLibraryPageHref(currentPage + 1, keyword, category)}
          prefetch={false}
          rel="next"
          className={itemClass}
        >
          下一页
        </Link>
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
  searchParams: Promise<GamesPageSearchParams>;
}): Promise<Metadata> {
  const params = await searchParams;
  const keyword = String(params?.q || '').trim();
  const category = String(params?.category || '').trim() || 'all';
  const page = parseAppLibraryPageParam(params?.page);

  if (page > 1) {
    const bounds = await getLibraryBounds(keyword);
    if (bounds.ready && page > bounds.maxPage) {
      notFound();
    }
  }

  const [config, initialLibraryData] = await Promise.all([
    getPublicSiteConfig(300),
    getInitialLibraryData(keyword, page),
  ]);
  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';
  const shareImage = String(config?.basic?.share_image || '').trim();

  return buildAppLibraryMetadata({
    siteName,
    shareImage,
    page: initialLibraryData.page,
    keyword,
    category,
    ready: initialLibraryData.ready,
  });
}

export default async function GamesPage({
  searchParams,
}: {
  searchParams: Promise<GamesPageSearchParams>;
}) {
  const params = await searchParams;
  const initialKeyword = String(params?.q || '').trim();
  const initialCategory = String(params?.category || '').trim() || 'all';
  const currentPage = parseAppLibraryPageParam(params?.page);

  if (currentPage > 1) {
    const bounds = await getLibraryBounds(initialKeyword);
    if (bounds.ready && currentPage > bounds.maxPage) {
      notFound();
    }
  }

  const [config, initialLibraryData] = await Promise.all([
    getPublicSiteConfig(300),
    getInitialLibraryData(initialKeyword, currentPage),
  ]);

  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';
  const hasQuery = Boolean(initialKeyword || (initialCategory && initialCategory !== 'all'));
  const canonicalPath = !hasQuery && initialLibraryData.page > 1 ? `/app?page=${initialLibraryData.page}` : '/app';
  const prevPageHref =
    !hasQuery && initialLibraryData.page > 1
      ? buildAppLibraryPageHref(initialLibraryData.page - 1, '', 'all')
      : '';
  const nextPageHref =
    !hasQuery && initialLibraryData.page < initialLibraryData.totalPages
      ? buildAppLibraryPageHref(initialLibraryData.page + 1, '', 'all')
      : '';
  const collectionJsonLd = buildAppLibraryJsonLd({
    siteName,
    description: buildAppLibraryDescription(siteName),
    canonicalPath,
    page: initialLibraryData.page,
    games: initialLibraryData.games,
  });

  return (
    <>
      {prevPageHref ? <link rel="prev" href={absoluteUrl(prevPageHref)} /> : null}
      {nextPageHref ? <link rel="next" href={absoluteUrl(nextPageHref)} /> : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }}
      />
      <Breadcrumbs items={[BREADCRUMB_ROOT, { name: '游戏库', href: '/app' }]} className="mb-4" />
      <section className="mb-5 rounded-2xl border border-border/60 bg-card px-5 py-4 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground sm:text-2xl">
              {siteName} 游戏库{initialLibraryData.page > 1 ? `（第 ${initialLibraryData.page} 页）` : ''}
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">
              {siteName} 游戏库收录热门安卓游戏、国际服手游与精品应用，支持按分类、关键词与评分筛选，进入详情页可查看版本记录、截图与下载渠道。
            </p>
          </div>
          <div className="grid shrink-0 gap-2.5 sm:grid-cols-3 lg:max-w-xl">
            {APP_TOPIC_CLUSTERS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className="group rounded-xl border border-border/60 bg-background/70 px-3.5 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <p className="flex items-center justify-between gap-1 text-sm font-semibold text-foreground group-hover:text-primary">
                  <span className="truncate">{item.title}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                </p>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                  {item.description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <AppLibraryView
        key={`${initialKeyword}:${initialCategory}:${initialLibraryData.page}`}
        initialKeyword={initialKeyword}
        initialCategory={initialCategory}
        initialGames={initialLibraryData.games}
        initialHasMorePages={initialLibraryData.hasMorePages}
        initialDataReady={initialLibraryData.ready}
        initialPage={initialLibraryData.page}
      />
      <LibraryPagination
        currentPage={initialLibraryData.page}
        totalPages={initialLibraryData.totalPages}
        keyword={initialKeyword}
        category={initialCategory}
      />
      <section
        aria-label="热门游戏分类"
        className="mt-8 rounded-2xl border border-border/60 bg-card p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">按热门分类浏览</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-muted-foreground">
            <Link href="/rankings" prefetch={false} className="hover:text-primary hover:underline">
              查看游戏排行榜
            </Link>
            <Link href="/updates" prefetch={false} className="hover:text-primary hover:underline">
              查看近 7 天更新榜
            </Link>
          </div>
        </div>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
          按题材进入专题分类页，直接查看对应类型的热门安卓游戏与可用下载资源。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {CATEGORY_PAGES.map((item) => (
            <Link
              key={item.slug}
              href={buildCategoryPath(item.slug)}
              prefetch={false}
              className="inline-flex min-h-9 items-center rounded-full border border-border/70 bg-background/70 px-3.5 text-sm text-muted-foreground transition-colors [@media(hover:hover)]:hover:border-primary/40 [@media(hover:hover)]:hover:text-primary"
            >
              {categoryDisplayName(item.name)}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
