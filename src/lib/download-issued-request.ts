import type { DownloadIssueResult } from '@/lib/game-download-redirect';

/**
 * 下载 302 入口的上游请求层：带总预算的一次重试。
 *
 * 背景（2026-12-03 晨会）：`/app/[id]/download/[channelId]` 原来单次 fetch、
 * 2500ms 超时、无重试，interface 偶发抖动时用户直接落到失败回跳。这里把
 * 「预算 + 重试 + 失败分类」抽成与 Next Runtime 无关的纯逻辑，`route.ts`
 * 只负责拼参数、注入真实 fetch 并落日志，单测可以直接验证重试次数与预算。
 *
 * 预算口径：
 * - 总预算 2800ms（含 1 次重试），失败态 3 秒内可见；
 * - 首试上限 `min(1500, 剩余预算)`，成功时不多等一毫秒；
 * - 超时 / 网络异常 / HTTP 5xx 用剩余预算重试 1 次；
 * - HTTP 4xx 与业务 code 错误（2xx 但 `code != 0`）不重试。
 */

/** 失败态在 3 秒内可见：2800ms 留出渲染余量。 */
export const DOWNLOAD_ISSUED_TOTAL_BUDGET_MS = 2800;

/** 首试上限；超时后剩余预算给唯一一次重试。 */
export const DOWNLOAD_ISSUED_FIRST_ATTEMPT_MS = 1500;

const MAX_ATTEMPTS = 2;

export type DownloadIssuedFailure =
  | 'timeout'
  | 'network'
  | 'http_5xx'
  | 'http_4xx'
  | 'business';

export type DownloadIssuedAttempt =
  | { kind: 'ok'; payload: unknown }
  | { kind: 'business'; payload: unknown }
  | { kind: 'http_error'; status: number }
  | { kind: 'timeout' }
  | { kind: 'network'; error: string };

/** 测试注入点：一次尝试只关心「还剩多少时间」，真实实现内部建 AbortController。 */
export type DownloadIssuedAttemptFn = (timeoutMs: number) => Promise<DownloadIssuedAttempt>;

export interface DownloadIssuedRequestInput {
  endpoint: string;
  body: Record<string, string>;
  headers: Record<string, string>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** 单测用；生产走默认 fetch 实现。 */
  attempt?: DownloadIssuedAttemptFn;
}

export interface DownloadIssuedRequestOutcome {
  /** 交给 `decideDownloadRedirect` 的结果：保持 `{ok, payload}` 原契约。 */
  result: DownloadIssueResult;
  attempts: number;
  elapsedMs: number;
  /** 最后一次尝试是否被本层超时中断（巡检排查抖动时区分超时与断网）。 */
  aborted: boolean;
  failure?: DownloadIssuedFailure;
  status?: number;
  error?: string;
}

/**
 * 带预算的请求主流程。纯编排：时间来自注入的 `now`，尝试来自注入的
 * `attempt`（默认 `fetch`），因此单测不需要真实等待。
 */
export async function requestDownloadIssuedUrl(
  input: DownloadIssuedRequestInput,
): Promise<DownloadIssuedRequestOutcome> {
  const now = input.now ?? Date.now;
  const attempt = input.attempt ?? buildFetchAttempt(input);
  const startedAt = now();

  let attempts = 0;
  let last: DownloadIssuedAttempt | null = null;

  while (attempts < MAX_ATTEMPTS) {
    const elapsedBefore = now() - startedAt;
    const remaining = DOWNLOAD_ISSUED_TOTAL_BUDGET_MS - elapsedBefore;
    // 首试最多 1500ms；重试只能用首试之后剩下的预算。
    if (remaining <= 0) break;
    const timeoutMs =
      attempts === 0
        ? Math.min(DOWNLOAD_ISSUED_FIRST_ATTEMPT_MS, remaining)
        : remaining;

    attempts += 1;
    try {
      last = await attempt(timeoutMs);
    } catch (error) {
      // 注入实现/运行时意外抛出也按网络异常处理：下载入口不允许裸崩。
      last = {
        kind: 'network',
        error: error instanceof Error ? error.message : String(error),
      };
    }

    if (last.kind === 'ok' || last.kind === 'business') break;
    // 4xx 是请求本身的问题，重试不会变好；业务 code 错误同理。
    if (last.kind === 'http_error' && last.status < 500) break;
    if (attempts >= MAX_ATTEMPTS) break;
  }

  const elapsedMs = Math.max(0, now() - startedAt);
  return toOutcome(last, attempts, elapsedMs);
}

function toOutcome(
  last: DownloadIssuedAttempt | null,
  attempts: number,
  elapsedMs: number,
): DownloadIssuedRequestOutcome {
  if (last?.kind === 'ok') {
    return { result: { ok: true, payload: last.payload }, attempts, elapsedMs, aborted: false };
  }
  if (last?.kind === 'business') {
    // 业务错误保留 payload：失败分类仍由 `classifyDownloadIssueFailure` 决定。
    return {
      result: { ok: true, payload: last.payload },
      attempts,
      elapsedMs,
      aborted: false,
      failure: 'business',
    };
  }
  if (last?.kind === 'http_error') {
    return {
      result: { ok: false },
      attempts,
      elapsedMs,
      aborted: false,
      failure: last.status >= 500 ? 'http_5xx' : 'http_4xx',
      status: last.status,
    };
  }
  if (last?.kind === 'network') {
    return {
      result: { ok: false },
      attempts,
      elapsedMs,
      aborted: false,
      failure: 'network',
      error: last.error,
    };
  }
  if (last?.kind === 'timeout') {
    return {
      result: { ok: false },
      attempts,
      elapsedMs,
      aborted: true,
      failure: 'timeout',
    };
  }
  // 预算在首试之前就耗尽（理论上不会发生，保留确定性兜底）。
  return {
    result: { ok: false },
    attempts,
    elapsedMs,
    aborted: false,
    failure: 'timeout',
  };
}

/** 默认尝试：一次 POST，`timeoutMs` 到点 abort。 */
function buildFetchAttempt(
  input: DownloadIssuedRequestInput,
): DownloadIssuedAttemptFn {
  const fetchImpl = input.fetchImpl ?? fetch;
  return async (timeoutMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(input.endpoint, {
        method: 'POST',
        // 302 的签发/计数每次都必须真的打到 interface，不能被缓存。
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...input.headers,
        },
        body: JSON.stringify(input.body),
      });

      if (!response.ok) {
        return { kind: 'http_error' as const, status: response.status };
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch (error) {
        return controller.signal.aborted
          ? { kind: 'timeout' as const }
          : {
              kind: 'network' as const,
              error: error instanceof Error ? error.message : String(error),
            };
      }

      const code =
        payload && typeof payload === 'object'
          ? (payload as { code?: unknown }).code
          : undefined;
      if (code !== undefined && Number(code) !== 0) {
        return { kind: 'business' as const, payload };
      }
      return { kind: 'ok' as const, payload };
    } catch (error) {
      return controller.signal.aborted
        ? { kind: 'timeout' as const }
        : {
            kind: 'network' as const,
            error: error instanceof Error ? error.message : String(error),
          };
    } finally {
      clearTimeout(timer);
    }
  };
}
