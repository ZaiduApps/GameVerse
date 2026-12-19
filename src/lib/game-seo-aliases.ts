import type { GameDetailData } from '@/types';

// GameSeoContent 类型尚未声明 aliases，但后台写入与快照都会原样下发该字段。
// 数据侧存在两代来源：seo.aliases（人工/后台写入）与 metadata.chs|cht|en（采集时
// 抓到的多语言名称）。后者在中文游戏上就是用户实际搜索的别名，这里合并兜底，
// 避免「有中文名但标题里看不到」的情况。
export function readGameSeoAliases(game: GameDetailData['app']): string[] | null {
  const stored = (
    game.seo as (typeof game.seo & { aliases?: string[] | null }) | undefined
  )?.aliases;
  const candidates: string[] = Array.isArray(stored) ? [...stored] : [];
  const metadata = game.metadata as
    | { chs?: unknown; cht?: unknown; en?: unknown }
    | undefined;
  for (const value of [metadata?.chs, metadata?.cht, metadata?.en]) {
    if (typeof value === 'string') candidates.push(value);
  }
  const aliases = candidates
    .map((value) =>
      value
        .replace(/\s*[(（][A-Za-z0-9 .,:'"&!\-]+[)）]\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((value) => value && value !== (game.name || '').trim());
  const unique = [...new Set(aliases)];
  return unique.length ? unique : null;
}
