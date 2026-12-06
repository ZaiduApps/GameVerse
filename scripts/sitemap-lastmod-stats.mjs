#!/usr/bin/env node
/**
 * sitemap lastmod 分布统计（只读）。
 *
 * 用法：
 *   node scripts/sitemap-lastmod-stats.mjs <本地文件.xml|https://站点/sitemap.xml> [...]
 *
 * 输出（列顺序固定，供派发单 before/after 对比直接 diff）：
 *   - 每份 sitemap 与合计的 总条数 / 未来日期条数 / 最近 30 天条数 / 缺 lastmod 条数
 *   - 全部有效 lastmod 的按月分布（UTC，含未来日期）
 *
 * 输入可以是 sitemapindex：会递归展开其中的 `<sitemap><loc>` 子文件（仅支持 http(s) 子地址，
 * 重复/成环的子地址按 visited 去重）。纯只读，不发写请求；只用 node 原生模块，不引依赖。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RECENT_WINDOW_DAYS = 30;

const DAY_MS = 86_400_000;
const DEFAULT_TIMEOUT_MS = 30_000;

function decodeXmlEntities(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * 解析一份 sitemap XML。只关心 `<loc>` 与 `<lastmod>`，不建 DOM。
 * @returns {{kind: 'index'|'urlset', entries: Array<{loc: string, lastmod: string|null}>, childLocs: string[]}}
 */
export function parseSitemapXml(xml) {
  const text = String(xml || '');
  const isIndex = /<sitemapindex[\s>]/.test(text);
  const readLoc = (block) => {
    const match = /<loc>\s*([\s\S]*?)\s*<\/loc>/.exec(block);
    return match ? decodeXmlEntities(match[1].trim()) : null;
  };

  if (isIndex) {
    const childLocs = [];
    for (const match of text.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/g)) {
      const loc = readLoc(match[1]);
      if (loc) childLocs.push(loc);
    }
    return { kind: 'index', entries: [], childLocs };
  }

  const entries = [];
  for (const match of text.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = match[1];
    const loc = readLoc(block);
    if (!loc) continue;
    const lastmodMatch = /<lastmod>\s*([\s\S]*?)\s*<\/lastmod>/.exec(block);
    entries.push({ loc, lastmod: lastmodMatch ? lastmodMatch[1].trim() : null });
  }
  return { kind: 'urlset', entries, childLocs: [] };
}

/**
 * 统计一份 sitemap XML 的 lastmod 分布。
 *
 * 口径：
 *   - future：lastmod > now（时钟偏差/数据错误都会落在这里）
 *   - recent：now - recentDays 天 <= lastmod <= now（未来日期不重复计入最近 30 天）
 *   - missing：没有 `<lastmod>`；unparseable 的日期也计入 missing，并单独记在 invalid
 *   - monthly：全部可解析日期按 UTC `YYYY-MM` 分组（含未来）
 *
 * @param {string} xml
 * @param {{now?: number|string|Date, recentDays?: number}} [options] `now` 可注入，供单测固定时钟
 */
export function computeSitemapStats(xml, options = {}) {
  const parsed = parseSitemapXml(xml);
  const requestedNow = Number(new Date(options.now ?? Date.now()));
  // 注入值不可解析时退回当前时间：统计工具宁可报「以现在为准」，也不能把全部条目误判成历史。
  const nowMs = Number.isNaN(requestedNow) ? Date.now() : requestedNow;
  const recentDays = Number.isFinite(Number(options.recentDays)) && Number(options.recentDays) > 0
    ? Number(options.recentDays)
    : RECENT_WINDOW_DAYS;
  const windowMs = recentDays * DAY_MS;

  const stats = {
    total: parsed.entries.length,
    future: 0,
    recent: 0,
    missing: 0,
    invalid: 0,
    monthly: [],
  };
  const monthCounts = new Map();

  for (const entry of parsed.entries) {
    if (!entry.lastmod) {
      stats.missing += 1;
      continue;
    }
    const ms = Date.parse(entry.lastmod);
    if (Number.isNaN(ms)) {
      stats.missing += 1;
      stats.invalid += 1;
      continue;
    }
    const month = new Date(ms).toISOString().slice(0, 7);
    monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
    if (ms > nowMs) stats.future += 1;
    else if (ms >= nowMs - windowMs) stats.recent += 1;
  }

  stats.monthly = [...monthCounts.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([month, count]) => ({ month, count }));
  return stats;
}

function padRight(value, width) {
  return String(value).padEnd(width);
}

function padLeft(value, width) {
  return String(value).padStart(width);
}

/**
 * 渲染固定列宽的统计表（含合计行与按月分布）。
 * @param {Array<{label: string, stats: ReturnType<typeof computeSitemapStats>}>} rows
 * @param {{recentDays?: number, title?: string}} [options]
 */
export function formatStatsReport(rows, options = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const recentDays = options.recentDays ?? RECENT_WINDOW_DAYS;
  const labelWidth = Math.max(5, 'input'.length, ...list.map((row) => String(row.label).length), 'TOTAL'.length);
  const sum = (field) => list.reduce((total, row) => total + row.stats[field], 0);
  const invalid = sum('invalid');

  const header = `${padRight('input', labelWidth)}  ${padLeft('total', 7)}  ${padLeft('future', 7)}  ${padLeft(`last${recentDays}d`, 7)}  ${padLeft('no-lastmod', 11)}`;
  const line = (label, values) => `${padRight(label, labelWidth)}  ${padLeft(values.total, 7)}  ${padLeft(values.future, 7)}  ${padLeft(values.recent, 7)}  ${padLeft(values.missing, 11)}`;

  const output = [];
  if (options.title) output.push(options.title);
  output.push(header);
  for (const row of list) output.push(line(row.label, row.stats));
  output.push(line('TOTAL', {
    total: sum('total'),
    future: sum('future'),
    recent: sum('recent'),
    missing: sum('missing'),
  }));
  if (invalid > 0) output.push(`warning: ${invalid} 条 lastmod 无法解析，已计入 no-lastmod`);

  const monthly = new Map();
  for (const row of list) {
    for (const item of row.stats.monthly) {
      monthly.set(item.month, (monthly.get(item.month) || 0) + item.count);
    }
  }
  output.push('');
  output.push('monthly distribution (UTC, includes future dates)');
  if (monthly.size === 0) {
    output.push('(no parseable lastmod)');
  } else {
    const months = [...monthly.keys()].sort();
    const width = Math.max(5, ...months.map((month) => month.length));
    output.push(`${padRight('month', width)}  ${padLeft('count', 7)}`);
    for (const month of months) output.push(`${padRight(month, width)}  ${padLeft(monthly.get(month), 7)}`);
  }
  return output.join('\n');
}

async function loadSitemapSource(source, options = {}) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  }
  return await readFile(source, 'utf8');
}

/** 加载入口：sitemapindex 展开成若干 urlset 文档；循环/重复子地址跳过。 */
async function loadDocuments(source, visited = new Set()) {
  const xml = await loadSitemapSource(source);
  const parsed = parseSitemapXml(xml);
  if (parsed.kind !== 'index') return [{ label: source, xml }];

  const documents = [];
  for (const child of parsed.childLocs) {
    if (visited.has(child)) continue;
    visited.add(child);
    if (!/^https?:\/\//i.test(child)) {
      console.error(`[sitemap-lastmod-stats] 跳过非 http(s) 的索引项：${child}`);
      continue;
    }
    try {
      documents.push(...await loadDocuments(child, visited));
    } catch (error) {
      console.error(`[sitemap-lastmod-stats] 拉取 ${child} 失败：${error?.message || error}`);
    }
  }
  return documents;
}

async function main() {
  const sources = process.argv.slice(2).filter((arg) => arg && !arg.startsWith('--'));
  if (sources.length === 0) {
    console.error('用法：node scripts/sitemap-lastmod-stats.mjs <sitemap.xml|URL> [...]');
    process.exitCode = 1;
    return;
  }

  const now = Date.now();
  const rows = [];
  for (const source of sources) {
    try {
      const documents = await loadDocuments(source);
      for (const document of documents) {
        const label = document.label === source ? source : `${source} → ${document.label}`;
        rows.push({ label, stats: computeSitemapStats(document.xml, { now }) });
      }
    } catch (error) {
      console.error(`[sitemap-lastmod-stats] 读取 ${source} 失败：${error?.message || error}`);
      process.exitCode = 1;
    }
  }

  if (rows.length === 0) {
    console.error('[sitemap-lastmod-stats] 没有任何可统计的 sitemap');
    process.exitCode = 1;
    return;
  }

  const nowIso = new Date(now).toISOString();
  console.log(formatStatsReport(rows, {
    now,
    recentDays: RECENT_WINDOW_DAYS,
    title: `sitemap lastmod stats (now=${nowIso}, recent window=${RECENT_WINDOW_DAYS}d)`,
  }));
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error(`[sitemap-lastmod-stats] ${error?.message || error}`);
    process.exitCode = 1;
  });
}
