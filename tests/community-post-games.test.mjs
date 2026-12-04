import assert from 'node:assert/strict';
import test from 'node:test';

import {
  POST_MENTION_DEFAULT_LIMIT,
  POST_MENTION_ROUNDUP_LIMIT,
  buildGameMentionIndex,
  extractPostGameMentions,
  isGameRoundupPost,
  normalizeGameVersion,
  resolvePostMentionLimit,
} from '../src/lib/community-post-games.ts';

const entries = [
  { pkg: 'com.tencent.ig', name: 'PUBG MOBILE：绝地求生M' },
  { pkg: 'com.miHoYo.GenshinImpact', name: '原神' },
  { pkg: 'tw.txwy.and.arknights', name: '明日方舟' },
  { pkg: 'com.Stargazer.StellaSora', name: '星塔旅人' },
  { pkg: 'com.mythicowl.truckful', name: 'Truckful / 乡野奇运' },
];

test('包名精确命中目录，大小写不敏感', () => {
  const index = buildGameMentionIndex(entries);
  assert.deepEqual(extractPostGameMentions('APK：com.tencent.ig 下载', index), [
    { pkg: 'com.tencent.ig', basis: 'pkg', index: 4 },
  ]);
  assert.equal(
    extractPostGameMentions('COM.TENCENT.IG', index)[0]?.pkg,
    'com.tencent.ig',
  );
});

test('目录里不存在的包名不渲染', () => {
  const index = buildGameMentionIndex(entries);
  assert.deepEqual(extractPostGameMentions('试试 com.example.notlisted 这个包', index), []);
  assert.deepEqual(extractPostGameMentions('没有提到任何游戏', index), []);
});

test('包名必须是独立 token，不能命中更长字符串的一部分', () => {
  const index = buildGameMentionIndex(entries);
  assert.deepEqual(extractPostGameMentions('xcom.tencent.ig', index), []);
  assert.deepEqual(extractPostGameMentions('com.tencent.ig-extra', index), []);
});

test('中文名精确命中：3 个汉字以上可直接匹配', () => {
  const index = buildGameMentionIndex(entries);
  const [match] = extractPostGameMentions('《明日方舟》新活动上线', index);
  assert.deepEqual(match, {
    pkg: 'tw.txwy.and.arknights',
    basis: 'name',
    index: 1,
  });

  const split = extractPostGameMentions('《乡野奇运》迎来大更新', index);
  assert.deepEqual(split, [
    { pkg: 'com.mythicowl.truckful', basis: 'name', index: 1 },
  ]);
});

test('2 个汉字的名字必须带书名号/引号，避免「真人群像」误命中《人群》', () => {
  const index = buildGameMentionIndex([{ pkg: 'com.example.people', name: '人群' }]);
  assert.deepEqual(extractPostGameMentions('这个游戏是长篇真人群像悬疑', index), []);
  assert.deepEqual(extractPostGameMentions('推荐《人群》这款游戏', index), [
    { pkg: 'com.example.people', basis: 'name', index: 3 },
  ]);
});

test('同一 pkg 同时命中包名和中文名只保留一条，依据取更硬的 pkg', () => {
  const index = buildGameMentionIndex(entries);
  const matches = extractPostGameMentions(
    '《明日方舟》下载地址 com.tencent.ig',
    index,
  );
  assert.equal(matches.length, 2);
  assert.deepEqual(matches[0], {
    pkg: 'tw.txwy.and.arknights',
    basis: 'name',
    index: 1,
  });
  assert.deepEqual(matches[1], {
    pkg: 'com.tencent.ig',
    basis: 'pkg',
    index: 11,
  });

  const sameGame = extractPostGameMentions('明日方舟 tw.txwy.and.arknights', index);
  assert.deepEqual(sameGame, [
    { pkg: 'tw.txwy.and.arknights', basis: 'pkg', index: 5 },
  ]);
});

test('按正文出现顺序返回，limit 截断', () => {
  const index = buildGameMentionIndex(entries);
  const text = 'com.tencent.ig 和《明日方舟》';
  assert.deepEqual(
    extractPostGameMentions(text, index).map((item) => item.pkg),
    ['com.tencent.ig', 'tw.txwy.and.arknights'],
  );
  assert.deepEqual(
    extractPostGameMentions(text, index, 1).map((item) => item.pkg),
    ['com.tencent.ig'],
  );
  assert.deepEqual(extractPostGameMentions(text, index, 0), []);
});

test('目录名里的品类/版本词不当游戏名匹配', () => {
  const index = buildGameMentionIndex([
    { pkg: 'com.gseeds.pechka', name: '佩奇卡 | 冒险游戏' },
    { pkg: 'com.mini.airways', name: '迷你空管：高级版' },
  ]);
  assert.deepEqual(extractPostGameMentions('这是一款人气挖掘冒险游戏新作', index), []);
  assert.deepEqual(extractPostGameMentions('高级版特典同步上架', index), []);
});

test('2 字名字必须是整个书名号内容，不能命中更长标题的子串', () => {
  const index = buildGameMentionIndex([{ pkg: 'com.example.abyss', name: '深渊' }]);
  assert.deepEqual(extractPostGameMentions('《百万深渊》今日发售', index), []);
  assert.deepEqual(extractPostGameMentions('《深渊》今日发售', index), [
    { pkg: 'com.example.abyss', basis: 'name', index: 1 },
  ]);

  const split = buildGameMentionIndex([{ pkg: 'com.example.legend', name: '上古王冠:传奇' }]);
  assert.deepEqual(extractPostGameMentions('「新传奇」魔法 RPG 上线', split), []);
});

test('同一中文名对应多个 pkg 视为歧义，整条别名丢弃', () => {
  const index = buildGameMentionIndex([
    { pkg: 'com.region.one', name: '星塔旅人' },
    { pkg: 'com.region.two', name: '星塔旅人' },
  ]);
  assert.deepEqual(extractPostGameMentions('《星塔旅人》上线', index), []);
});

test('榜单/合集类标题放宽到 10 个，普通帖 4 个', () => {
  assert.equal(isGameRoundupPost('本周新游合集'), true);
  assert.equal(isGameRoundupPost('TOP 10 手游推荐'), true);
  assert.equal(isGameRoundupPost('AGF 2026 现场展位一览'), true);
  assert.equal(isGameRoundupPost('原神 5.2 版本更新公告'), false);
  assert.equal(resolvePostMentionLimit('本周新游合集'), POST_MENTION_ROUNDUP_LIMIT);
  assert.equal(resolvePostMentionLimit('原神 5.2 版本更新公告'), POST_MENTION_DEFAULT_LIMIT);
});

test('版本号只展示像版本的值，占位符不渲染', () => {
  assert.equal(normalizeGameVersion('1.7.0'), '1.7.0');
  assert.equal(normalizeGameVersion('v2.3.1-beta'), 'v2.3.1-beta');
  assert.equal(normalizeGameVersion('VARY'), '');
  assert.equal(normalizeGameVersion('最新版'), '');
  assert.equal(normalizeGameVersion(''), '');
  assert.equal(normalizeGameVersion(null), '');
});
