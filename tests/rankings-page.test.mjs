import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  buildRankingsHref,
  buildRankingsJsonLd,
  buildRankingsMetadata,
  clampRankingLimit,
  cleanRankingTags,
  formatRankingDate,
  formatRankingDownloads,
  formatRankingRating,
  normalizeRankingTab,
  serializeRankingJsonLd,
  toRankingRow,
} from '../src/lib/rankings-page.ts';

test('源码护栏：移除重复双 Tab 与双份列表 DOM，保留统一展示名、无障碍与收敛说明', async () => {
  const source = await readFile(new URL('../src/app/rankings/page.tsx', import.meta.url), 'utf8');

  assert.equal(source.includes('@/components/ui/tabs'), false);
  assert.equal(source.includes('md:hidden'), false);
  assert.equal(source.includes('fade-in'), false);
  assert.match(source, /resolveGameName/);
  assert.match(source, /decoding="async"/);
  assert.match(source, /serializeRankingJsonLd/);
  assert.match(source, /<details\b/);
});

test('formatRankingRating: 保留 1 位小数，过滤 0 与非法分值', () => {
  assert.equal(formatRankingRating(4.0091743), '4.0');
  assert.equal(formatRankingRating(3.8409615), '3.8');
  assert.equal(formatRankingRating(5), '5.0');
  assert.equal(formatRankingRating(0), '');
  assert.equal(formatRankingRating(-1), '');
  assert.equal(formatRankingRating(6.2), '');
  assert.equal(formatRankingRating(null), '');
});

test('formatRankingDownloads: 过滤「未知下载量」占位文案，规整中英文下载量级', () => {
  assert.equal(formatRankingDownloads(0, '未知下载量'), '');
  assert.equal(formatRankingDownloads(undefined, '暂无'), '');
  assert.equal(formatRankingDownloads(undefined, '--'), '');
  assert.equal(formatRankingDownloads(100_000_000, '100,000,000+'), '1亿+');
  assert.equal(formatRankingDownloads(50_000_000, '50,000,000+'), '5,000万+');
  assert.equal(formatRankingDownloads(1_000_000, '1,000,000+'), '100万+');
  assert.equal(formatRankingDownloads(undefined, '10,000+'), '1万+');
  assert.equal(formatRankingDownloads(undefined, '500+'), '500+');
});

test('formatRankingDate: 固定北京时间 YYYY-MM-DD，不输出「未知」', () => {
  assert.equal(formatRankingDate('2026-11-27T16:15:06.484Z'), '2026-11-28');
  assert.equal(formatRankingDate('2026-11-27T06:16:59.000Z'), '2026-11-27');
  assert.equal(formatRankingDate(''), '');
  assert.equal(formatRankingDate('not-a-date'), '');
});

test('cleanRankingTags: 过滤噪声标签并合并同类重复标签', () => {
  assert.deepEqual(
    cleanRankingTags(['#热门', '创收最高', '角色扮演', '角色扮演游戏', '回合制角色扮演'], 2),
    ['角色扮演', '回合制角色扮演'],
  );
  assert.deepEqual(
    cleanRankingTags(['动作', '动作游戏', '冒险'], 3),
    ['动作', '冒险'],
  );
});

test('normalizeRankingTab / clampRankingLimit / buildRankingsHref 口径一致', () => {
  assert.equal(normalizeRankingTab(undefined), 'hot');
  assert.equal(normalizeRankingTab('downloads'), 'downloads');
  assert.equal(normalizeRankingTab('invalid'), 'hot');

  assert.equal(clampRankingLimit(undefined), 20);
  assert.equal(clampRankingLimit('100'), 50);
  assert.equal(clampRankingLimit('2'), 5);

  assert.equal(buildRankingsHref({ tab: 'hot', limit: 20 }), '/rankings');
  assert.equal(buildRankingsHref({ tab: 'downloads', limit: 20 }), '/rankings?tab=downloads');
  assert.equal(buildRankingsHref({ tag: '动作', tab: 'rating', limit: 10 }), '/rankings?tag=%E5%8A%A8%E4%BD%9C&limit=10&tab=rating');
});

test('buildRankingsMetadata: 默认有数据可收录，带参数或降级无数据收紧 robots', () => {
  const canonical = buildRankingsMetadata({
    siteName: 'APKScc',
    activeTag: '',
    activeTab: 'hot',
    hasParamPage: false,
    hasData: true,
  });
  assert.equal(canonical.robots?.index, true);
  assert.equal(canonical.robots?.follow, true);
  assert.equal(canonical.alternates?.canonical, '/rankings');
  assert.ok(Array.isArray(canonical.keywords) && canonical.keywords.length > 0);
  assert.ok(Array.isArray(canonical.openGraph?.images) && canonical.openGraph.images.length > 0);

  const filtered = buildRankingsMetadata({
    siteName: 'APKScc',
    activeTag: '角色扮演',
    activeTab: 'rating',
    hasParamPage: true,
    hasData: true,
  });
  assert.deepEqual(filtered.robots, { index: false, follow: true });

  const empty = buildRankingsMetadata({
    siteName: 'APKScc',
    activeTag: '',
    activeTab: 'hot',
    hasParamPage: false,
    hasData: false,
  });
  assert.deepEqual(empty.robots, { index: false, follow: true });
});

test('buildRankingsJsonLd 与 serializeRankingJsonLd: 正确关联当前榜单并转义 <', () => {
  const row = toRankingRow(
    {
      _id: '1',
      pkg: 'com.limbus.company',
      name: 'Limbus Company',
      summary: '策略RPG',
      star: 4.64576,
      icon: 'https://cdn.apks.cc/limbus.webp',
      tags: ['策略', '角色扮演游戏'],
      download_count: 1_000_000,
      download_count_show: '1,000,000+',
      latest_at: '2026-11-23T17:45:27.000Z',
      is_hot: true,
      metadata: { chs: '边狱公司</script>', region: '国际服' },
    },
    0,
  );
  assert.equal(row.title, '边狱公司</script>');
  assert.equal(row.ratingText, '4.6');
  assert.equal(row.downloadsText, '100万+');

  const jsonLd = buildRankingsJsonLd({
    siteName: 'APKScc',
    tabLabel: '综合热门榜',
    rows: [row],
  });
  assert.equal(jsonLd['@type'], 'CollectionPage');
  assert.equal(jsonLd.mainEntity['@type'], 'ItemList');
  assert.equal(jsonLd.mainEntity.itemListElement[0].url, 'https://apks.cc/app/com.limbus.company');

  const serialized = serializeRankingJsonLd(jsonLd);
  assert.equal(serialized.includes('</script>'), false);
  assert.equal(serialized.includes('<'), false);
  assert.deepEqual(JSON.parse(serialized), jsonLd);
});
