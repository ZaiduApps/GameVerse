/**
 * 「帖中提到的游戏」匹配抽检（只读）。
 *
 * 用法：
 *   node scripts/community-mention-audit.mjs [--posts 50] [--api https://api.hk.apks.cc]
 *
 * 输出每篇帖的命中 pkg / 依据，供人工核对匹配准确率；不写库、不改线上数据。
 */

import {
  buildGameMentionIndex,
  extractPostGameMentions,
  resolvePostMentionLimit,
} from '../src/lib/community-post-games.ts';

const args = process.argv.slice(2);
function readArg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const API = String(
  readArg('--api', process.env.API_BASE_URL_PROD || process.env.API_BASE_URL || 'https://api.hk.apks.cc'),
).replace(/\/+$/, '');
const POST_COUNT = Math.max(1, Number(readArg('--posts', '50')) || 50);
const PAGE_SIZE = 50;

async function fetchJson(path) {
  const response = await fetch(`${API}${path}`, {
    headers: { 'x-tracking-skip': '1', 'x-client-platform': 'web' },
  });
  if (!response.ok) throw new Error(`${path} -> HTTP ${response.status}`);
  const payload = await response.json();
  if (payload?.code !== 0) throw new Error(`${path} -> code ${payload?.code}`);
  return payload.data;
}

async function loadCatalog() {
  const entries = [];
  for (let page = 1; page <= 50; page += 1) {
    const data = await fetchJson(`/seo/sitemap/games?page=${page}&pageSize=1000`);
    const list = Array.isArray(data?.list) ? data.list : [];
    for (const item of list) {
      if (!item?.pkg || Number(item.is_deleted) === 1) continue;
      entries.push({ pkg: String(item.pkg), name: String(item.name || '') });
    }
    const total = Number(data?.total) || 0;
    const pageSize = Number(data?.pageSize) || 1000;
    if (!list.length || page * pageSize >= total) break;
  }
  return entries;
}

async function loadPosts(count) {
  const posts = [];
  for (let page = 1; posts.length < count; page += 1) {
    const data = await fetchJson(
      `/content/feed?page=${page}&pageSize=${PAGE_SIZE}&sort=latest&view=full`,
    );
    const list = Array.isArray(data?.list) ? data.list : [];
    if (!list.length) break;
    posts.push(...list);
  }
  return posts.slice(0, count);
}

function evidence(content, index, length) {
  const start = Math.max(0, index - 24);
  const end = Math.min(content.length, index + length + 24);
  return content.slice(start, end).replace(/\s+/g, ' ').trim();
}

async function main() {
  console.log(`API: ${API}`);
  const catalog = await loadCatalog();
  const posts = await loadPosts(POST_COUNT);
  const index = buildGameMentionIndex(catalog);
  console.log(`目录: ${catalog.length} 条；样本: ${posts.length} 篇\n`);

  const rows = [];
  let totalHits = 0;
  for (const post of posts) {
    const content = String(post.content || '');
    const title = String(post.title || '');
    const limit = resolvePostMentionLimit(title);
    const matches = extractPostGameMentions(content, index, limit);
    totalHits += matches.length;
    const hits = matches.map((match) => {
      const raw = content.slice(match.index, match.index + 80);
      const pkgOrName = match.basis === 'pkg' ? match.pkg : raw.match(/[^\s《》「」]+/)?.[0] || '';
      return `${match.pkg}(${match.basis}:${pkgOrName})`;
    });
    rows.push({ id: post._id, title: title.slice(0, 36), hits });
  }

  rows.forEach((row, position) => {
    const prefix = position < 10 ? '前10' : '    ';
    console.log(
      `${prefix} ${row.id}\t${row.title}\t${row.hits.length ? row.hits.join(' | ') : '-'}`,
    );
  });

  const withHits = rows.filter((row) => row.hits.length > 0).length;
  console.log('\n---');
  console.log({
    posts: rows.length,
    postsWithHits: withHits,
    totalHits,
    coverage: `${((withHits / Math.max(1, rows.length)) * 100).toFixed(1)}%`,
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
