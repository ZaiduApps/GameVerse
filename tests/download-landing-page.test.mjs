import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  buildDownloadLandingMetadata,
  buildDownloadLandingRecommendedGames,
  buildDownloadLandingView,
  buildInstallTroubleshootingLinks,
  selectLandingResource,
} from '@/lib/download-landing';
import { absoluteUrl, buildSeoTitle } from '@/lib/seo';

// 派发单 #179 T179-2：落地页的资源匹配、缺项隐藏、canonical / robots 输出。
// 展示口径复用 #180 的 buildGameTrustItems，这里只锁「页面怎么选、怎么隐藏」。

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

const PKG = 'com.demo.game';
const CHANNEL = '67f000000000000000000333';
const CHANNEL_OTHER = '67f000000000000000000444';

function resource(overrides = {}) {
  return {
    _id: overrides._id || `res-${overrides.channelId || CHANNEL}`,
    channel_id: overrides.channelId || CHANNEL,
    channel: {
      _id: overrides.channelId || CHANNEL,
      name: overrides.channelName || '官网下载',
      icon: '',
      code: 'official',
      description: overrides.channelDescription || '',
    },
    version: overrides.version,
    size: overrides.size,
    signature: overrides.signature,
    status: overrides.status,
    is_latest_version: overrides.isLatest,
  };
}

function app(overrides = {}) {
  return {
    _id: '67f000000000000000000222',
    name: 'Demo Game',
    pkg: PKG,
    type: 'game',
    icon: 'https://cdn.example.com/icon.png',
    version: '4.6.0',
    file_size: 1291815457,
    latest_at: '2026-11-01T02:00:01.253Z',
    source_type: 'GP',
    metadata: { chs: '演示游戏' },
    summary: '  演示游戏 <b>动作</b> 冒险，支持离线游玩。  ',
    description: '<p>完整介绍</p>',
    developer: 'Demo Studio',
    tags: ['动作', '冒险', '动作', '  策略  ', '', '模拟', '角色扮演', '休闲', '解谜'],
    detail_images: [
      'https://cdn.example.com/shot1.png',
      '',
      'https://cdn.example.com/shot2.png',
      ' https://cdn.example.com/shot3.png ',
      'https://cdn.example.com/shot4.png',
      'https://cdn.example.com/shot5.png',
      'https://cdn.example.com/shot6.png',
      'https://cdn.example.com/shot7.png',
      'https://cdn.example.com/shot8.png',
      'https://cdn.example.com/shot9.png',
    ],
    ...overrides,
  };
}

test('资源匹配：命中目标渠道，未命中返回 null', () => {
  const resources = [
    resource({ channelId: CHANNEL_OTHER, channelName: '123云盘' }),
    resource({ channelId: CHANNEL, channelName: '官网下载' }),
  ];

  assert.equal(selectLandingResource(resources, CHANNEL)?.channel?.name, '官网下载');
  assert.equal(selectLandingResource(resources, '67f000000000000000000999'), null);
  assert.equal(selectLandingResource([], CHANNEL), null);
  assert.equal(selectLandingResource(null, CHANNEL), null);
});

test('多资源同渠道：优先 is_latest_version，其次 status=1，再次第一条', () => {
  const oldLatest = resource({ _id: 'a', version: '1.0.0', isLatest: false, status: 1 });
  const current = resource({ _id: 'b', version: '2.0.0', isLatest: true, status: 1 });
  assert.equal(selectLandingResource([oldLatest, current], CHANNEL)?.version, '2.0.0');

  const active = resource({ _id: 'c', version: '3.0.0', status: 1 });
  const inactive = resource({ _id: 'd', version: '0.9.0', status: 0 });
  assert.equal(selectLandingResource([inactive, active], CHANNEL)?.version, '3.0.0');

  const first = resource({ _id: 'e', version: '9.9.9' });
  const second = resource({ _id: 'f', version: '8.8.8' });
  assert.equal(selectLandingResource([first, second], CHANNEL)?.version, '9.9.9');
});

test('完整字段：展示名取 metadata.chs，版本/大小/日期/来源复用信任条口径', () => {
  const view = buildDownloadLandingView({
    app: app(),
    resources: [
      resource({
        version: '4.6.1',
        size: 52428800,
        signature: 'a'.repeat(64),
        isLatest: true,
        status: 1,
        channelDescription: '官方直链，极速下载',
      }),
    ],
    channelId: CHANNEL,
    fallbackId: PKG,
    recommendedGames: [
      { _id: 'rec-self', pkg: PKG, name: '自己', summary: 'x', star: 4.9, icon: '' },
      { _id: '67f000000000000000000222', pkg: 'com.other.byid', name: '同 id', summary: 'x', star: 4.9, icon: '' },
      { _id: 'rec-1', pkg: 'com.rec.one', name: '推荐一', summary: '  好玩的 <b>动作</b> 游戏  ', star: 4.74, icon: 'https://cdn.example.com/r1.png' },
      { _id: 'rec-2', pkg: 'com.rec.one', name: '重复包名', summary: '', star: 5, icon: '' },
      { _id: 'rec-3', pkg: 'com.rec.two', name: '推荐二', summary: '', star: 0, icon: '' },
    ],
  });

  assert.ok(view);
  assert.equal(view.gameName, '演示游戏');
  assert.equal(view.channelName, '官网下载');
  assert.equal(view.pkg, PKG);
  assert.equal(view.version, '4.6.1');
  assert.equal(view.sizeText, '50.00 MB');
  assert.equal(view.updatedText, '2026-11-01');
  assert.equal(view.sourceLabel, 'Google Play');
  assert.equal(view.signatureShort, 'a'.repeat(12));
  assert.equal(view.signature, 'a'.repeat(64));
  assert.deepEqual(
    view.trustItems.map((item) => item.key),
    ['version', 'size', 'updated', 'source', 'checksum'],
  );
  // 落地页自指 canonical（不含 query），详情链接与继续下载链接各自独立。
  assert.equal(view.canonicalPath, `/download/${PKG}/${CHANNEL}`);
  assert.equal(view.detailHref, `/app/${PKG}`);
  assert.equal(view.continueHref, `/app/${PKG}/download/${CHANNEL}?confirm=1`);

  // 2026-12-19 新增：摘要 / 标签 / 开发者 / 渠道说明 / 截图 / 推荐游戏。
  assert.equal(view.summary, '演示游戏 动作 冒险，支持离线游玩。');
  assert.deepEqual(view.tags, ['动作', '冒险', '策略', '模拟', '角色扮演', '休闲']);
  assert.equal(view.developer, 'Demo Studio');
  assert.equal(view.channelDescription, '官方直链，极速下载');
  assert.deepEqual(view.screenshots, [
    'https://cdn.example.com/shot1.png',
    'https://cdn.example.com/shot2.png',
    'https://cdn.example.com/shot3.png',
    'https://cdn.example.com/shot4.png',
    'https://cdn.example.com/shot5.png',
    'https://cdn.example.com/shot6.png',
    'https://cdn.example.com/shot7.png',
    'https://cdn.example.com/shot8.png',
  ]);
  assert.equal(view.recommendedGames.length, 2);
  assert.deepEqual(view.recommendedGames[0], {
    key: 'com.rec.one',
    name: '推荐一',
    meta: '4.7 分 · 好玩的 动作 游戏',
    icon: 'https://cdn.example.com/r1.png',
    href: '/app/com.rec.one',
  });
  assert.deepEqual(view.recommendedGames[1], {
    key: 'com.rec.two',
    name: '推荐二',
    meta: '同类游戏推荐',
    icon: '',
    href: '/app/com.rec.two',
  });
});

test('列表卡 surface=list：继续下载保留归因，canonical 仍不含 query', () => {
  const view = buildDownloadLandingView({
    app: app(),
    resources: [resource({ version: '4.6.1', isLatest: true, status: 1 })],
    channelId: CHANNEL,
    fallbackId: PKG,
    surface: 'list',
  });

  assert.ok(view);
  assert.equal(view.canonicalPath, `/download/${PKG}/${CHANNEL}`);
  assert.equal(view.continueHref, `/app/${PKG}/download/${CHANNEL}?confirm=1&surface=list`);
});

test('缺字段隐藏：没有大小/校验值/更新日期时不生成占位条目', () => {
  const view = buildDownloadLandingView({
    app: app({
      file_size: null,
      latest_at: '',
      source_type: null,
      summary: '',
      description: '',
      developer: '',
      tags: [],
      detail_images: [],
    }),
    resources: [resource({ version: '1.0.0', isLatest: true, status: 1 })],
    channelId: CHANNEL,
    fallbackId: PKG,
  });

  assert.ok(view);
  assert.equal(view.sizeText, '');
  assert.equal(view.updatedText, '');
  assert.equal(view.sourceLabel, '');
  assert.equal(view.signatureShort, '');
  assert.equal(view.signature, '');
  assert.equal(view.summary, '');
  assert.deepEqual(view.tags, []);
  assert.equal(view.developer, '');
  assert.equal(view.channelDescription, '');
  assert.deepEqual(view.screenshots, []);
  assert.deepEqual(view.recommendedGames, []);
  assert.deepEqual(
    view.trustItems.map((item) => item.key),
    ['version'],
  );
  for (const item of view.trustItems) {
    assert.doesNotMatch(item.value, /未知|暂无|—/);
  }
});

test('资源版本优先于应用版本；应用 pkg 缺失时用 URL 原始标识兜底', () => {
  const view = buildDownloadLandingView({
    app: app({ pkg: '' }),
    resources: [resource({ version: '7.0.0', isLatest: true, status: 1 })],
    channelId: CHANNEL,
    fallbackId: 'com.fallback.game',
  });

  assert.ok(view);
  assert.equal(view.version, '7.0.0');
  assert.equal(view.pkg, 'com.fallback.game');
  assert.equal(view.canonicalPath, `/download/com.fallback.game/${CHANNEL}`);
  assert.equal(view.detailHref, '/app/com.fallback.game');
  assert.equal(view.continueHref, `/app/com.fallback.game/download/${CHANNEL}?confirm=1`);
});

test('渠道匹配不到：返回 null（页面据此渲染「该渠道暂不可用」而不是空壳）', () => {
  assert.equal(
    buildDownloadLandingView({
      app: app(),
      resources: [resource({ channelId: CHANNEL_OTHER })],
      channelId: CHANNEL,
      fallbackId: PKG,
    }),
    null,
  );
  assert.equal(buildDownloadLandingView({ app: null, channelId: CHANNEL }), null);
});

test('metadata：可收录时 index/follow、自指 canonical、标题描述与 OG/Twitter', () => {
  const metadata = buildDownloadLandingMetadata({
    pkg: PKG,
    channelId: CHANNEL,
    gameName: '演示游戏',
    channelName: '官网下载',
    version: '4.6.1',
    sizeText: '50.00 MB',
    updatedText: '2026-11-01',
    summary: '演示游戏 动作 冒险，支持离线游玩。',
    tags: ['动作', '冒险', '动作'],
    siteName: 'APKScc',
    heroImage: 'https://cdn.example.com/hero.png',
    indexable: true,
  });
  const canonical = `/download/${PKG}/${CHANNEL}`;

  assert.equal(metadata.alternates.canonical, canonical);
  assert.deepEqual(metadata.alternates.languages, {
    'zh-CN': canonical,
    'x-default': canonical,
  });
  assert.deepEqual(metadata.robots, {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  });
  assert.deepEqual(metadata.title, {
    absolute: buildSeoTitle('演示游戏下载（官网下载）_演示游戏安卓版APK下载', 'APKScc'),
  });
  assert.match(metadata.title.absolute, /演示游戏/);
  assert.match(metadata.title.absolute, /官网下载/);
  assert.ok(metadata.description.length <= 155);
  assert.match(metadata.description, /官网下载/);
  assert.match(metadata.description, /4\.6\.1/);
  assert.match(metadata.description, /50\.00 MB/);
  assert.match(metadata.description, /2026-11-01/);
  assert.match(metadata.description, /演示游戏 动作 冒险/);
  assert.doesNotMatch(metadata.description, /未知|暂无/);
  assert.ok(Array.isArray(metadata.keywords));
  for (const keyword of ['演示游戏', '演示游戏下载', '官网下载', '动作', '冒险']) {
    assert.ok(metadata.keywords.includes(keyword), `keyword 缺少 ${keyword}`);
  }
  assert.equal(new Set(metadata.keywords).size, metadata.keywords.length);
  assert.equal(metadata.openGraph.url, absoluteUrl(canonical));
  assert.equal(metadata.openGraph.type, 'website');
  assert.equal(metadata.openGraph.locale, 'zh_CN');
  assert.equal(metadata.openGraph.siteName, 'APKScc');
  assert.equal(metadata.openGraph.title, metadata.title.absolute);
  assert.equal(metadata.openGraph.description, metadata.description);
  assert.deepEqual(metadata.openGraph.images, [
    {
      url: 'https://cdn.example.com/hero.png',
      width: 1200,
      height: 630,
      alt: '演示游戏',
    },
  ]);
  assert.equal(metadata.twitter.card, 'summary_large_image');
  assert.equal(metadata.twitter.title, metadata.title.absolute);
  assert.deepEqual(metadata.twitter.images, ['https://cdn.example.com/hero.png']);
});

test('metadata：不可收录时 noindex、canonical 回落详情页、固定说明文案', () => {
  const forced = buildDownloadLandingMetadata({
    pkg: PKG,
    channelId: CHANNEL,
    gameName: '演示游戏',
    channelName: '官网下载',
    indexable: false,
  });
  assert.deepEqual(forced.robots, { index: false, follow: true });
  assert.equal(forced.alternates.canonical, `/app/${PKG}`);
  assert.deepEqual(forced.title, { absolute: buildSeoTitle('演示游戏下载', 'APKScc') });
  assert.match(forced.description, /该下载渠道暂不可用或游戏信息暂未获取到/);
  assert.doesNotMatch(forced.description, /未知|暂无/);

  const noGame = buildDownloadLandingMetadata({ pkg: PKG, channelId: CHANNEL });
  assert.deepEqual(noGame.robots, { index: false, follow: true });
  assert.equal(noGame.alternates.canonical, `/app/${PKG}`);
  assert.deepEqual(noGame.title, { absolute: buildSeoTitle('游戏下载', 'APKScc') });

  const noPkg = buildDownloadLandingMetadata({ channelId: CHANNEL, gameName: '演示游戏' });
  assert.deepEqual(noPkg.robots, { index: false, follow: true });
  assert.equal(noPkg.alternates.canonical, '/app');
});

test('推荐游戏卡片：剔除自身、按 pkg 去重、limit 生效、meta/href 口径', () => {
  const current = { _id: 'self-id', pkg: 'com.demo.game' };
  const longSummary = 'a'.repeat(80);
  const items = [
    { _id: 'self-id', pkg: 'com.rec.self', name: '同 id', summary: 'x', star: 5, icon: '' },
    { _id: 'other', pkg: 'com.demo.game', name: '同包名', summary: 'x', star: 5, icon: '' },
    { _id: 'a', pkg: 'com.rec.a', name: '推荐 A', summary: '动作 冒险 游戏', star: 4.68, icon: 'https://cdn.example.com/a.png' },
    { _id: 'a2', pkg: 'COM.REC.A', name: '推荐 A 重复', summary: '重复', star: 4, icon: '' },
    { _id: 'b', pkg: 'com.rec.b', name: '推荐 B', summary: '', star: 0, icon: '' },
    { _id: 'c', pkg: 'com.rec.c', name: '推荐 C', summary: longSummary, star: 3.5, icon: '' },
    { _id: 'd', pkg: 'com.rec.d', name: '推荐 D', summary: '短', star: 4.9, icon: '' },
  ];

  const all = buildDownloadLandingRecommendedGames(items, current);
  assert.deepEqual(
    all.map((item) => item.href),
    ['/app/com.rec.a', '/app/com.rec.b', '/app/com.rec.c', '/app/com.rec.d'],
  );
  assert.deepEqual(all[0], {
    key: 'com.rec.a',
    name: '推荐 A',
    meta: '4.7 分 · 动作 冒险 游戏',
    icon: 'https://cdn.example.com/a.png',
    href: '/app/com.rec.a',
  });
  assert.equal(all[1].meta, '同类游戏推荐');
  assert.ok(all[2].meta.startsWith('3.5 分 · '));
  assert.ok(all[2].meta.endsWith('…'));
  assert.ok(all[2].meta.length < 3.5 + 60 + 10);
  assert.equal(all[3].meta, '4.9 分 · 短');
  assert.equal(buildDownloadLandingRecommendedGames(items, current, 2).length, 2);
  assert.deepEqual(buildDownloadLandingRecommendedGames(items, current, 0), []);
  assert.deepEqual(buildDownloadLandingRecommendedGames(null, current), []);
});

test('排障入口覆盖五类，权限一节指向 #permission', () => {
  const links = buildInstallTroubleshootingLinks();
  assert.equal(links.length, 5);
  assert.deepEqual(
    links.map((item) => item.href),
    [
      '/help/install#parse_error',
      '/help/install#storage_full',
      '/help/install#install_failed',
      '/help/install#permission',
      '/submit-resource',
    ],
  );
});

test('落地页源码：动态渲染、复用信任条与 metadata 口径', async () => {
  const source = await readSource('../src/app/download/[pkg]/[channelId]/page.tsx');

  assert.match(source, /export const dynamic = 'force-dynamic'/);
  assert.match(source, /export const runtime = 'nodejs'/);
  assert.match(source, /<GameTrustStrip items=\{view\.trustItems\}/);
  assert.match(source, /buildDownloadLandingMetadata\(/);
  assert.match(source, /continueHref/);
  assert.match(source, /该渠道暂不可用/);
  // 可收录下载介绍页：推荐接口、截图、介绍、FAQ、JSON-LD 与面包屑。
  assert.match(source, /\/game\/recommendedApp\?param=/);
  assert.match(source, /GameScreenshotGallery/);
  assert.match(source, /application\/ld\+json/);
  assert.match(source, /buildDetailJsonLd\(/);
  assert.match(source, /selectDedicatedGameFaqItems/);
  assert.match(source, /normalizeGameFaqItems/);
  assert.match(source, /GameFaqSection/);
  assert.match(source, /ItemList/);
  assert.match(source, /Breadcrumbs/);
  // 落地页不自己拼版本/大小文案，避免与 #180 出现两套口径。
  assert.doesNotMatch(source, /formatFileSize|resolveGameSourceLabel/);
});
