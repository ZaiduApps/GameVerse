import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildGamePkgIndex,
  createGamePkgIndexCache,
  fetchGamePkgIndex,
  isCanonicalPackageName,
  resolveCanonicalGamePkg,
  shouldRedirectGamePkg,
} from '../src/lib/game-pkg-canonical.ts';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('命中：任意大小写写法解析到目录原写包名', () => {
  const index = buildGamePkgIndex([
    { pkg: 'com.ProjectMoon.LimbusCompany' },
    { pkg: 'com.miHoYo.GenshinImpact' },
    { pkg: 'com.example.alllower' },
  ]);

  assert.equal(
    resolveCanonicalGamePkg(index, 'com.projectmoon.limbuscompany'),
    'com.ProjectMoon.LimbusCompany',
  );
  assert.equal(
    resolveCanonicalGamePkg(index, 'COM.PROJECTMOON.LIMBUSCOMPANY'),
    'com.ProjectMoon.LimbusCompany',
  );
  assert.equal(
    resolveCanonicalGamePkg(index, 'com.mihoyo.genshinimpact'),
    'com.miHoYo.GenshinImpact',
  );
  assert.equal(resolveCanonicalGamePkg(index, 'com.example.alllower'), 'com.example.alllower');

  assert.equal(shouldRedirectGamePkg('com.projectmoon.limbuscompany', 'com.ProjectMoon.LimbusCompany'), true);
  assert.equal(shouldRedirectGamePkg('com.ProjectMoon.LimbusCompany', 'com.ProjectMoon.LimbusCompany'), false);
});

test('未命中：返回 null，不触发跳转（维持 404）', () => {
  const index = buildGamePkgIndex([{ pkg: 'com.ProjectMoon.LimbusCompany' }]);

  for (const input of [
    'com.nope.nothere',
    'com.projectmoon.limbuscompan',
    '',
    '   ',
    '6ae01ad7d206ebb734ce7488',
    '../etc/passwd',
    'com.projectmoon.limbuscompany/extra',
  ]) {
    assert.equal(resolveCanonicalGamePkg(index, input), null, `input=${input}`);
    assert.equal(shouldRedirectGamePkg(input, null), false, `input=${input}`);
  }
  assert.equal(resolveCanonicalGamePkg(null, 'com.ProjectMoon.LimbusCompany'), null);
});

test('循环保护：canonical 解析回自己，redirect 判据为 false', () => {
  const index = buildGamePkgIndex([
    { pkg: 'com.ProjectMoon.LimbusCompany' },
    { pkg: 'com.miHoYo.GenshinImpact' },
  ]);

  for (const canonical of ['com.ProjectMoon.LimbusCompany', 'com.miHoYo.GenshinImpact']) {
    const resolved = resolveCanonicalGamePkg(index, canonical);
    assert.equal(resolved, canonical);
    assert.equal(shouldRedirectGamePkg(canonical, resolved), false);
  }
});

test('重复包名：canonical 取字典序最小者并登记重复组', () => {
  const index = buildGamePkgIndex([
    { pkg: 'com.foo.bar' },
    { pkg: 'com.Foo.Bar' },
    { pkg: 'com.Foo.Bar' },
  ]);

  assert.equal(resolveCanonicalGamePkg(index, 'com.foo.bar'), 'com.Foo.Bar');
  assert.equal(resolveCanonicalGamePkg(index, 'COM.FOO.BAR'), 'com.Foo.Bar');
  assert.deepEqual(index.duplicateGroups, [
    { lower: 'com.foo.bar', packages: ['com.Foo.Bar', 'com.foo.bar'] },
  ]);
  // 跳到 canonical 之后不会再次命中跳转条件。
  assert.equal(shouldRedirectGamePkg('com.Foo.Bar', resolveCanonicalGamePkg(index, 'com.Foo.Bar')), false);
});

test('软删除条目与非法包名不进索引', () => {
  const index = buildGamePkgIndex([
    { pkg: 'com.alive.game' },
    { pkg: 'com.deleted.game', is_deleted: 1 },
    { pkg: '   ' },
    { pkg: 'no-dot-pkg' },
  ]);

  assert.equal(resolveCanonicalGamePkg(index, 'com.alive.game'), 'com.alive.game');
  assert.equal(resolveCanonicalGamePkg(index, 'com.deleted.game'), null);
  assert.equal(isCanonicalPackageName('no-dot-pkg'), false);
});

test('目录抓取：按 total/pageSize 翻完全部分页', async () => {
  const pages = {
    1: [{ pkg: 'com.a.one' }, { pkg: 'com.a.two' }],
    2: [{ pkg: 'com.b.one' }, { pkg: 'com.b.two' }],
    3: [{ pkg: 'com.c.one' }],
  };
  const requested = [];
  const fakeFetch = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    requested.push({ page, pageSize: new URL(url).searchParams.get('pageSize') });
    return jsonResponse({
      code: 0,
      message: 'ok',
      data: { page, pageSize: 2, total: 5, list: pages[page] },
    });
  };

  const index = await fetchGamePkgIndex({
    apiBaseUrl: 'https://api.example.test',
    fetchImpl: fakeFetch,
  });

  assert.deepEqual(requested.map((item) => item.page).sort((a, b) => a - b), [1, 2, 3]);
  assert.ok(requested.every((item) => item.pageSize === '1000'));
  for (const pkg of ['com.a.one', 'com.a.two', 'com.b.one', 'com.b.two', 'com.c.one']) {
    assert.equal(resolveCanonicalGamePkg(index, pkg), pkg);
  }
});

test('目录抓取：任一页失败则整体失败，不缓存残缺索引', async () => {
  const fakeFetch = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    if (page === 2) return jsonResponse({ code: 500, message: 'boom', data: null }, 500);
    return jsonResponse({
      code: 0,
      message: 'ok',
      data: { page, pageSize: 1, total: 2, list: [{ pkg: 'com.a.one' }] },
    });
  };

  await assert.rejects(
    fetchGamePkgIndex({ apiBaseUrl: 'https://api.example.test', fetchImpl: fakeFetch }),
    /目录接口失败/,
  );
});

test('索引缓存：失败冷却、并发去重与 TTL 到期重载', async () => {
  let now = 0;
  let calls = 0;
  let fail = true;
  const loader = async () => {
    calls += 1;
    if (fail) throw new Error('upstream down');
    return buildGamePkgIndex([{ pkg: 'com.ProjectMoon.LimbusCompany' }]);
  };
  const realWarn = console.warn;
  console.warn = () => {};
  try {
    const cache = createGamePkgIndexCache(loader, {
      ttlMs: 1000,
      failureBackoffMs: 100,
      now: () => now,
    });

    // 冷却期内第一次失败，第二次直接返回 null 不再打上游。
    assert.equal(await cache.get(), null);
    assert.equal(await cache.get(), null);
    assert.equal(calls, 1);

    now = 101;
    fail = false;
    const index = await cache.get();
    assert.equal(resolveCanonicalGamePkg(index, 'com.projectmoon.limbuscompany'), 'com.ProjectMoon.LimbusCompany');
    assert.equal(calls, 2);

    // 未过期时命中缓存。
    now = 500;
    assert.equal(await cache.get(), index);
    assert.equal(calls, 2);

    // TTL 到期后重载。
    now = 1200;
    assert.ok(await cache.get());
    assert.equal(calls, 3);
  } finally {
    console.warn = realWarn;
  }
});
