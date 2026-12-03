import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  DOWNLOAD_ISSUED_FIRST_ATTEMPT_MS,
  DOWNLOAD_ISSUED_TOTAL_BUDGET_MS,
  requestDownloadIssuedUrl,
} from '../src/lib/download-issued-request.ts';
import { decideDownloadRedirect } from '../src/lib/game-download-redirect.ts';

const readSource = (relativePath) =>
  readFile(new URL(relativePath, import.meta.url), 'utf8');

const ENDPOINT = 'https://api.example.com/game/getAppDownload';

function fakeClock() {
  let now = 0;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
  };
}

function request(overrides = {}) {
  return requestDownloadIssuedUrl({
    endpoint: ENDPOINT,
    body: { pkg: 'com.demo.game', channel_id: '67f000000000000000000333' },
    headers: {},
    ...overrides,
  });
}

test('首试成功只发一次请求，成功路径不加额外等待', async () => {
  const calls = [];
  const outcome = await request({
    now: () => 0,
    attempt: async (timeoutMs) => {
      calls.push(timeoutMs);
      return { kind: 'ok', payload: { url: 'https://cdn.example.com/a.apk' } };
    },
  });

  assert.deepEqual(calls, [DOWNLOAD_ISSUED_FIRST_ATTEMPT_MS]);
  assert.equal(outcome.attempts, 1);
  assert.equal(outcome.elapsedMs, 0);
  assert.equal(outcome.aborted, false);
  assert.equal(outcome.failure, undefined);
  assert.deepEqual(outcome.result, {
    ok: true,
    payload: { url: 'https://cdn.example.com/a.apk' },
  });
});

test('超时后重试成功：2 次请求，重试只用剩余预算且总耗时 ≤ 2800ms', async () => {
  const clock = fakeClock();
  const calls = [];
  const outcome = await request({
    now: clock.now,
    attempt: async (timeoutMs) => {
      calls.push(timeoutMs);
      if (calls.length === 1) {
        clock.advance(timeoutMs);
        return { kind: 'timeout' };
      }
      return { kind: 'ok', payload: { url: 'https://cdn.example.com/a.apk' } };
    },
  });

  assert.deepEqual(calls, [1500, 1300]);
  assert.equal(outcome.attempts, 2);
  assert.equal(outcome.result.ok, true);
  assert.equal(outcome.aborted, false);
  assert.ok(outcome.elapsedMs <= DOWNLOAD_ISSUED_TOTAL_BUDGET_MS);
});

test('两次超时：回失败结果，attempts=2 且预算封顶 2800ms', async () => {
  const clock = fakeClock();
  const calls = [];
  const outcome = await request({
    now: clock.now,
    attempt: async (timeoutMs) => {
      calls.push(timeoutMs);
      clock.advance(timeoutMs);
      return { kind: 'timeout' };
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(outcome.attempts, 2);
  assert.deepEqual(outcome.result, { ok: false });
  assert.equal(outcome.failure, 'timeout');
  assert.equal(outcome.aborted, true);
  assert.equal(outcome.elapsedMs, DOWNLOAD_ISSUED_TOTAL_BUDGET_MS);
  assert.ok(outcome.elapsedMs <= 2800);
});

test('HTTP 4xx 不重试', async () => {
  const calls = [];
  const outcome = await request({
    now: () => 0,
    attempt: async () => {
      calls.push(1);
      return { kind: 'http_error', status: 404 };
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(outcome.attempts, 1);
  assert.deepEqual(outcome.result, { ok: false });
  assert.equal(outcome.failure, 'http_4xx');
  assert.equal(outcome.status, 404);
});

test('HTTP 5xx 重试一次', async () => {
  const calls = [];
  const outcome = await request({
    now: () => 0,
    attempt: async () => {
      calls.push(1);
      return calls.length === 1
        ? { kind: 'http_error', status: 502 }
        : { kind: 'ok', payload: { url: 'https://cdn.example.com/a.apk' } };
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(outcome.attempts, 2);
  assert.equal(outcome.result.ok, true);
});

test('业务 code 错误（2xx 但 code != 0）不重试，payload 原样交给失败分类', async () => {
  const calls = [];
  const payload = { code: 404, message: '资源不存在' };
  const outcome = await request({
    now: () => 0,
    attempt: async () => {
      calls.push(1);
      return { kind: 'business', payload };
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(outcome.attempts, 1);
  assert.equal(outcome.result.ok, true);
  assert.deepEqual(outcome.result.payload, payload);
  assert.equal(outcome.failure, 'business');

  const decision = await decideDownloadRedirect({
    id: 'com.demo.game',
    channelId: '67f000000000000000000333',
    requestIssuedUrl: () => Promise.resolve(outcome.result),
  });
  assert.deepEqual(decision, {
    kind: 'redirect',
    location: '/app/com.demo.game?download_error=1&download_error_reason=resource',
  });
});

test('网络异常也走一次重试', async () => {
  const calls = [];
  const outcome = await request({
    now: () => 0,
    attempt: async () => {
      calls.push(1);
      return { kind: 'network', error: 'ECONNRESET' };
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(outcome.attempts, 2);
  assert.equal(outcome.failure, 'network');
  assert.equal(outcome.error, 'ECONNRESET');
});

test('首试就耗尽预算时不再发起第二次请求', async () => {
  const clock = fakeClock();
  let calls = 0;
  const outcome = await request({
    now: clock.now,
    attempt: async (timeoutMs) => {
      calls += 1;
      clock.advance(timeoutMs + 1300);
      return { kind: 'timeout' };
    },
  });

  assert.equal(calls, 1);
  assert.equal(outcome.attempts, 1);
  assert.equal(outcome.aborted, true);
});

test('默认真实请求层：4xx 单次、5xx 重试，且请求体/来源头原样下发', async () => {
  const seen = [];
  const notFound = await request({
    now: () => 0,
    headers: { 'x-ac-surface': 'detail_ssr' },
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  assert.equal(seen.length, 1);
  assert.equal(notFound.attempts, 1);
  assert.equal(seen[0].url, ENDPOINT);
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.cache, 'no-store');
  assert.equal(seen[0].init.headers['x-ac-surface'], 'detail_ssr');
  assert.equal(seen[0].init.headers['content-type'], 'application/json');
  assert.equal(
    seen[0].init.body,
    JSON.stringify({ pkg: 'com.demo.game', channel_id: '67f000000000000000000333' }),
  );

  let attempts = 0;
  const recovered = await request({
    now: () => 0,
    fetchImpl: async () => {
      attempts += 1;
      return attempts === 1
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ url: 'https://cdn.example.com/a.apk' }) };
    },
  });
  assert.equal(attempts, 2);
  assert.equal(recovered.result.ok, true);
});

test('route 把失败聚合日志补齐 attempts/elapsed_ms/outcome（源码级）', async () => {
  const routeSource = await readSource(
    '../src/app/app/[id]/download/[channelId]/route.ts',
  );

  assert.match(routeSource, /'\[download-redirect\] interface request failed'/);
  assert.match(routeSource, /attempts: issued\?\.attempts \?\? 0/);
  assert.match(routeSource, /elapsed_ms: issued\?\.elapsedMs \?\? 0/);
  assert.match(routeSource, /aborted: issued\?\.aborted \?\? false/);
  assert.match(routeSource, /outcome: 'error_page'/);
  assert.match(routeSource, /outcome: 'success'/);
});
