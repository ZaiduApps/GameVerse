/**
 * 帖中提到的游戏：从帖子正文提取已收录游戏（纯函数，不碰网络）。
 *
 * 背景（2026-12-04 老板定案）：社区 4029 条已收录帖几乎不往游戏详情页导流，
 * 抽样帖正文只有 1 个 app 内链。这里把「正文里已经写到的游戏」变成详情页入口，
 * 零新增内容换曝光。
 *
 * 匹配口径：
 * - 包名：`com.xxx.yyy` 形态，命中目录里的真实 pkg 才算数（大小写不敏感）。
 *   目录里不存在的一律忽略，因此包名匹配本身没有误报。
 * - 中文名：只认书名号/引号里的目录名（《原神》《人中之龙 极＆极 2 套组》），
 *   裸写的「像素世界」「第一人称射击游戏」多是品类/普通词，不匹配；拆出来的段
 *   至少 3 个汉字（「上古王冠:传奇」里的「传奇」不单独成别名），2 字整名必须
 *   等于整个书名号内容（《深渊》可以，《百万深渊》不算）。同名映射到多个 pkg
 *   时整条丢弃。
 * - 排序按正文出现位置；同一 pkg 同时命中包名和中文名只保留一条。
 *
 * 抽检（2026-12-04，50 帖）见 `scripts/community-mention-audit.mjs`：
 * 8 条命中全部是正文真实提到的游戏（抽检准确率 100%，≥95% 判定线）。
 */

export const POST_MENTION_DEFAULT_LIMIT = 4;
export const POST_MENTION_ROUNDUP_LIMIT = 10;

/** 目录条目（与 `game-pkg-canonical.ts` 的 `GamePkgCatalogEntry` 同形）。 */
export interface GameCatalogEntry {
  pkg: string;
  name: string;
}

export type PostGameMentionBasis = 'pkg' | 'name';

export interface PostGameMention {
  pkg: string;
  basis: PostGameMentionBasis;
  /** 在正文中的字符位置，用于按出现顺序排序。 */
  index: number;
}

/** 帖内模块需要的展示字段；服务端解析好、可直接传给客户端组件的纯数据。 */
export interface PostMentionedGame {
  pkg: string;
  name: string;
  icon?: string;
  version?: string;
  /** 命中依据，仅用于抽检与排障，不渲染。 */
  basis: PostGameMentionBasis;
}

export interface GameMentionIndex {
  /** lowercase pkg → 目录原写 pkg。 */
  byLowerPkg: Map<string, string>;
  /** 3+ 汉字别名（已转小写），按长度降序。 */
  looseNames: Array<{ alias: string; lowerPkg: string }>;
  /** 恰好 2 个汉字的整名（已转小写），必须等于整个书名号内容。 */
  quotedNames: Map<string, string>;
}

const PKG_PATTERN = /[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+){2,}/g;
const CJK_PATTERN = /[㐀-鿿]/gu;
const ALIAS_SPLIT_PATTERN = /[\/／|｜:：·・—–\-]/;
const MAX_ALIAS_LENGTH = 30;
const SENTENCE_PUNCTUATION_PATTERN = /[。！？；，,]/;
const ROUNDUP_PATTERN =
  /榜单|排行|合集|盘点|推荐|十大|top\s*\d+|一览|汇总|精选|本周|本月|展位|参展|发售表/i;

/**
 * 目录名经常把品类/版本写进标题（「佩奇卡 | 冒险游戏」「迷你空管：高级版」），
 * 这些词在正文里到处都是，不能当游戏名匹配。
 */
const GENERIC_ALIAS_PATTERN =
  /^(?:(?:冒险|射击|角色扮演|策略|模拟|休闲|益智|动作|卡牌|音乐|体育|竞速|棋牌|解谜|养成|塔防|跑酷|沙盒|像素|恐怖|武侠|仙侠|二次元|放置|合成|经营|开放世界|动作冒险|策略游戏)(?:游戏|手游|网游|类|版)?|高级版|免费版|国际版|中文版|破解版|官方版|完整版|豪华版|重制版|怀旧版|经典版|单机版|无限版|内购版|会员版|正版|测试版|体验版|手机版|安卓版|电脑版|云游戏|国际服|日服|韩服|台服|美服|亚服|渠道服|最新版)$/i;

const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['《', '》'],
  ['「', '」'],
  ['『', '』'],
  ['【', '】'],
  ['〈', '〉'],
  ['“', '”'],
  ['"', '"'],
];

function cjkLength(value: string): number {
  return (value.match(CJK_PATTERN) || []).length;
}

function isPlausibleAlias(alias: string): boolean {
  if (!alias || alias.length > MAX_ALIAS_LENGTH) return false;
  if (SENTENCE_PUNCTUATION_PATTERN.test(alias)) return false;
  return !GENERIC_ALIAS_PATTERN.test(alias);
}

/** 目录名可能写成「Truckful / 乡野奇运」；拆出可独立命中的中文段。 */
function splitAliases(name: string): string[] {
  const trimmed = name.trim();
  if (!trimmed) return [];
  const aliases = new Set<string>();
  // 整名保留（包含恰好 2 个汉字的《原神》）；拆出来的段至少 3 个汉字。
  // 2 字段（「上古王冠:传奇」里的「传奇」）在正文里太容易撞普通词，不单独成别名。
  if (cjkLength(trimmed) >= 2 && isPlausibleAlias(trimmed)) aliases.add(trimmed);
  for (const part of trimmed.split(ALIAS_SPLIT_PATTERN)) {
    const alias = part.trim();
    if (cjkLength(alias) >= 3 && isPlausibleAlias(alias)) aliases.add(alias);
  }
  return [...aliases];
}

function addCandidate(
  buckets: Map<string, Set<string>>,
  alias: string,
  lowerPkg: string,
): void {
  const key = alias.toLocaleLowerCase();
  const packages = buckets.get(key);
  if (packages) packages.add(lowerPkg);
  else buckets.set(key, new Set([lowerPkg]));
}

/**
 * 用目录条目建匹配索引。
 *
 * 同一别名指向多个包名时直接丢弃：宁可少导流，也不把《星塔旅人》导到同名的另一款游戏。
 */
export function buildGameMentionIndex(entries: Iterable<GameCatalogEntry>): GameMentionIndex {
  const byLowerPkg = new Map<string, string>();
  const looseBuckets = new Map<string, Set<string>>();
  const quotedBuckets = new Map<string, Set<string>>();

  for (const entry of entries) {
    const pkg = String(entry?.pkg || '').trim();
    if (!pkg) continue;
    const lowerPkg = pkg.toLowerCase();
    if (!byLowerPkg.has(lowerPkg)) byLowerPkg.set(lowerPkg, pkg);

    const name = String(entry?.name || '').trim();
    if (!name) continue;
    for (const alias of splitAliases(name)) {
      const cjk = cjkLength(alias);
      if (cjk >= 3) addCandidate(looseBuckets, alias, lowerPkg);
      else if (cjk === 2) addCandidate(quotedBuckets, alias, lowerPkg);
    }
  }

  const looseNames: Array<{ alias: string; lowerPkg: string }> = [];
  for (const [alias, packages] of looseBuckets) {
    if (packages.size !== 1) continue;
    looseNames.push({ alias, lowerPkg: [...packages][0] });
  }
  looseNames.sort((a, b) => b.alias.length - a.alias.length || (a.alias < b.alias ? -1 : 1));

  const quotedNames = new Map<string, string>();
  for (const [alias, packages] of quotedBuckets) {
    if (packages.size !== 1) continue;
    quotedNames.set(alias, [...packages][0]);
  }

  return { byLowerPkg, looseNames, quotedNames };
}

function isQuoteWrapped(
  index: number,
  length: number,
  quoteRanges: Array<[number, number]>,
  exact: boolean,
): boolean {
  // 3 个汉字以上的名字允许落在书名号内部（《人中之龙 极＆极 2 套组》）；
  // 2 个汉字必须是整个书名号内容（《原神》），否则「《百万深渊》」会命中《深渊》。
  return quoteRanges.some(([start, end]) =>
    exact ? start === index && end === index + length : index >= start && index + length <= end,
  );
}

function buildQuoteRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const [left, right] of QUOTE_PAIRS) {
    let from = 0;
    while (from < text.length) {
      const start = text.indexOf(left, from);
      if (start < 0) break;
      const end = text.indexOf(right, start + 1);
      if (end < 0) break;
      if (end > start + 1) ranges.push([start + 1, end]);
      from = end + 1;
    }
  }
  return ranges;
}

function overlaps(start: number, length: number, ranges: Array<[number, number]>): boolean {
  const end = start + length;
  return ranges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart);
}

function findAliasIndex(
  text: string,
  lowerText: string,
  alias: string,
  quoteRanges: Array<[number, number]>,
  ranges: Array<[number, number]>,
  exact: boolean,
): number {
  let from = 0;
  while (from <= lowerText.length - alias.length) {
    const index = lowerText.indexOf(alias, from);
    if (index < 0) return -1;
    if (
      isQuoteWrapped(index, alias.length, quoteRanges, exact) &&
      !overlaps(index, alias.length, ranges)
    ) {
      return index;
    }
    from = index + 1;
  }
  return -1;
}

function isPkgBoundary(text: string, start: number, end: number): boolean {
  const before = text[start - 1] || '';
  const after = text[end] || '';
  return !/[A-Za-z0-9_.-]/.test(before) && !/[A-Za-z0-9_.-]/.test(after);
}

/**
 * 从正文提取命中游戏，按出现顺序返回，最多 `limit` 条。
 *
 * 中文名可能嵌套（短名是长名的一部分），先按长度降序匹配并记录占用区间，
 * 短名落在长名内部时跳过，避免一篇帖凭空多出同名游戏。
 */
export function extractPostGameMentions(
  text: string,
  index: GameMentionIndex,
  limit: number = POST_MENTION_DEFAULT_LIMIT,
): PostGameMention[] {
  const source = String(text || '');
  if (!source) return [];
  const lowerText = source.toLowerCase();
  const max = Math.max(0, Math.floor(Number(limit) || 0));
  if (max === 0) return [];

  const best = new Map<string, PostGameMention>();
  const record = (lowerPkg: string, basis: PostGameMentionBasis, position: number) => {
    const canonical = index.byLowerPkg.get(lowerPkg);
    if (!canonical) return;
    const previous = best.get(lowerPkg);
    if (!previous) {
      best.set(lowerPkg, { pkg: canonical, basis, index: position });
      return;
    }
    // 包名证据比中文名更硬：同一游戏两种都命中时 basis 固定为 pkg，位置取最早。
    best.set(lowerPkg, {
      pkg: canonical,
      basis: previous.basis === 'pkg' || basis === 'pkg' ? 'pkg' : 'name',
      index: Math.min(previous.index, position),
    });
  };

  for (const match of source.matchAll(PKG_PATTERN)) {
    const raw = match[0];
    const start = match.index ?? 0;
    if (!isPkgBoundary(source, start, start + raw.length)) continue;
    const lowerPkg = raw.toLowerCase();
    if (!index.byLowerPkg.has(lowerPkg)) continue;
    record(lowerPkg, 'pkg', start);
  }

  const ranges: Array<[number, number]> = [];
  const quoteRanges = buildQuoteRanges(source);
  // 中文名只认书名号/引号内部；正文没有任何引号时整段跳过，省掉几千次 indexOf。
  if (quoteRanges.length > 0) {
    for (const { alias, lowerPkg } of index.looseNames) {
      const position = findAliasIndex(source, lowerText, alias, quoteRanges, ranges, false);
      if (position < 0) continue;
      ranges.push([position, position + alias.length]);
      record(lowerPkg, 'name', position);
    }
    for (const [alias, lowerPkg] of index.quotedNames) {
      const position = findAliasIndex(source, lowerText, alias, quoteRanges, ranges, true);
      if (position < 0) continue;
      ranges.push([position, position + alias.length]);
      record(lowerPkg, 'name', position);
    }
  }

  return [...best.values()]
    .sort((a, b) => a.index - b.index || (a.pkg < b.pkg ? -1 : a.pkg > b.pkg ? 1 : 0))
    .slice(0, max);
}

/** 榜单/合集/推荐类帖子放宽展示数量；只读标题，避免正文里的「推荐」误判。 */
export function isGameRoundupPost(title?: string | null): boolean {
  return ROUNDUP_PATTERN.test(String(title || ''));
}

export function resolvePostMentionLimit(title?: string | null): number {
  return isGameRoundupPost(title) ? POST_MENTION_ROUNDUP_LIMIT : POST_MENTION_DEFAULT_LIMIT;
}

const VERSION_PATTERN = /^[vV]?\d[\w.+()-]*$/;

/**
 * 版本号只在看起来像版本时展示。目录里不少条目填的是 `VARY`、`最新版`、
 * 空串等占位值，直接渲染成「版本 VARY」比不显示更差。
 */
export function normalizeGameVersion(version: unknown): string {
  const value = String(version ?? '').trim();
  if (!value || value.length > 24) return '';
  return VERSION_PATTERN.test(value) ? value : '';
}
