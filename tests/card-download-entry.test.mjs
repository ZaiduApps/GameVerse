import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  CARD_DOWNLOAD_SURFACE,
  buildCardDownloadHref,
  buildCardDownloadRedirectPath,
  isSafeCardDownloadPkg,
  readCardDownloadSurface,
  resolvePrimaryCardDownloadChannel,
} from '../src/lib/card-download-entry.ts';

// 派发单 #315：列表卡一键下载 + 版本/大小一行。
// 纯函数用例覆盖入口/渠道选择；源码守卫覆盖「各列表面都挂了 CTA」与「缺字段不占位」。

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

test('卡片下载入口带 surface=list，非法包名不生成链接', () => {
  assert.equal(CARD_DOWNLOAD_SURFACE, 'list');
  assert.equal(buildCardDownloadHref('com.tencent.ig'), '/download/app/com.tencent.ig?surface=list');
  assert.equal(buildCardDownloadHref('  com.demo.game  '), '/download/app/com.demo.game?surface=list');
  assert.equal(buildCardDownloadHref(''), null);
  assert.equal(buildCardDownloadHref('a/b'), null);
  assert.equal(buildCardDownloadHref(null), null);
  assert.equal(buildCardDownloadHref('x'.repeat(161)), null);
  assert.equal(isSafeCardDownloadPkg('-leading-dash'), false);
  assert.equal(isSafeCardDownloadPkg('com.demo.game'), true);
});

test('surface 只认 list，其它值归空（不开放自由文本）', () => {
  assert.equal(readCardDownloadSurface('list'), 'list');
  assert.equal(readCardDownloadSurface('LIST'), 'list');
  assert.equal(readCardDownloadSurface('detail'), '');
  assert.equal(readCardDownloadSurface('list_card; x=1'), '');
  assert.equal(readCardDownloadSurface(undefined), '');
});

test('主渠道按 正常资源 > 最新版本 > 下载量 选择', () => {
  const resources = [
    {
      _id: 'r1',
      channel: { _id: '111111111111111111111111' },
      status: 0,
      is_latest_version: true,
      download_count: 999,
    },
    {
      _id: 'r2',
      channel: { _id: '222222222222222222222222' },
      status: 1,
      is_latest_version: false,
      download_count: 5,
    },
    {
      _id: 'r3',
      channel: { _id: '333333333333333333333333' },
      status: 1,
      is_latest_version: true,
      download_count: 1,
    },
  ];
  assert.equal(resolvePrimaryCardDownloadChannel(resources), '333333333333333333333333');
  // channel._id 缺失时回退 channel_id；完全无渠道返回空串。
  assert.equal(
    resolvePrimaryCardDownloadChannel([{ _id: 'r4', channel_id: '444444444444444444444444' }]),
    '444444444444444444444444',
  );
  assert.equal(resolvePrimaryCardDownloadChannel([]), '');
  assert.equal(resolvePrimaryCardDownloadChannel(null), '');
});

test('302 目标只接受 24 位渠道 id，并保留来源位', () => {
  const channelId = '67f000000000000000000333';
  assert.equal(
    buildCardDownloadRedirectPath({ pkg: 'com.demo.game', appId: '67f000000000000000000222', channelId, surface: 'list' }),
    `/app/67f000000000000000000222/download/${channelId}?surface=list`,
  );
  assert.equal(
    buildCardDownloadRedirectPath({ pkg: 'com.demo.game', channelId }),
    `/app/com.demo.game/download/${channelId}`,
  );
  assert.equal(buildCardDownloadRedirectPath({ pkg: 'com.demo.game', channelId: 'not-a-channel' }), null);
});

test('首页 / 分类页 / 搜索页 / 游戏库卡片都复用同一个下载 CTA', async () => {
  const surfaces = await Promise.all([
    readSource('../src/app/page.tsx'),
    readSource('../src/app/category/[slug]/page.tsx'),
    readSource('../src/app/search/page.tsx'),
    readSource('../src/app/app/AppLibraryView.tsx'),
    readSource('../src/components/home/RecentUpdatesSection.tsx'),
    readSource('../src/components/game-card.tsx'),
  ]);
  for (const source of surfaces) {
    assert.match(source, /CardDownloadCta/);
  }
  const cta = await readSource('../src/components/card-download-cta.tsx');
  assert.match(cta, /data-card-cta="list"/);
  assert.match(cta, /buildCardDownloadHref/);
});

test('卡片渲染版本+大小一行；缺字段整行不渲染（不占位）', async () => {
  const card = await readSource('../src/components/game-card.tsx');
  // 信息行受 hasGameCardMeta 控制；CSS 缺字段时逐项不渲染，与 game-card-meta 单测互证。
  assert.match(card, /hasGameCardMeta\(meta\)/);
  assert.match(card, /meta\.version/);
  assert.match(card, /meta\.sizeText/);
  // CTA 只按 pkg 条件渲染，不受版本/大小缺失影响。
  assert.match(card, /game\.pkg \?[\s\S]*CardDownloadCta/);
});

test('一键下载走服务端 302 入口，不在卡片里直出渠道直链', async () => {
  const route = await readSource('../src/app/download/app/[pkg]/route.ts');
  assert.match(route, /resolvePrimaryCardDownloadChannel/);
  assert.match(route, /buildCardDownloadRedirectPath/);
  assert.match(route, /status: 302/);
  // 入口只允许回跳站内路径；源码不出现 APK 直链字段。
  assert.doesNotMatch(route, /\.apk/);

  const innerRoute = await readSource('../src/app/app/[id]/download/[channelId]/route.ts');
  assert.match(innerRoute, /'x-ac-surface': cardSurface \? 'list_card' : 'detail_ssr'/);
  assert.match(innerRoute, /'x-ac-click-source': cardSurface \? 'list' : 'detail'/);
});
