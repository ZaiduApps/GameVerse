import test from 'node:test';
import assert from 'node:assert/strict';

// Item 334 首页客户端 props 瘦身：只保留各区块渲染实际读取的字段。
import {
  toHomeDynamicPostCard,
  toHomeHeroBanner,
  toHomeHeroScrollGame,
  toHomeRecentGame,
} from '../src/lib/home-client-payload.ts';

const game = {
  _id: 'g1',
  pkg: 'com.demo.game',
  name: 'Demo Game',
  summary: '一句话简介',
  star: 4.5,
  icon: 'https://cdn.apks.cc/icon.webp',
  header_image: 'https://cdn.apks.cc/header.webp',
  tags: ['角色扮演', '冒险', '二次元'],
  version: '1.2.3',
  latest_at: '2026-12-24T10:00:00.000Z',
  file_size: 123456789,
  file_size_text: '117.7 MB',
  download_count_show: '1.2w',
  source_type: 'GP',
  created_at: '2026-01-01T00:00:00.000Z',
  metadata: {
    chs: '示例游戏',
    cht: '示例遊戲',
    en: 'Demo Game',
    regEn: 'Demo',
    region: '国际服',
    deviceList: ['android'],
    android_url: 'https://example.com/app',
    _id: 'meta1',
  },
};

test('最近更新卡片：保留版本/大小/更新时间/地区，裁掉 header_image、created_at 与 metadata 杂项', () => {
  const out = toHomeRecentGame(game);
  assert.equal(out.metadata.chs, '示例游戏');
  assert.equal(out.metadata.region, '国际服');
  assert.equal(out.latest_at, game.latest_at);
  assert.equal(out.file_size, game.file_size);
  assert.equal(out.file_size_text, '117.7 MB');
  assert.equal(out.download_count_show, '1.2w');
  assert.deepEqual(out.tags, ['角色扮演']);
  assert.equal('header_image' in out, false);
  assert.equal('created_at' in out, false);
  assert.equal('source_type' in out, false);
  assert.equal('regEn' in out.metadata, false);
  assert.equal('deviceList' in out.metadata, false);
  assert.equal('android_url' in out.metadata, false);
  assert.equal('_id' in out.metadata, false);
});

test('宽屏三卡：保留封面/图标/tags 与多语言名，裁掉 summary/star/文件字段', () => {
  const out = toHomeHeroScrollGame(game);
  assert.equal(out.header_image, game.header_image);
  assert.equal(out.icon, game.icon);
  assert.deepEqual(out.tags, ['角色扮演', '冒险', '二次元']);
  assert.equal(out.metadata.chs, '示例游戏');
  assert.equal('summary' in out, false);
  assert.equal('star' in out, false);
  assert.equal('latest_at' in out, false);
  assert.equal('file_size' in out, false);
  assert.equal('region' in out.metadata, false);
});

test('hero 轮播：保留跳转与图片字段，game 只留跳转/图/tags', () => {
  const banner = {
    _id: 'b1',
    name: '主推',
    description: '活动描述',
    url_image: 'https://cdn.apks.cc/banner.webp',
    url_link: '/app/com.demo.game',
    goto_type: 'game',
    created_at: '2026-01-01T00:00:00.000Z',
    is_active: true,
    game: { ...game, description: '长描述不应下发' },
  };
  const out = toHomeHeroBanner(banner);
  assert.equal(out.url_image, banner.url_image);
  assert.equal(out.goto_type, 'game');
  assert.equal(out.game.pkg, 'com.demo.game');
  assert.equal(out.game.header_image, game.header_image);
  assert.deepEqual(out.game.tags, ['角色扮演', '冒险', '二次元']);
  assert.equal('created_at' in out, false);
  assert.equal('is_active' in out, false);
  assert.equal('summary' in out.game, false);
  assert.equal('metadata' in out.game, false);
});

test('社区动态：裁掉重复话题与互动统计，保留卡片渲染与点赞必需字段', () => {
  const post = {
    _id: 'p1',
    post_type: 'post',
    title: '标题',
    summary: '摘要文本',
    content: '正文',
    display_cover: 'https://cdn.apks.cc/cover.webp',
    preview_images: ['https://cdn.apks.cc/1.webp', ''],
    media_urls: [],
    publish_at: '2026-12-24T10:00:00.000Z',
    last_commented_at: '2026-12-24T11:00:00.000Z',
    like_count: 3,
    comment_count: 2,
    view_count: 10,
    author_name: '玩家',
    author_avatar: 'https://cdn.apks.cc/avatar.webp',
    app_info: {
      _id: 'a1',
      name: 'Demo Game',
      pkg: 'com.demo.game',
      icon: 'https://cdn.apks.cc/icon.webp',
      summary: '不需要',
      tags: ['x'],
      metadata: { chs: '示例游戏', cht: '示例遊戲', en: 'Demo Game', region: '国际服' },
    },
    topic_info: { name: '话题', desc: 'x'.repeat(500) },
    topic_infos: [{ name: '话题', desc: 'x'.repeat(500) }],
    link_clicks: { a: 1 },
    link_previews: [{ url: 'https://example.com' }],
    view_sources: { web: 1 },
    heat_score: 99,
  };
  const out = toHomeDynamicPostCard(post);
  assert.equal(out._id, 'p1');
  assert.equal(out.author_name, '玩家');
  assert.equal(out.summary, '摘要文本');
  assert.deepEqual(out.preview_images, ['https://cdn.apks.cc/1.webp']);
  assert.equal(out.like_count, 3);
  assert.equal('media_urls' in out, false);
  assert.equal(out.app_info.metadata.chs, '示例游戏');
  assert.equal('region' in out.app_info.metadata, false);
  assert.equal('summary' in out.app_info, false);
  for (const key of ['topic_info', 'topic_infos', 'link_clicks', 'link_previews', 'view_sources', 'heat_score', 'post_type']) {
    assert.equal(key in out, false, `${key} 应被裁掉`);
  }
});
