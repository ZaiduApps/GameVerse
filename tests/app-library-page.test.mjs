import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  buildAppLibraryJsonLd,
  buildAppLibraryMetadata,
  buildAppLibraryPageHref,
  parseAppLibraryPageParam,
  resolveLibraryMaxPage,
  serializeJsonLd,
  slimLibraryGame,
} from '../src/lib/app-library-page.ts';

test('安全护栏：已彻底移除全量游戏索引与敏感目录抓取链路', async () => {
  const pageSource = await readFile(new URL('../src/app/app/page.tsx', import.meta.url), 'utf8');

  assert.equal(pageSource.includes('AllGamesIndex'), false);
  assert.equal(pageSource.includes('全部游戏索引'), false);
  assert.equal(pageSource.includes('getPublishedGameCatalog'), false);
  assert.equal(pageSource.includes('/seo/sitemap/games'), false);
  assert.equal(pageSource.includes('game-catalog'), false);

  assert.equal(existsSync(new URL('../src/lib/game-catalog.ts', import.meta.url)), false);
  assert.equal(existsSync(new URL('../src/lib/game-catalog-core.mjs', import.meta.url)), false);
});

test('SEO 与渲染护栏：移除 Suspense 与 noindex 专题链接，补齐分类内链与图片异步解码', async () => {
  const pageSource = await readFile(new URL('../src/app/app/page.tsx', import.meta.url), 'utf8');
  const viewSource = await readFile(new URL('../src/app/app/AppLibraryView.tsx', import.meta.url), 'utf8');

  assert.equal(pageSource.includes('<Suspense'), false);
  assert.equal(pageSource.includes('/app?q='), false);
  assert.match(pageSource, /CATEGORY_PAGES/);
  assert.match(pageSource, /serializeJsonLd/);
  assert.match(viewSource, /<h3[^>]*>[\s\S]*?<Link\b/);
  assert.match(viewSource, /decoding="async"/);
  assert.equal(/\bpriority\b/.test(viewSource), false);
});

test('parseAppLibraryPageParam: 非法输入回退到 1，正整数原样保留', () => {
  assert.equal(parseAppLibraryPageParam(undefined), 1);
  assert.equal(parseAppLibraryPageParam('0'), 1);
  assert.equal(parseAppLibraryPageParam('-5'), 1);
  assert.equal(parseAppLibraryPageParam('abc'), 1);
  assert.equal(parseAppLibraryPageParam('12'), 12);
});

test('resolveLibraryMaxPage: 浏览模式收敛到抓取预算上限，搜索模式保留真实最大页', () => {
  assert.equal(
    resolveLibraryMaxPage({
      totals: [{ total: 500, pageSize: 5 }],
      browseMode: true,
    }),
    20,
  );
  assert.equal(
    resolveLibraryMaxPage({
      totals: [{ total: 35, pageSize: 5 }],
      browseMode: true,
    }),
    7,
  );
  assert.equal(
    resolveLibraryMaxPage({
      totals: [{ total: 720, pageSize: 24 }],
      browseMode: false,
    }),
    30,
  );
  assert.equal(
    resolveLibraryMaxPage({
      totals: [],
      browseMode: true,
    }),
    1,
  );
});

test('slimLibraryGame: 裁剪未用大字段，过滤噪声标签并限制标签数量', () => {
  const raw = {
    _id: '123',
    pkg: 'com.example.game',
    name: 'Example Game',
    summary: 'Summary',
    star: 4.6,
    icon: 'https://cdn.apks.cc/icon.webp',
    header_image: 'https://cdn.apks.cc/header.webp',
    tags: [
      '#热门',
      '创收最高',
      '动作',
      '角色扮演',
      '动作',
      '射击游戏',
      '冒险',
      '策略',
      '卡牌',
      '休闲',
      '模拟',
      '体育',
    ],
    version: '1.2.3',
    latest_at: '2026-10-01T00:00:00.000Z',
    file_size: 102400,
    source_type: 'GP',
    keywords: ['huge', 'unused', 'array'],
    _score: 2000,
    original_url: 'https://example.com',
    metadata: {
      chs: '示例游戏',
      cht: '',
      en: 'Example Game',
      region: '国际服',
      deviceList: ['android', 'android', ''],
      android_url: 'https://unused.example.com',
    },
  };

  const slimmed = slimLibraryGame(raw);
  assert.equal('keywords' in slimmed, false);
  assert.equal('_score' in slimmed, false);
  assert.equal('original_url' in slimmed, false);
  assert.deepEqual(slimmed.tags, ['动作', '角色扮演', '射击游戏', '冒险', '策略', '卡牌', '休闲', '模拟']);
  assert.deepEqual(slimmed.metadata, {
    chs: '示例游戏',
    en: 'Example Game',
    region: '国际服',
    deviceList: ['android'],
  });
});

test('buildAppLibraryMetadata: 第 1 页可收录，翻页/带 query/降级空页收紧 robots', () => {
  const firstPage = buildAppLibraryMetadata({
    siteName: 'APKScc',
    page: 1,
    keyword: '',
    category: 'all',
    ready: true,
  });
  assert.deepEqual(firstPage.alternates?.canonical, '/app');
  assert.equal(firstPage.robots?.index, true);
  assert.equal(firstPage.robots?.follow, true);
  assert.ok(Array.isArray(firstPage.keywords) && firstPage.keywords.length > 0);
  assert.ok(Array.isArray(firstPage.openGraph?.images) && firstPage.openGraph.images.length > 0);

  const page2 = buildAppLibraryMetadata({
    siteName: 'APKScc',
    page: 2,
    keyword: '',
    category: 'all',
    ready: true,
  });
  assert.equal(page2.alternates?.canonical, '/app?page=2');
  assert.deepEqual(page2.robots, { index: false, follow: true });

  const withQuery = buildAppLibraryMetadata({
    siteName: 'APKScc',
    page: 1,
    keyword: 'RPG',
    category: 'all',
    ready: true,
  });
  assert.equal(withQuery.alternates?.canonical, '/app');
  assert.deepEqual(withQuery.robots, { index: false, follow: false });

  const degraded = buildAppLibraryMetadata({
    siteName: 'APKScc',
    page: 1,
    keyword: '',
    category: 'all',
    ready: false,
  });
  assert.deepEqual(degraded.robots, { index: false, follow: true });
});

test('buildAppLibraryJsonLd 与 serializeJsonLd: 内嵌 ItemList，转义 < 且使用中文展示名', () => {
  const jsonLd = buildAppLibraryJsonLd({
    siteName: 'APKScc',
    description: '游戏库描述',
    canonicalPath: '/app',
    page: 1,
    games: [
      {
        _id: '1',
        pkg: 'com.example.one',
        name: 'Original Name',
        summary: 's',
        star: 4.5,
        icon: 'https://cdn.apks.cc/1.webp',
        header_image: '',
        tags: [],
        metadata: { chs: '中文名</script>' },
      },
    ],
  });

  assert.equal(jsonLd['@type'], 'CollectionPage');
  const mainEntity = jsonLd.mainEntity;
  assert.equal(mainEntity['@type'], 'ItemList');
  assert.equal(mainEntity.numberOfItems, 1);
  assert.equal(mainEntity.itemListElement[0].name, '中文名</script>');
  assert.equal(mainEntity.itemListElement[0].url, 'https://apks.cc/app/com.example.one');

  const serialized = serializeJsonLd(jsonLd);
  assert.equal(serialized.includes('</script>'), false);
  assert.equal(serialized.includes('<'), false);
  assert.deepEqual(JSON.parse(serialized), jsonLd);
});

test('buildAppLibraryPageHref: 第 1 页省略 page 参数', () => {
  assert.equal(buildAppLibraryPageHref(1, '', 'all'), '/app');
  assert.equal(buildAppLibraryPageHref(3, '', 'all'), '/app?page=3');
  assert.equal(buildAppLibraryPageHref(2, '国际服', '动作'), '/app?q=%E5%9B%BD%E9%99%85%E6%9C%8D&category=%E5%8A%A8%E4%BD%9C&page=2');
});
