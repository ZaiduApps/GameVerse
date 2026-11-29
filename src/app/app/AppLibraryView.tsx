'use client';

import { type FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  ListFilter,
  LoaderCircle,
  Search,
  SlidersHorizontal,
  Star,
  Swords,
  Theater,
  Trophy,
  X,
} from 'lucide-react';

import { trackedApiFetch } from '@/lib/api';
import { buildGameCardMeta } from '@/lib/game-card-meta';
import { resolveGameName } from '@/lib/game-display-name';
import {
  GAME_LIBRARY_BROWSE_PAGE_SIZE,
  GAME_LIBRARY_BROWSE_QUERIES,
  GAME_LIBRARY_PAGE_SIZE,
} from '@/lib/game-library';
import { getPreviewImageUrl } from '@/lib/image-preview';
import { cn } from '@/lib/utils';
import type { ApiGame, Game } from '@/types';

const GAME_LIST_REQUEST_TIMEOUT_MS = 12000;
const GAME_LIST_RETRY_ATTEMPTS = 3;
const GAME_LIST_RETRY_DELAY_MS = 1200;
const FALLBACK_ICON = '/favicon.ico';
const FALLBACK_BANNER = '/favicon.ico';
const HIGH_SCORE_THRESHOLD = 4.5;

type SortMode = 'latest' | 'rating' | 'name';
type RatingFilter = 'all' | '4+' | '4.5+';
type UpdateWindow = 'all' | '7d' | '30d' | '90d';
type DeviceFilter = 'all' | 'android' | 'ios' | 'pc';

interface LibraryGame extends Game {
  sourceIndex: number;
  region: string;
  deviceList: Array<Exclude<DeviceFilter, 'all'>>;
  latestAt: string;
  latestTimestamp: number;
}
interface FacetOption {
  id: string;
  name: string;
  count: number;
}

const SIDEBAR_ICONS = [Grid3X3, Theater, Swords, Trophy, Brain];
const SIDEBAR_ICON_TONES = [
  'text-tone-blue',
  'text-tone-amber',
  'text-tone-red',
  'text-tone-violet',
  'text-tone-cyan',
];
const DEVICE_LABELS: Record<Exclude<DeviceFilter, 'all'>, string> = {
  android: 'Android',
  ios: 'iOS',
  pc: 'PC',
};
const RATING_FILTER_OPTIONS: Array<{ id: RatingFilter; label: string }> = [
  { id: 'all', label: '全部评分' },
  { id: '4.5+', label: '4.5 分以上' },
  { id: '4+', label: '4 分以上' },
];
const UPDATE_WINDOW_OPTIONS: Array<{ id: UpdateWindow; label: string }> = [
  { id: 'all', label: '全部时间' },
  { id: '7d', label: '7 天内更新' },
  { id: '30d', label: '30 天内更新' },
  { id: '90d', label: '90 天内更新' },
];
const PRIORITY_TAGS = [
  '角色扮演',
  '动作',
  '射击游戏',
  '策略',
  '卡牌',
  '冒险',
  '休闲',
  '多人竞技',
  'MOBA',
  '回合制角色扮演',
  '动作策略',
  '动漫',
];

const TAG_TONE_CLASSES = [
  'border-tone-blue/25 bg-tone-blue/10 text-tone-blue',
  'border-tone-red/25 bg-tone-red/10 text-tone-red',
  'border-tone-green/25 bg-tone-green/10 text-tone-green',
  'border-tone-violet/25 bg-tone-violet/10 text-tone-violet',
  'border-tone-amber/30 bg-tone-amber/10 text-tone-amber',
  'border-tone-cyan/25 bg-tone-cyan/10 text-tone-cyan',
  'border-tone-pink/25 bg-tone-pink/10 text-tone-pink',
];

const FALLBACK_SIDEBAR_CATEGORIES = ['角色扮演', '动作冒险', '竞技体育', '策略解谜'];
const FALLBACK_THEME_TAGS = ['幻想', '都市', '赛博朋克', '校园', '末世'];

function getTagToneClass(tag: string): string {
  const normalized = String(tag || '').trim();
  if (!normalized) return TAG_TONE_CLASSES[0];
  const sum = normalized.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return TAG_TONE_CLASSES[sum % TAG_TONE_CLASSES.length];
}

function normalizeFacetValue(value: string): string {
  return String(value || '').trim().toLowerCase();
}

function isNoiseTag(tag: string): boolean {
  const normalized = String(tag || '').trim();
  if (!normalized) return true;
  if (normalized.startsWith('#')) return true;
  return /创收最高|热门免费|热门付费/.test(normalized);
}

function normalizeGameTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((tag) => String(tag || '').trim())
        .filter((tag) => tag && !isNoiseTag(tag)),
    ),
  );
}

function getTagPriority(tag: string): number {
  const index = PRIORITY_TAGS.findIndex((item) => item === tag);
  return index === -1 ? PRIORITY_TAGS.length + 1 : index;
}

function getMinimumRating(ratingFilter: RatingFilter, onlyHighScore: boolean): number {
  const ratingFloor = ratingFilter === '4.5+' ? 4.5 : ratingFilter === '4+' ? 4 : 0;
  return Math.max(ratingFloor, onlyHighScore ? HIGH_SCORE_THRESHOLD : 0);
}

function getUpdateWindowThreshold(updateWindow: UpdateWindow): number {
  const now = Date.now();
  if (updateWindow === '7d') return now - 7 * 24 * 60 * 60 * 1000;
  if (updateWindow === '30d') return now - 30 * 24 * 60 * 60 * 1000;
  if (updateWindow === '90d') return now - 90 * 24 * 60 * 60 * 1000;
  return 0;
}

function transformApiGameToGame(apiGame: ApiGame, sourceIndex: number): LibraryGame {
  const tags = normalizeGameTags(apiGame.tags);
  const latestAt = String(apiGame.latest_at || '').trim();
  const latestTimestamp = latestAt ? Date.parse(latestAt) : 0;
  const region = String(apiGame.metadata?.region || '').trim() || '国际服';
  const deviceList = Array.isArray(apiGame.metadata?.deviceList)
    ? Array.from(
        new Set(
          apiGame.metadata.deviceList
            .map((device) => String(device || '').trim().toLowerCase())
            .filter(
              (device): device is Exclude<DeviceFilter, 'all'> =>
                device === 'android' || device === 'ios' || device === 'pc',
            ),
        ),
      )
    : [];

  return {
    id: String(apiGame._id || `game-${sourceIndex}`),
    pkg: String(apiGame.pkg || '').trim(),
    title: resolveGameName(apiGame),
    description: String(apiGame.summary || '').trim() || '精彩内容敬请体验',
    shortDescription: String(apiGame.summary || '').trim() || '精彩内容敬请体验',
    imageUrl: String(apiGame.icon || '').trim() || FALLBACK_ICON,
    bannerUrl: String(apiGame.header_image || '').trim() || FALLBACK_BANNER,
    category: tags[0] || '游戏',
    rating: Number(apiGame.star || 0),
    tags,
    version: String(apiGame.version || '').trim() || undefined,
    fileSize: apiGame.file_size ?? null,
    sourceType: String(apiGame.source_type || '').trim() || undefined,
    status: 'released',
    dataAiHint: `game cover ${resolveGameName(apiGame) || 'game'}`,
    sourceIndex,
    region,
    deviceList,
    latestAt,
    latestTimestamp: Number.isFinite(latestTimestamp) ? latestTimestamp : 0,
  };
}

function normalizeGameQueryResult(payload: unknown): {
  code: number;
  list: ApiGame[];
  total: number;
  page: number;
  pageSize: number;
} {
  if (!payload || typeof payload !== 'object') {
    return { code: -1, list: [], total: 0, page: 1, pageSize: GAME_LIBRARY_PAGE_SIZE };
  }

  const raw = payload as {
    code?: number;
    data?: {
      list?: unknown;
      total?: number;
      page?: number;
      pageSize?: number;
    };
  };
  const list = Array.isArray(raw.data?.list) ? (raw.data?.list as ApiGame[]) : [];
  const total = Number(raw.data?.total ?? 0);
  const page = Math.max(1, Number(raw.data?.page ?? 1));
  const pageSize = Math.max(1, Number(raw.data?.pageSize ?? GAME_LIBRARY_PAGE_SIZE));
  return {
    code: Number(raw.code ?? -1),
    list,
    total: Number.isFinite(total) ? total : 0,
    page,
    pageSize,
  };
}

function isBrowseMode(keyword: string): boolean {
  return !String(keyword || '').trim();
}

function gameMatchesCategory(game: LibraryGame, category: string): boolean {
  const query = String(category || '').trim().toLowerCase();
  if (!query) return true;
  return [game.category, ...(game.tags || [])].some((item) => normalizeFacetValue(item) === query);
}

function gameMatchesThemeTag(game: LibraryGame, tag: string): boolean {
  const query = normalizeFacetValue(tag);
  if (!query) return true;
  return (game.tags || []).some((item) => normalizeFacetValue(item) === query);
}

function gameMatchesRegion(game: LibraryGame, region: string): boolean {
  const query = normalizeFacetValue(region);
  if (!query || query === 'all') return true;
  return normalizeFacetValue(game.region) === query;
}

function gameMatchesDevice(game: LibraryGame, device: DeviceFilter): boolean {
  if (!device || device === 'all') return true;
  return game.deviceList.includes(device);
}

function mergeUniqueGames(previousGames: LibraryGame[], nextGames: LibraryGame[]): LibraryGame[] {
  const merged = new Map<string, LibraryGame>();
  [...previousGames, ...nextGames].forEach((game) => {
    const key = String(game.id || game.pkg || '').trim();
    if (key) {
      merged.set(key, game);
    }
  });
  return Array.from(merged.values());
}

function getGameHref(game: LibraryGame): string {
  const target = String(game.pkg || game.id || '').trim();
  return `/app/${encodeURIComponent(target)}`;
}

function getSortLabel(sortMode: SortMode): string {
  if (sortMode === 'rating') return '高分优先';
  if (sortMode === 'name') return '名称排序';
  return '最新发布';
}

const LibraryGameCard = memo(function LibraryGameCard({ game }: { game: LibraryGame }) {
  const href = getGameHref(game);
  const scoreText =
    typeof game.rating === 'number' && Number.isFinite(game.rating) && game.rating > 0
      ? game.rating.toFixed(1)
      : '--';
  const cardTags = Array.isArray(game.tags) ? game.tags.slice(0, 2) : [];
  const deviceText = game.deviceList
    .map((device) => DEVICE_LABELS[device])
    .filter(Boolean)
    .join(' / ');
  const meta = buildGameCardMeta({
    version: game.version,
    fileSize: game.fileSize,
    updatedAt: game.latestAt,
    sourceType: game.sourceType,
  });
  const coverSrc = getPreviewImageUrl(game.bannerUrl || game.imageUrl || FALLBACK_BANNER, 640);

  return (
    <article className="group relative flex flex-col gap-3 [contain-intrinsic-size:auto_320px] [content-visibility:auto]">
      <Link
        href={href}
        prefetch={false}
        className="relative aspect-video overflow-hidden rounded-xl border border-border/60 bg-muted shadow-sm"
      >
        <Image
          src={coverSrc || FALLBACK_BANNER}
          alt={game.title}
          fill
          decoding="async"
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1536px) 33vw, 25vw"
          className="object-cover"
          data-ai-hint={game.dataAiHint || 'game cover'}
        />
        <div className="absolute left-3 top-3 flex items-center gap-1 rounded-md bg-black/65 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur-sm">
          <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" aria-hidden="true" />
          {scoreText}
        </div>
        <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity [@media(hover:hover)]:group-hover:opacity-100">
          <span className="rounded-full bg-[#b71211] px-5 py-1.5 text-xs font-bold text-white">
            立即下载
          </span>
        </div>
      </Link>

      <div className="px-1">
        {cardTags.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1">
            {cardTags.map((tag) => (
              <span
                key={`${game.id}-${tag}`}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                  getTagToneClass(tag),
                )}
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-1 text-base font-bold text-foreground transition-colors [@media(hover:hover)]:group-hover:text-primary">
              <Link href={href} prefetch={false} className="hover:underline">
                {game.title}
              </Link>
            </h3>
            <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
              {game.shortDescription || game.description || '精彩内容敬请体验'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
              <span className="rounded-full bg-muted px-2 py-0.5">{game.region}</span>
              {deviceText ? (
                <span className="rounded-full bg-muted px-2 py-0.5">{deviceText}</span>
              ) : null}
              {meta.version ? (
                <span className="rounded-full bg-muted px-2 py-0.5">v{meta.version}</span>
              ) : null}
              {meta.sizeText ? (
                <span className="rounded-full bg-muted px-2 py-0.5">{meta.sizeText}</span>
              ) : null}
              {meta.updatedText ? (
                <span className="rounded-full bg-muted px-2 py-0.5">更新于 {meta.updatedText}</span>
              ) : null}
              {meta.sourceLabel ? (
                <span className="rounded-full bg-muted px-2 py-0.5 font-medium">{meta.sourceLabel}</span>
              ) : null}
            </div>
          </div>
          <Link
            href={href}
            prefetch={false}
            className="whitespace-nowrap rounded-full bg-[#005e9f] px-4 py-1.5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90"
          >
            安装
          </Link>
        </div>
      </div>
    </article>
  );
});

export default function GamesPage({
  initialKeyword = '',
  initialCategory = 'all',
  initialGames = [],
  initialHasMorePages = false,
  initialDataReady = false,
  initialPage = 1,
}: {
  initialKeyword?: string;
  initialCategory?: string;
  initialGames?: ApiGame[];
  initialHasMorePages?: boolean;
  initialDataReady?: boolean;
  initialPage?: number;
}) {
  const normalizedInitialKeyword = String(initialKeyword || '').trim();
  const safeInitialCategory = String(initialCategory || '').trim() || 'all';
  const shouldUseInitialDataRef = useRef(initialDataReady);
  const [isLoading, setIsLoading] = useState(!initialDataReady);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadingAttempt, setLoadingAttempt] = useState(1);
  const [allGames, setAllGames] = useState<LibraryGame[]>(() =>
    mergeUniqueGames(
      [],
      initialGames.map((game, index) => transformApiGameToGame(game, index)),
    ),
  );
  const [currentPage, setCurrentPage] = useState(() => Math.max(1, Number(initialPage) || 1));
  const [hasMorePages, setHasMorePages] = useState(initialHasMorePages);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [searchInput, setSearchInput] = useState(normalizedInitialKeyword);
  const [queryKeyword, setQueryKeyword] = useState(normalizedInitialKeyword);
  const [selectedCategory, setSelectedCategory] = useState(safeInitialCategory);
  const [selectedThemeTag, setSelectedThemeTag] = useState('');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedDevice, setSelectedDevice] = useState<DeviceFilter>('all');
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('all');
  const [updateWindow, setUpdateWindow] = useState<UpdateWindow>('all');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  const [onlyHighScore, setOnlyHighScore] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(safeInitialCategory !== 'all');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQueryKeyword(searchInput.trim());
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setSearchInput(normalizedInitialKeyword);
    setQueryKeyword(normalizedInitialKeyword);
  }, [normalizedInitialKeyword]);

  useEffect(() => {
    setSelectedCategory(String(initialCategory || '').trim() || 'all');
  }, [initialCategory]);

  function resetAllFilters() {
    setSelectedCategory('all');
    setSelectedThemeTag('');
    setSelectedRegion('all');
    setSelectedDevice('all');
    setRatingFilter('all');
    setUpdateWindow('all');
    setOnlyHighScore(false);
    setSortMode('latest');
  }

  function handleCategorySelect(category: string) {
    setSelectedCategory(category);
    if (category !== 'all') {
      setSelectedThemeTag('');
    }
  }

  function handleThemeTagToggle(tag: string) {
    setSelectedThemeTag((prev) => (prev === tag ? '' : tag));
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQueryKeyword(searchInput.trim());
  }

  const fetchGamePage = useCallback(
    async (
      page: number,
      options?: { append?: boolean; externalSignal?: AbortSignal; keywordOverride?: string },
    ): Promise<boolean> => {
      const append = Boolean(options?.append);
      const externalSignal = options?.externalSignal;
      const keyword = (options?.keywordOverride ?? queryKeyword).trim();
      const browseMode = isBrowseMode(keyword);
      const queries = browseMode ? GAME_LIBRARY_BROWSE_QUERIES : [keyword];
      const requestPageSize = browseMode ? GAME_LIBRARY_BROWSE_PAGE_SIZE : GAME_LIBRARY_PAGE_SIZE;

      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
        setLoadError('');
        setLoadingAttempt(1);
      }
      try {
        for (let attempt = 0; attempt < GAME_LIST_RETRY_ATTEMPTS; attempt += 1) {
          if (externalSignal?.aborted) return false;
          setLoadingAttempt(attempt + 1);

          const requestController = new AbortController();
          const requestTimeoutId = window.setTimeout(() => {
            requestController.abort();
          }, GAME_LIST_REQUEST_TIMEOUT_MS);
          const relayAbort = () => requestController.abort();
          externalSignal?.addEventListener('abort', relayAbort, { once: true });

          try {
            const queryResults = await Promise.all(
              queries.map(async (query, queryIndex) => {
                const params = new URLSearchParams({
                  q: query,
                  page: String(page),
                  pageSize: String(requestPageSize),
                });
                const res = await trackedApiFetch(`/game/q?${params.toString()}`, {
                  cache: 'no-store',
                  signal: requestController.signal,
                });
                const json = await res.json().catch(() => null);
                return { query, queryIndex, res, result: normalizeGameQueryResult(json) };
              }),
            );

            const successfulResults = queryResults.filter(
              ({ res, result }) => res.ok && result.code === 0,
            );

            if (successfulResults.length === 0) {
              if (attempt < GAME_LIST_RETRY_ATTEMPTS - 1) {
                await new Promise((resolve) => window.setTimeout(resolve, GAME_LIST_RETRY_DELAY_MS));
                continue;
              }
              const failedStatus = queryResults.find(({ res }) => !res.ok)?.res.status;
              setLoadError(
                failedStatus ? `游戏服务异常（${failedStatus}）` : '游戏数据加载异常，请稍后重试',
              );
              return false;
            }

            const mapped = successfulResults.flatMap(({ result, queryIndex }) =>
              result.list.map((item, index) =>
                transformApiGameToGame(
                  item,
                  (page - 1) * queries.length * requestPageSize + queryIndex * requestPageSize + index,
                ),
              ),
            );
            const mergedPageGames = mergeUniqueGames([], mapped);
            const nextHasMore = successfulResults.some(
              ({ result }) =>
                Number(result.total || 0) >
                Number(result.page || page) * Number(result.pageSize || requestPageSize),
            );
            const nextPageNumber = successfulResults.reduce(
              (maxPage, { result }) => Math.max(maxPage, Number(result.page || page)),
              page,
            );

            setCurrentPage(Math.max(1, nextPageNumber));
            setHasMorePages(nextHasMore);
            if (append) {
              setAllGames((prev) => mergeUniqueGames(prev, mergedPageGames));
            } else {
              setAllGames(mergedPageGames);
            }
            setLoadError('');
            return true;
          } catch (error) {
            if (externalSignal?.aborted) return false;
            if (attempt < GAME_LIST_RETRY_ATTEMPTS - 1) {
              await new Promise((resolve) => window.setTimeout(resolve, GAME_LIST_RETRY_DELAY_MS));
              continue;
            }
            if ((error as Error)?.name === 'AbortError') {
              setLoadError('游戏服务请求超时，请稍后重试');
            } else {
              console.error('Failed to fetch games page:', error);
              setLoadError('游戏服务暂时不可用，请稍后重试');
            }
            return false;
          } finally {
            clearTimeout(requestTimeoutId);
            externalSignal?.removeEventListener('abort', relayAbort);
          }
        }
        return false;
      } finally {
        if (append) {
          setIsLoadingMore(false);
        } else {
          setIsLoading(false);
        }
      }
    },
    [queryKeyword],
  );

  useEffect(() => {
    if (
      shouldUseInitialDataRef.current &&
      reloadToken === 0 &&
      queryKeyword === normalizedInitialKeyword
    ) {
      shouldUseInitialDataRef.current = false;
      return;
    }
    shouldUseInitialDataRef.current = false;
    const controller = new AbortController();
    setAllGames([]);
    setCurrentPage(1);
    setHasMorePages(false);
    void fetchGamePage(1, { append: false, externalSignal: controller.signal });
    return () => controller.abort();
  }, [fetchGamePage, normalizedInitialKeyword, queryKeyword, reloadToken]);

  const categories = useMemo<FacetOption[]>(() => {
    const counts = new Map<string, number>();
    allGames.forEach((game) => {
      [game.category, ...(game.tags || [])].forEach((tag) => {
        const safeTag = String(tag || '').trim();
        if (!safeTag) return;
        counts.set(safeTag, Number(counts.get(safeTag) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ id: name, name, count }))
      .sort((a, b) => {
        const priorityDelta = getTagPriority(a.name) - getTagPriority(b.name);
        if (priorityDelta !== 0) return priorityDelta;
        return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
      });
  }, [allGames]);

  const sidebarCategories = useMemo(() => {
    if (categories.length > 0) return categories.slice(0, 6);
    return FALLBACK_SIDEBAR_CATEGORIES.map((name) => ({ id: name, name, count: 0 }));
  }, [categories]);
  const themeTags = useMemo(() => {
    const sidebarCategoryNames = new Set(sidebarCategories.map((item) => item.name));
    const extraTags = categories.filter((item) => !sidebarCategoryNames.has(item.name));
    if (extraTags.length > 0) return extraTags.slice(0, 12);
    return FALLBACK_THEME_TAGS.map((name) => ({ id: name, name, count: 0 }));
  }, [categories, sidebarCategories]);

  const regionOptions = useMemo<FacetOption[]>(() => {
    const counts = new Map<string, number>();
    allGames.forEach((game) => {
      const region = String(game.region || '').trim();
      if (!region) return;
      counts.set(region, Number(counts.get(region) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ id: name, name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [allGames]);

  const deviceOptions = useMemo<FacetOption[]>(() => {
    const counts = new Map<string, number>();
    allGames.forEach((game) => {
      game.deviceList.forEach((device) => {
        counts.set(device, Number(counts.get(device) || 0) + 1);
      });
    });
    return (['android', 'ios', 'pc'] as Array<Exclude<DeviceFilter, 'all'>>)
      .filter((device) => counts.has(device))
      .map((device) => ({
        id: device,
        name: DEVICE_LABELS[device],
        count: Number(counts.get(device) || 0),
      }));
  }, [allGames]);

  const filteredGames = useMemo(() => {
    const minimumRating = getMinimumRating(ratingFilter, onlyHighScore);
    const updateThreshold = getUpdateWindowThreshold(updateWindow);

    const filtered = allGames.filter((game) => {
      if (selectedCategory !== 'all' && !gameMatchesCategory(game, selectedCategory)) {
        return false;
      }
      if (selectedThemeTag && !gameMatchesThemeTag(game, selectedThemeTag)) {
        return false;
      }
      if (!gameMatchesRegion(game, selectedRegion)) {
        return false;
      }
      if (!gameMatchesDevice(game, selectedDevice)) {
        return false;
      }
      if (Number(game.rating || 0) < minimumRating) {
        return false;
      }
      if (updateThreshold > 0 && Number(game.latestTimestamp || 0) < updateThreshold) {
        return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (sortMode === 'rating') return Number(b.rating || 0) - Number(a.rating || 0);
      if (sortMode === 'name') return a.title.localeCompare(b.title, 'zh-CN');
      return Number(b.latestTimestamp || 0) - Number(a.latestTimestamp || 0) || a.sourceIndex - b.sourceIndex;
    });
  }, [
    allGames,
    onlyHighScore,
    ratingFilter,
    selectedCategory,
    selectedDevice,
    selectedRegion,
    selectedThemeTag,
    sortMode,
    updateWindow,
  ]);

  const hasMore = !isLoading && !isLoadingMore && hasMorePages;
  const renderedGames = isLoading ? [] : filteredGames;
  const activeFacetCount =
    (selectedCategory !== 'all' ? 1 : 0) +
    (selectedThemeTag ? 1 : 0) +
    (selectedRegion !== 'all' ? 1 : 0) +
    (selectedDevice !== 'all' ? 1 : 0) +
    (ratingFilter !== 'all' ? 1 : 0) +
    (updateWindow !== 'all' ? 1 : 0);
  const hasActiveFilters = activeFacetCount > 0 || onlyHighScore || sortMode !== 'latest';
  const placeholderCount = isLoading
    ? Math.min(GAME_LIBRARY_PAGE_SIZE, 8)
    : isLoadingMore
      ? 4
      : 0;

  const selectedCategoryName = selectedCategory === 'all' ? '' : selectedCategory;
  const selectedDeviceName = selectedDevice === 'all' ? '' : DEVICE_LABELS[selectedDevice];
  const selectedRatingLabel =
    RATING_FILTER_OPTIONS.find((option) => option.id === ratingFilter)?.label || '';
  const selectedUpdateLabel =
    UPDATE_WINDOW_OPTIONS.find((option) => option.id === updateWindow)?.label || '';
  const aggregatedBrowseActive = isBrowseMode(queryKeyword);
  const resultScopeLabel = queryKeyword.trim()
    ? `关键词：${queryKeyword.trim()}`
    : `综合浏览：${GAME_LIBRARY_BROWSE_QUERIES.join(' / ')}`;
  const isEmpty = !isLoading && !loadError && renderedGames.length === 0;

  return (
    <div className="app-library-page min-h-screen bg-background text-foreground">
      <div className="mx-auto flex max-w-screen-2xl items-start gap-2 pt-2">
        <aside className="hidden h-[calc(100vh-6rem)] w-60 shrink-0 flex-col gap-2 overflow-y-auto rounded-2xl border border-border/60 bg-card p-4 shadow-sm lg:sticky lg:top-24 lg:flex">
          <div className="mb-3 px-2">
            <h2 className="text-base font-bold text-foreground">游戏分类</h2>
            <p className="text-xs text-muted-foreground">按题材筛选当前列表</p>
          </div>

          <nav className="flex flex-col gap-1" aria-label="快捷分类筛选">
            <button
              type="button"
              data-acbox-action="app_library_sidebar_category"
              data-acbox-label="全部游戏"
              onClick={() => handleCategorySelect('all')}
              className={cn(
                'flex items-center gap-3 rounded-full px-3.5 py-2 text-left transition-colors',
                selectedCategory === 'all'
                  ? 'bg-primary/12 font-bold text-primary'
                  : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <Grid3X3 className="h-4 w-4 text-tone-blue" />
              <span className="text-sm font-medium">全部游戏</span>
            </button>

            {sidebarCategories.map((category, index) => {
              const Icon = SIDEBAR_ICONS[(index + 1) % SIDEBAR_ICONS.length];
              const active = selectedCategory === category.name;
              return (
                <button
                  key={category.id}
                  type="button"
                  data-acbox-action="app_library_sidebar_category"
                  data-acbox-label={category.name}
                  onClick={() => handleCategorySelect(category.name)}
                  className={cn(
                    'flex items-center gap-3 rounded-full px-3.5 py-2 text-left transition-colors',
                    active
                      ? 'bg-primary/12 font-bold text-primary'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                  )}
                >
                  <Icon
                    className={cn('h-4 w-4', SIDEBAR_ICON_TONES[(index + 1) % SIDEBAR_ICON_TONES.length])}
                  />
                  <span className="truncate text-sm font-medium">{category.name}</span>
                </button>
              );
            })}
          </nav>

          {themeTags.length ? (
            <div className="mt-5 border-t border-border/60 px-2 pt-4">
              <h3 className="mb-3 text-xs font-bold text-muted-foreground">热门标签</h3>
              <div className="flex flex-wrap gap-1.5">
                {themeTags.map((tag) => (
                  <button
                    key={`theme-${tag.id}`}
                    type="button"
                    data-acbox-action="app_library_sidebar_theme"
                    data-acbox-label={tag.name}
                    onClick={() => handleThemeTagToggle(tag.name)}
                    className={cn(
                      'rounded-full bg-muted/70 px-2.5 py-1 text-xs transition-colors hover:bg-primary/14',
                      selectedThemeTag === tag.name
                        ? 'bg-primary/12 font-semibold text-primary'
                        : 'text-muted-foreground',
                    )}
                  >
                    {tag.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </aside>

        <section className="min-w-0 flex-1 pb-16 lg:pl-5">
          <div className="mb-6 rounded-2xl border border-border/60 bg-card p-4 shadow-sm sm:p-5">
            <form onSubmit={handleSearchSubmit}>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <label className="group flex min-h-11 flex-1 items-center gap-3 rounded-xl border border-border/70 bg-background/70 px-3.5 transition-colors focus-within:border-primary focus-within:bg-background">
                  <Search className="h-4 w-4 text-muted-foreground transition-colors group-focus-within:text-primary" />
                  <input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    aria-label="搜索游戏名、包名、题材或地区"
                    className="h-full flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                    placeholder="搜索游戏名、包名、题材或地区，例如：Limbus、国际服、射击游戏"
                  />
                  {searchInput ? (
                    <button
                      type="button"
                      data-acbox-action="app_library_search_clear"
                      data-acbox-label="清空搜索"
                      onClick={() => {
                        setSearchInput('');
                        setQueryKeyword('');
                      }}
                      className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label="清空搜索"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : null}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    data-acbox-action="app_library_search_submit"
                    data-acbox-label="搜索游戏库"
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#005e9f] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    搜索
                  </button>
                  <button
                    type="button"
                    data-acbox-action="app_library_sort_toggle"
                    data-acbox-label={getSortLabel(sortMode)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border/70 bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                    onClick={() =>
                      setSortMode((prev) =>
                        prev === 'latest' ? 'rating' : prev === 'rating' ? 'name' : 'latest',
                      )
                    }
                  >
                    排序：{getSortLabel(sortMode)}
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </button>
                  <button
                    type="button"
                    data-acbox-action="app_library_high_score_toggle"
                    data-acbox-label={onlyHighScore ? '关闭只看高分' : '开启只看高分'}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors',
                      onlyHighScore
                        ? 'border-[#b71211] bg-[#b71211] text-white hover:opacity-90'
                        : 'border-border/70 bg-background text-foreground hover:bg-muted',
                    )}
                    onClick={() => setOnlyHighScore((prev) => !prev)}
                  >
                    <ListFilter className="h-4 w-4" />
                    只看高分
                  </button>
                  <button
                    type="button"
                    aria-expanded={showAdvancedFilters}
                    onClick={() => setShowAdvancedFilters((prev) => !prev)}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors',
                      showAdvancedFilters || activeFacetCount > 0
                        ? 'border-primary/40 bg-primary/10 text-primary'
                        : 'border-border/70 bg-background text-foreground hover:bg-muted',
                    )}
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    更多筛选
                    {activeFacetCount > 0 ? (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-none text-white">
                        {activeFacetCount}
                      </span>
                    ) : null}
                    {showAdvancedFilters ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">快速浏览</span>
                <button
                  type="button"
                  data-acbox-action="app_library_quick_browse"
                  data-acbox-label="综合推荐"
                  onClick={() => {
                    setSearchInput('');
                    setQueryKeyword('');
                  }}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    aggregatedBrowseActive
                      ? 'bg-[#005e9f] text-white'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  综合推荐
                </button>
                {GAME_LIBRARY_BROWSE_QUERIES.map((query) => (
                  <button
                    key={`browse-${query}`}
                    type="button"
                    data-acbox-action="app_library_quick_browse"
                    data-acbox-label={query}
                    onClick={() => {
                      setSearchInput(query);
                      setQueryKeyword(query);
                    }}
                    className={cn(
                      'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                      queryKeyword.trim() === query
                        ? 'bg-[#b71211] text-white'
                        : 'bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {query}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {resultScopeLabel} · 当前展示 {renderedGames.length} / {allGames.length} 款
              </p>
            </div>

            {hasActiveFilters ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                {onlyHighScore ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label="只看高分"
                    onClick={() => setOnlyHighScore(false)}
                    className="flex items-center gap-1.5 rounded-full bg-[#ffe8ab] px-3 py-1 text-xs font-bold text-[#7a6000]"
                  >
                    只看高分
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedCategoryName ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`分类：${selectedCategoryName}`}
                    onClick={() => handleCategorySelect('all')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    分类：{selectedCategoryName}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedThemeTag ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`题材：${selectedThemeTag}`}
                    onClick={() => setSelectedThemeTag('')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    题材：{selectedThemeTag}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedRegion !== 'all' ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`地区：${selectedRegion}`}
                    onClick={() => setSelectedRegion('all')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    地区：{selectedRegion}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedDeviceName ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`平台：${selectedDeviceName}`}
                    onClick={() => setSelectedDevice('all')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    平台：{selectedDeviceName}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {ratingFilter !== 'all' ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`评分：${selectedRatingLabel}`}
                    onClick={() => setRatingFilter('all')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    评分：{selectedRatingLabel}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                {updateWindow !== 'all' ? (
                  <button
                    type="button"
                    data-acbox-action="app_library_filter_chip_remove"
                    data-acbox-label={`更新时间：${selectedUpdateLabel}`}
                    onClick={() => setUpdateWindow('all')}
                    className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground"
                  >
                    更新时间：{selectedUpdateLabel}
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
                <button
                  type="button"
                  data-acbox-action="app_library_filter_reset"
                  data-acbox-label="重置筛选"
                  onClick={resetAllFilters}
                  className="ml-auto rounded-full border border-border/70 px-3 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  重置筛选
                </button>
              </div>
            ) : null}

            {showAdvancedFilters ? (
              <div className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="space-y-3">
                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">分类</div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-acbox-action="app_library_filter_category"
                          data-acbox-label="全部"
                          onClick={() => handleCategorySelect('all')}
                          className={cn(
                            'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                            selectedCategory === 'all'
                              ? 'bg-[#005e9f] text-white'
                              : 'bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          全部
                        </button>
                        {categories.slice(0, 10).map((category) => (
                          <button
                            key={`category-chip-${category.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_category"
                            data-acbox-label={category.name}
                            onClick={() => handleCategorySelect(category.name)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              selectedCategory === category.name
                                ? 'bg-[#005e9f] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {category.name}
                            <span className="ml-1 text-[10px] opacity-70">{category.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">题材</div>
                      <div className="flex flex-wrap gap-2">
                        {themeTags.map((tag) => (
                          <button
                            key={`theme-chip-${tag.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_theme"
                            data-acbox-label={tag.name}
                            onClick={() => handleThemeTagToggle(tag.name)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              selectedThemeTag === tag.name
                                ? 'bg-[#b71211] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {tag.name}
                            <span className="ml-1 text-[10px] opacity-70">{tag.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">地区</div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-acbox-action="app_library_filter_region"
                          data-acbox-label="全部地区"
                          onClick={() => setSelectedRegion('all')}
                          className={cn(
                            'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                            selectedRegion === 'all'
                              ? 'bg-[#005e9f] text-white'
                              : 'bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          全部地区
                        </button>
                        {regionOptions.map((region) => (
                          <button
                            key={`region-chip-${region.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_region"
                            data-acbox-label={region.name}
                            onClick={() => setSelectedRegion(region.name)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              selectedRegion === region.name
                                ? 'bg-[#005e9f] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {region.name}
                            <span className="ml-1 text-[10px] opacity-70">{region.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">平台</div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-acbox-action="app_library_filter_device"
                          data-acbox-label="全平台"
                          onClick={() => setSelectedDevice('all')}
                          className={cn(
                            'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                            selectedDevice === 'all'
                              ? 'bg-[#005e9f] text-white'
                              : 'bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          全平台
                        </button>
                        {deviceOptions.map((device) => (
                          <button
                            key={`device-chip-${device.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_device"
                            data-acbox-label={device.name}
                            onClick={() => setSelectedDevice(device.id as DeviceFilter)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              selectedDevice === device.id
                                ? 'bg-[#005e9f] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {device.name}
                            <span className="ml-1 text-[10px] opacity-70">{device.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">评分</div>
                      <div className="flex flex-wrap gap-2">
                        {RATING_FILTER_OPTIONS.map((option) => (
                          <button
                            key={`rating-chip-${option.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_rating"
                            data-acbox-label={option.label}
                            onClick={() => setRatingFilter(option.id)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              ratingFilter === option.id
                                ? 'bg-[#005e9f] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-muted-foreground">更新时间</div>
                      <div className="flex flex-wrap gap-2">
                        {UPDATE_WINDOW_OPTIONS.map((option) => (
                          <button
                            key={`update-chip-${option.id}`}
                            type="button"
                            data-acbox-action="app_library_filter_update_window"
                            data-acbox-label={option.label}
                            onClick={() => setUpdateWindow(option.id)}
                            className={cn(
                              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                              updateWindow === option.id
                                ? 'bg-[#005e9f] text-white'
                                : 'bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {isLoading ? (
            <div className="mb-6 rounded-xl border border-blue-200/70 bg-blue-50/80 px-4 py-2.5 text-sm text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
              <div className="flex items-center gap-2">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                <span>
                  正在请求第 {currentPage} 页（第 {loadingAttempt}/{GAME_LIST_RETRY_ATTEMPTS} 次尝试）
                </span>
              </div>
            </div>
          ) : null}

          {!isLoading && loadError ? (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <span>{loadError}</span>
              <button
                type="button"
                data-acbox-action="app_library_reload"
                data-acbox-label="重新加载游戏库"
                onClick={() => setReloadToken((prev) => prev + 1)}
                className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-200 dark:bg-amber-900/60 dark:text-amber-200"
              >
                重新加载
              </button>
            </div>
          ) : null}

          {isEmpty ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-6 py-12 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-card shadow-sm">
                <Search className="h-6 w-6 text-muted-foreground" />
              </div>
              <h3 className="mt-5 text-lg font-bold text-foreground">当前筛选下没有结果</h3>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                已应用的筛选条件比较严格，先清空筛选或搜索词，再继续加载更丰富的游戏库内容。
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  data-acbox-action="app_library_restore_default"
                  data-acbox-label="恢复默认浏览"
                  onClick={() => {
                    resetAllFilters();
                    setSearchInput('');
                    setQueryKeyword('');
                  }}
                  className="rounded-full bg-[#005e9f] px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                >
                  恢复默认浏览
                </button>
                <button
                  type="button"
                  data-acbox-action="app_library_filter_reset"
                  data-acbox-label="仅清空筛选"
                  onClick={resetAllFilters}
                  className="rounded-full border border-border bg-card px-5 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  仅清空筛选
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {renderedGames.map((game) => (
                <LibraryGameCard key={game.id} game={game} />
              ))}

              {Array.from({ length: placeholderCount }).map((_, index) => (
                <div key={`placeholder-${index}`} className="flex flex-col gap-3 opacity-80">
                  <div className="aspect-video animate-pulse rounded-xl bg-muted" />
                  <div className="mt-2 h-5 w-3/4 rounded bg-muted" />
                </div>
              ))}
            </div>
          )}

          <div className="mt-10 flex flex-col items-center gap-3">
            <button
              type="button"
              data-acbox-action="app_library_load_more"
              data-acbox-label="查看更多精彩游戏"
              onClick={() => {
                if (isLoading || isLoadingMore || !hasMore) return;
                void fetchGamePage(currentPage + 1, { append: true });
              }}
              disabled={isLoading || isLoadingMore || !hasMore}
              className={cn(
                'group rounded-full border border-border/70 bg-card px-6 py-2 text-sm font-semibold text-foreground shadow-sm transition-colors',
                !isLoading && !isLoadingMore && hasMore
                  ? 'hover:border-primary/40 hover:text-primary'
                  : 'cursor-not-allowed opacity-50',
              )}
            >
              {isLoading ? '加载中...' : isLoadingMore ? '加载更多中...' : '查看更多精彩游戏'}
              <ChevronDown className="ml-2 inline-block h-4 w-4" />
            </button>
            <p className="text-xs text-muted-foreground">
              已载入 {allGames.length} 款候选 · 当前展示 {renderedGames.length} 款
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
