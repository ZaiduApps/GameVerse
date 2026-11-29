import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildCommunityTopicsJsonLdGraph,
  buildCommunityTopicsMetadata,
  buildTopicsQueryHref,
  clampTopicPage,
  formatTopicStatCount,
  getTopicHref,
  getTopicTypeLabel,
  normalizeTopicSort,
  normalizeTopicTab,
  normalizeTopicTypeFilter,
  resolveTopicCover,
  resolveTopicDisplayName,
  resolveTopicSquareIcon,
  resolveTopicSummary,
  serializeTopicsJsonLd,
} from '../src/lib/community-topics-page.ts';

test('square icon vs widescreen cover resolution prefers app_info.icon over widescreen topic.icon and never falls back to cover', () => {
  const topicWithGameAndCover = {
    _id: 't1',
    name: '棕色尘埃2',
    slug: 'bd2',
    icon: 'https://cdn.example.com/wide-banner-topic-icon.jpg',
    cover: 'https://cdn.example.com/16x9-cover.jpg',
    app_info: {
      name: 'BrownDust2',
      icon: 'https://cdn.example.com/square-app-icon.png',
      metadata: { chs: '棕色尘埃2' },
    },
  };
  assert.equal(
    resolveTopicSquareIcon(topicWithGameAndCover),
    'https://cdn.example.com/square-app-icon.png',
  );
  assert.equal(
    resolveTopicCover(topicWithGameAndCover),
    'https://cdn.example.com/16x9-cover.jpg',
  );

  const topicWithOnlyCover = {
    _id: 't2',
    name: '活动专区',
    slug: 'event-zone',
    cover: 'https://cdn.example.com/only-cover.jpg',
  };
  assert.equal(resolveTopicSquareIcon(topicWithOnlyCover), '');
  assert.equal(resolveTopicCover(topicWithOnlyCover), 'https://cdn.example.com/only-cover.jpg');
});

test('topic display helpers normalize params, names, summaries, type labels, and stat counts', () => {
  assert.equal(clampTopicPage('0'), 1);
  assert.equal(clampTopicPage('3.9'), 3);
  assert.equal(normalizeTopicSort('new'), 'new');
  assert.equal(normalizeTopicSort('unknown'), 'hot');
  assert.equal(normalizeTopicTab('official'), 'official');
  assert.equal(normalizeTopicTab('other'), 'all');
  assert.equal(normalizeTopicTypeFilter('game'), 'game');
  assert.equal(normalizeTopicTypeFilter('event'), '');

  assert.equal(
    resolveTopicDisplayName({
      _id: 't3',
      name: '  ',
      slug: 'game-slug',
      app_info: { name: 'Raw Name', metadata: { chs: '中文游戏名' } },
    }),
    '中文游戏名',
  );
  assert.equal(resolveTopicDisplayName({ _id: 't4', name: '', slug: '' }), '社区话题');

  assert.equal(
    getTopicHref({ _id: 'id-1', name: 'Topic', slug: 'my topic' }),
    '/community/topic/my%20topic',
  );
  assert.equal(
    getTopicTypeLabel({ _id: '1', name: '官方', slug: 'off', is_official: true }),
    '官方版块',
  );
  assert.equal(
    getTopicTypeLabel({ _id: '2', name: '游戏', slug: 'g', type: 'game' }),
    '游戏专题',
  );
  assert.equal(
    getTopicTypeLabel({ _id: '3', name: '活动', slug: 'e', type: 'event' }),
    '活动专题',
  );
  assert.equal(
    getTopicTypeLabel({ _id: '4', name: '综合', slug: 'gen', type: 'general' }),
    '综合讨论',
  );

  assert.equal(formatTopicStatCount(999), '999');
  assert.equal(formatTopicStatCount(10000), '1万');
  assert.equal(formatTopicStatCount(12540), '1.3万');

  const cleanedSummary = resolveTopicSummary({
    _id: '5',
    name: '攻略',
    slug: 'guide',
    description: '**加粗** [链接](https://apks.cc) 真实讨论内容',
  });
  assert.ok(!cleanedSummary.includes('**'));
  assert.ok(cleanedSummary.includes('加粗'));
});

test('buildTopicsQueryHref omits empty values, page=1, *Page=1, tab=all, type="", and sort=hot when q is empty', () => {
  assert.equal(
    buildTopicsQueryHref({
      tab: 'all',
      type: '',
      sort: 'hot',
      page: 1,
      hotPage: 1,
      q: '',
    }),
    '/community/topics',
  );
  assert.equal(
    buildTopicsQueryHref(
      { tab: 'hot', sort: 'hot', page: 1 },
      { page: 2, type: 'game' },
    ),
    '/community/topics?tab=hot&page=2&type=game',
  );
  assert.equal(
    buildTopicsQueryHref({ q: '棕色尘埃', sort: 'hot', page: 1 }),
    '/community/topics?q=%E6%A3%95%E8%89%B2%E5%B0%98%E5%9F%83&sort=hot',
  );
});

test('buildCommunityTopicsMetadata handles default, tab, pagination, search, and typeFilter robots/canonical/keywords', () => {
  const defaultMeta = buildCommunityTopicsMetadata({
    siteName: 'APKScc',
    shareImage: '',
    tab: 'all',
    typeFilter: '',
    page: 1,
    hotPage: 1,
    officialPage: 1,
    newPage: 1,
    hotTopics: [
      { _id: '1', name: '1162', slug: '1162', type: 'general', post_count: 1 },
      { _id: '2', name: '棕色尘埃2', slug: 'bd2', type: 'game', post_count: 10 },
      { _id: '3', name: '鸣潮', slug: 'mc', type: 'game', post_count: 8 },
    ],
  });
  assert.equal(defaultMeta.alternates?.canonical, '/community/topics');
  assert.equal(defaultMeta.robots?.index, true);
  assert.ok(Array.isArray(defaultMeta.keywords));
  assert.ok(defaultMeta.keywords.includes('棕色尘埃2'));
  assert.ok(!defaultMeta.keywords.includes('1162'));
  assert.equal(defaultMeta.openGraph?.images?.[0]?.url, 'https://apks.cc/opengraph-image.png');

  const tabPage2Meta = buildCommunityTopicsMetadata({
    siteName: 'APKScc',
    tab: 'hot',
    typeFilter: '',
    page: 2,
    hotPage: 1,
    officialPage: 1,
    newPage: 1,
  });
  assert.equal(tabPage2Meta.alternates?.canonical, '/community/topics?tab=hot&page=2');
  assert.match(String(tabPage2Meta.title?.absolute || ''), /第 2 页/);
  assert.equal(tabPage2Meta.robots?.index, true);

  const searchMeta = buildCommunityTopicsMetadata({
    siteName: 'APKScc',
    q: '安装失败',
    tab: 'hot',
    typeFilter: '',
    page: 2,
    hotPage: 1,
    officialPage: 1,
    newPage: 1,
  });
  assert.equal(searchMeta.alternates?.canonical, '/community/topics');
  assert.deepEqual(searchMeta.robots, { index: false, follow: true });

  const filteredMeta = buildCommunityTopicsMetadata({
    siteName: 'APKScc',
    tab: 'hot',
    typeFilter: 'game',
    page: 1,
    hotPage: 1,
    officialPage: 1,
    newPage: 1,
  });
  assert.equal(filteredMeta.alternates?.canonical, '/community/topics');
  assert.deepEqual(filteredMeta.robots, { index: false, follow: true });
});

test('buildCommunityTopicsJsonLdGraph deduplicates topics, emits BreadcrumbList + CollectionPage + ItemList, and escapes <', () => {
  const topics = Array.from({ length: 40 }, (_, i) => ({
    _id: i < 2 ? 'dup-id' : `id-${i}`,
    name: `专题 ${i}`,
    slug: `slug-${i}`,
    description: `描述 <script> ${i}`,
    icon: 'https://cdn.example.com/icon.png',
    last_activity_at: i === 5 ? '2026-11-28T03:00:00.000Z' : '2026-11-20T00:00:00.000Z',
  }));

  const graph = buildCommunityTopicsJsonLdGraph({
    siteName: 'APKScc',
    canonicalPath: '/community/topics?tab=hot&page=2',
    tab: 'hot',
    page: 2,
    topics,
  });

  assert.equal(graph.breadcrumbJsonLd['@type'], 'BreadcrumbList');
  assert.equal(graph.breadcrumbJsonLd.itemListElement.length, 4);

  assert.equal(graph.collectionJsonLd['@type'], 'CollectionPage');
  assert.equal(graph.collectionJsonLd.dateModified, '2026-11-28T03:00:00.000Z');
  assert.ok(graph.itemListJsonLd);
  assert.equal(graph.itemListJsonLd['@type'], 'ItemList');
  assert.equal(graph.itemListJsonLd.numberOfItems, 36);
  assert.equal(
    graph.itemListJsonLd.itemListElement.length,
    graph.itemListJsonLd.numberOfItems,
  );

  const serialized = serializeTopicsJsonLd(graph.itemListJsonLd);
  assert.ok(!serialized.includes('<'));

  const escapedRaw = serializeTopicsJsonLd({ html: '</script><script>alert(1)</script>' });
  assert.ok(!escapedRaw.includes('<'));
  assert.ok(escapedRaw.includes('\\u003c/script>\\u003cscript>'));
});

test('CommunityTopicsPageView.tsx respects layout and visual boundary rules', () => {
  const viewPath = path.resolve(
    process.cwd(),
    'src/app/community/topics/CommunityTopicsPageView.tsx',
  );
  const source = fs.readFileSync(viewPath, 'utf8');

  assert.match(source, /<h1[\s>]/);
  assert.match(source, /resolveTopicSquareIcon/);
  assert.match(source, /resolveTopicCover/);
  assert.doesNotMatch(source, /hover:-translate-y-/);
  assert.doesNotMatch(source, /hover:scale-/);
  assert.doesNotMatch(source, /lg:grid-cols-3[^>]*>[\s\S]*?sm:grid-cols-4/);
});
