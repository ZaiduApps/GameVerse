'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Star } from 'lucide-react';

import CardDownloadCta from '@/components/card-download-cta';
import { resolveGameName } from '@/lib/game-display-name';
import { resolveDisplayVersion } from '@/lib/game-version';
import type { HomeRecentGame } from '@/lib/home-client-payload';

const PAGE_SIZE_DESKTOP = 6;
const PAGE_SIZE_MOBILE = 4;

function formatDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = Date.now() - d.getTime();
  if (diffMs <= 0) return formatDate(dateStr);

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diffMs < hour) return `${Math.max(1, Math.floor(diffMs / minute))}分钟前`;
  if (diffMs < day) return `${Math.floor(diffMs / hour)}小时前`;
  if (diffMs < 7 * day) return `${Math.floor(diffMs / day)}天前`;
  return formatDate(dateStr);
}

function formatBytes(value?: number | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const fixed = size >= 100 || unitIndex === 0 ? 0 : 1;
  return `${size.toFixed(fixed)} ${units[unitIndex]}`;
}

interface RecentUpdatesSectionProps {
  title: string;
  games: HomeRecentGame[];
  fallbackImage: string;
  viewAllHref?: string;
  viewAllText?: string;
}

function getGameHref(game: HomeRecentGame): string {
  const target = String(game.pkg || game._id || '').trim();
  if (!target) return '/app';
  return `/app/${encodeURIComponent(target)}`;
}

export default function RecentUpdatesSection({
  title,
  games,
  fallbackImage,
  viewAllHref,
  viewAllText = '查看全部',
}: RecentUpdatesSectionProps) {
  const [desktopPage, setDesktopPage] = useState(0);
  const [mobilePage, setMobilePage] = useState(0);

  const desktopTotalPages = Math.max(1, Math.ceil(games.length / PAGE_SIZE_DESKTOP));
  const mobileTotalPages = Math.max(1, Math.ceil(games.length / PAGE_SIZE_MOBILE));

  const desktopVisible = useMemo(() => {
    const start = desktopPage * PAGE_SIZE_DESKTOP;
    return games.slice(start, start + PAGE_SIZE_DESKTOP);
  }, [desktopPage, games]);

  const mobileVisible = useMemo(() => {
    const start = mobilePage * PAGE_SIZE_MOBILE;
    return games.slice(start, start + PAGE_SIZE_MOBILE);
  }, [mobilePage, games]);
  const initialPrefetchHrefs = useMemo(
    () => new Set(games.slice(0, PAGE_SIZE_MOBILE).map(getGameHref)),
    [games],
  );

  const toPrevPage = () => {
    setDesktopPage((prev) => (prev - 1 + desktopTotalPages) % desktopTotalPages);
    setMobilePage((prev) => (prev - 1 + mobileTotalPages) % mobileTotalPages);
  };

  const toNextPage = () => {
    setDesktopPage((prev) => (prev + 1) % desktopTotalPages);
    setMobilePage((prev) => (prev + 1) % mobileTotalPages);
  };

  const renderCards = (items: HomeRecentGame[]) => (
    items.map((game) => {
      const version = resolveDisplayVersion(game.version);
      const updateTime = formatRelativeTime(game.latest_at);
      const region = String(game.metadata?.region || '').trim();
      const fileSize = String(game.file_size_text || '').trim() || formatBytes(game.file_size);
      const downloadCount = String(game.download_count_show || '').trim();
      const summary = String(game.summary || '').trim();

      const metaText =
        [
          region,
          version ? `v${version}` : '',
          updateTime,
          fileSize,
          downloadCount ? `${downloadCount} 下载` : '',
        ]
          .filter(Boolean)
          .join(' · ') || '近期更新';

      return (
        <article
          key={game._id}
          className="group relative flex items-center gap-3 px-1 py-2 transition-colors hover:bg-[rgba(0,0,0,0.035)] dark:hover:bg-[#162132]"
        >
          <div className="relative h-11 w-11 flex-shrink-0 overflow-hidden rounded-xl bg-[#dadddf] dark:bg-[#1a2433]">
            <Image src={game.icon || fallbackImage} alt={resolveGameName(game)} fill className="object-cover" sizes="44px" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-sm font-semibold dark:text-[#edf2fb]">{resolveGameName(game)}</p>
              {typeof game.star === 'number' && game.star > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#595c5d] dark:text-[#9ca6b8]">
                  <Star className="h-3 w-3 fill-[#fdc003] text-[#fdc003]" aria-hidden="true" />
                  {game.star.toFixed(1)}
                </span>
              )}
            </div>
            <p className="mt-0.5 line-clamp-1 text-[11px] text-[#595c5d] dark:text-[#9ca6b8]">{summary || game.tags?.[0] || '近期更新'}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#8a8d8f] dark:text-[#7c8798]">{metaText}</p>
          </div>
          <CardDownloadCta pkg={game.pkg} className="relative z-40 hidden px-2.5 py-1 sm:inline-flex" />
          <Link
            href={getGameHref(game)}
            {...(!initialPrefetchHrefs.has(getGameHref(game)) ? { prefetch: false } : {})}
            className="absolute inset-0 z-30 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
            aria-label={`查看${resolveGameName(game)}更新详情`}
          >
            <span className="sr-only">查看{resolveGameName(game)}更新详情</span>
          </Link>
        </article>
      );
    })
  );

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="text-xl font-semibold tracking-tight dark:text-[#edf2fb]">{title || '最近更新'}</h3>
          {viewAllHref ? (
            <Link
              href={viewAllHref}
              prefetch={false}
              className="text-sm font-bold text-[#005e9f] hover:underline"
              aria-label={`${viewAllText}${title || '最近更新'}`}
            >
              {viewAllText}
              <span className="sr-only">{title || '最近更新'}</span>
            </Link>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toPrevPage}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#eff1f2] text-[#595c5d] transition-colors hover:bg-[#e0e3e4] dark:bg-[#223043] dark:text-[#9ca6b8] dark:hover:bg-[#2a3b52]"
            aria-label="上一页"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toNextPage}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#eff1f2] text-[#595c5d] transition-colors hover:bg-[#e0e3e4] dark:bg-[#223043] dark:text-[#9ca6b8] dark:hover:bg-[#2a3b52]"
            aria-label="下一页"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-y-1 sm:hidden">{renderCards(mobileVisible)}</div>
      <div className="hidden grid-cols-1 gap-x-4 gap-y-2 sm:grid sm:grid-cols-2 lg:grid-cols-3">
        {renderCards(desktopVisible)}
      </div>
    </section>
  );
}
