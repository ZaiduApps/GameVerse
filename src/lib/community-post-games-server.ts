/**
 * 帖中提到的游戏：服务端取数（目录索引 + 单游戏卡片）。
 *
 * 目录复用 `game-pkg-canonical` 已经在抓的 `/seo/sitemap/games`（不新增数据源），
 * 单游戏卡片复用详情页的 `/game/details` 与同一套缓存标签。
 * 任何一步失败都只让模块隐藏，不阻塞帖子正文与评论渲染。
 */

import { trackedApiFetch } from '@/lib/api';
import { resolveGameName } from '@/lib/game-display-name';
import { gamePageCacheTag } from '@/lib/game-page-cache';
import {
  getDefaultGamePkgIndex,
  type GamePkgIndex,
} from '@/lib/game-pkg-canonical';
import {
  buildGameMentionIndex,
  extractPostGameMentions,
  normalizeGameVersion,
  resolvePostMentionLimit,
  type GameMentionIndex,
  type PostMentionedGame,
} from '@/lib/community-post-games';

const GAME_CARD_REVALIDATE_SECONDS = 900;
const GAME_CARD_TIMEOUT_MS = 4000;
const LOG_PREFIX = '[community-post-games]';

export type { PostMentionedGame } from '@/lib/community-post-games';

interface GameCardSource {
  pkg?: unknown;
  name?: unknown;
  icon?: unknown;
  version?: unknown;
  metadata?: { chs?: unknown; cht?: unknown; en?: unknown } | null;
}

// 目录索引对象每次 TTL 到期会整体替换；用 WeakMap 跟着生命周期复用匹配索引。
const mentionIndexCache = new WeakMap<GamePkgIndex, GameMentionIndex>();

function getMentionIndex(index: GamePkgIndex): GameMentionIndex {
  const cached = mentionIndexCache.get(index);
  if (cached) return cached;
  const built = buildGameMentionIndex(index.entries);
  mentionIndexCache.set(index, built);
  return built;
}

async function fetchGameCard(pkg: string): Promise<PostMentionedGame | null> {
  try {
    const response = await trackedApiFetch(
      `/game/details?param=${encodeURIComponent(pkg)}`,
      {
        cache: 'force-cache',
        next: {
          revalidate: GAME_CARD_REVALIDATE_SECONDS,
          tags: [gamePageCacheTag(pkg)],
        },
        timeoutMs: GAME_CARD_TIMEOUT_MS,
        logKey: 'community-post-game-card',
      },
    );
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    const app = (payload?.data?.app || null) as GameCardSource | null;
    const resolvedPkg = String(app?.pkg || pkg).trim();
    if (!app || !resolvedPkg) return null;

    const name = resolveGameName(app as Parameters<typeof resolveGameName>[0]);
    if (!name) return null;
    const icon = String(app.icon || '').trim();
    const version = normalizeGameVersion(app.version);

    return {
      pkg: resolvedPkg,
      name,
      ...(icon ? { icon } : {}),
      ...(version ? { version } : {}),
      basis: 'pkg',
    };
  } catch (error) {
    console.warn(`${LOG_PREFIX} 单游戏卡片取数失败，跳过`, {
      pkg,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * 返回正文中提到的已收录游戏（最多 4 个，榜单类 10 个），按出现顺序。
 *
 * 目录或详情接口不可用时返回空数组：帖子页不因可选模块失败而报错。
 */
export async function getPostMentionedGames(input: {
  title?: string | null;
  content?: string | null;
}): Promise<PostMentionedGame[]> {
  const content = String(input.content || '');
  if (!content.trim()) return [];

  const index = await getDefaultGamePkgIndex().catch(() => null);
  if (!index || index.entries.length === 0) return [];

  const mentionIndex = getMentionIndex(index);
  const matches = extractPostGameMentions(
    content,
    mentionIndex,
    resolvePostMentionLimit(input.title),
  );
  if (matches.length === 0) return [];

  const cards = await Promise.all(matches.map((match) => fetchGameCard(match.pkg)));
  const mentioned: PostMentionedGame[] = [];
  const seen = new Set<string>();
  cards.forEach((card, position) => {
    if (!card) return;
    const key = card.pkg.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    mentioned.push({ ...card, basis: matches[position].basis });
  });
  return mentioned;
}
