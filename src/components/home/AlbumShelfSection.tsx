import Image from 'next/image';
import Link from 'next/link';
import { LayoutGrid, Star } from 'lucide-react';

import { resolveGameName } from '@/lib/game-display-name';
import type { ApiGame } from '@/types';

const SHELF_MAX_GAMES = 16;

interface AlbumShelfSectionProps {
  title: string;
  subtitle?: string;
  games: ApiGame[];
  fallbackImage: string;
  viewAllHref?: string;
}

function getGameHref(game: ApiGame): string {
  const target = String(game.pkg || game._id || '').trim();
  if (!target) return '/app';
  return `/app/${encodeURIComponent(target)}`;
}

/**
 * Shelf 专辑：全宽紧凑网格，桌面 8 列 × 最多 2 排（16 个），不足按实数渲染不占位。
 */
export default function AlbumShelfSection({
  title,
  subtitle,
  games,
  fallbackImage,
  viewAllHref,
}: AlbumShelfSectionProps) {
  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            <LayoutGrid className="h-5 w-5 text-tone-blue" aria-hidden="true" />
            {title}
          </h3>
          {subtitle && (
            <p className="mt-1 text-sm text-[#595c5d] dark:text-[#9ca6b8]">{subtitle}</p>
          )}
        </div>
        {viewAllHref && (
          <Link href={viewAllHref} prefetch={false} className="shrink-0 text-sm font-bold text-[#005e9f] hover:underline">
            查看全部
            <span className="sr-only">{title}</span>
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8 lg:gap-3">
        {games.slice(0, SHELF_MAX_GAMES).map((game) => {
          const gameName = resolveGameName(game);
          const score = typeof game.star === 'number' ? game.star : Number(game.star || 0);
          const hasScore = Number.isFinite(score) && score > 0;
          const tag = String(game.tags?.[0] || '').trim();

          return (
            <article
              key={game._id}
              className="group relative flex h-full flex-col items-center rounded-2xl border border-border/60 bg-white p-2.5 shadow-sm transition-shadow hover:shadow-md dark:bg-[#111824]"
            >
              <div className="relative mb-2 h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[#eff1f2] dark:bg-[#223043]">
                <Image
                  src={game.icon || fallbackImage}
                  alt={gameName}
                  fill
                  className="object-cover"
                  sizes="64px"
                />
              </div>
              <h4 className="w-full truncate text-center text-xs font-semibold transition-colors group-hover:text-[#005e9f]">
                {gameName}
              </h4>
              <p className="mt-1 flex w-full items-center justify-center gap-1 truncate text-[11px] text-[#595c5d] dark:text-[#9ca6b8]">
                {hasScore ? (
                  <>
                    <Star className="h-3 w-3 shrink-0 fill-[#fdc003] text-[#fdc003]" aria-hidden="true" />
                    {score.toFixed(1)}
                  </>
                ) : (
                  <span>{tag || '新游'}</span>
                )}
              </p>
              <Link
                href={getGameHref(game)}
                prefetch={false}
                className="absolute inset-0 z-30 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                aria-label={`查看${gameName}详情`}
              >
                <span className="sr-only">查看{gameName}详情</span>
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
