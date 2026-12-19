import { normalizeText } from '@/lib/seo';
import type { ApiRecommendedGame, GameDetailData } from '@/types';

/**
 * 详情页「相似推荐」的归一逻辑（原在 src/app/app/[id]/page.tsx，2026-12-19 抽到独立模块，
 * 供详情页与下载落地页共用；行为与原定义逐字等价）。
 */

export const MAX_SERVER_RECOMMENDED_GAMES = 10;

export function isRecommendedGame(input: unknown): input is ApiRecommendedGame {
  if (!input || typeof input !== 'object') return false;
  const item = input as Partial<ApiRecommendedGame>;
  return Boolean(normalizeText(item.name) && normalizeText(item.pkg));
}

export function normalizeRecommendedGamesPayload(
  payload: unknown,
  currentGame: GameDetailData['app'],
  limit = MAX_SERVER_RECOMMENDED_GAMES,
): ApiRecommendedGame[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && 'data' in payload && Array.isArray(payload.data)
      ? payload.data
      : [];
  const currentId = normalizeText(currentGame._id);
  const currentPkg = normalizeText(currentGame.pkg).toLowerCase();
  const seenPackages = new Set<string>();
  const max =
    typeof limit === 'number' && Number.isFinite(limit) && limit >= 0
      ? Math.floor(limit)
      : MAX_SERVER_RECOMMENDED_GAMES;

  return list
    .filter(isRecommendedGame)
    .filter((item) => {
      const itemId = normalizeText(item._id);
      const itemPkg = normalizeText(item.pkg).toLowerCase();
      if (!itemPkg || itemId === currentId || itemPkg === currentPkg) return false;
      if (seenPackages.has(itemPkg)) return false;
      seenPackages.add(itemPkg);
      return true;
    })
    .slice(0, max);
}
