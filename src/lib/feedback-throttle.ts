export interface FeedbackThrottleOptions {
  cooldownMs?: number;
  windowMs?: number;
  maxPerWindow?: number;
}

export type FeedbackThrottleResult =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'cooldown' | 'burst';
      retryAfterSec: number;
      message: string;
    };

const DEFAULT_COOLDOWN_MS = 30_000;
const DEFAULT_WINDOW_MS = 120_000;
const DEFAULT_MAX_PER_WINDOW = 3;
const STORAGE_KEY_PREFIX = 'acbox:feedback-throttle:';
const MAX_RETENTION_MS = 10 * 60_000;

const memoryStore = new Map<string, number[]>();

function getStorageKey(actionKey: string): string {
  return `${STORAGE_KEY_PREFIX}${String(actionKey || 'default').trim()}`;
}

function normalizeTimestamps(raw: unknown, now: number): number[] {
  if (!Array.isArray(raw)) return [];
  const cutoff = now - MAX_RETENTION_MS;
  return raw
    .map((item) => Number(item))
    .filter((ts) => Number.isFinite(ts) && ts > cutoff && ts <= now + 5_000)
    .sort((a, b) => a - b);
}

function readTimestamps(actionKey: string, now: number): number[] {
  const key = getStorageKey(actionKey);
  if (typeof window !== 'undefined') {
    try {
      const storage = window.sessionStorage;
      if (storage) {
        const raw = storage.getItem(key);
        if (raw) {
          const parsed = normalizeTimestamps(JSON.parse(raw), now);
          memoryStore.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // sessionStorage 不可用时静默回退内存存储
    }
  }
  return normalizeTimestamps(memoryStore.get(key), now);
}

function writeTimestamps(actionKey: string, timestamps: number[], now: number): void {
  const key = getStorageKey(actionKey);
  const normalized = normalizeTimestamps(timestamps, now);
  memoryStore.set(key, normalized);

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.setItem(key, JSON.stringify(normalized));
    } catch {
      // 忽略写入异常，保证调用方永不抛错
    }
  }
}

/**
 * 检查反馈提交是否受冷却时间或突发次数限制。
 */
export function checkFeedbackThrottle(
  actionKey: string,
  options?: FeedbackThrottleOptions,
): FeedbackThrottleResult {
  const now = Date.now();
  const cooldownMs = Math.max(0, options?.cooldownMs ?? DEFAULT_COOLDOWN_MS);
  const windowMs = Math.max(0, options?.windowMs ?? DEFAULT_WINDOW_MS);
  const maxPerWindow = Math.max(1, options?.maxPerWindow ?? DEFAULT_MAX_PER_WINDOW);

  const timestamps = readTimestamps(actionKey, now);

  if (cooldownMs > 0 && timestamps.length > 0) {
    const lastAt = timestamps[timestamps.length - 1];
    const elapsed = now - lastAt;
    if (elapsed < cooldownMs) {
      const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
      return {
        allowed: false,
        reason: 'cooldown',
        retryAfterSec,
        message: `操作过于频繁，请在 ${retryAfterSec} 秒后再试`,
      };
    }
  }

  if (windowMs > 0) {
    const windowStart = now - windowMs;
    const inWindow = timestamps.filter((ts) => ts > windowStart);
    if (inWindow.length >= maxPerWindow) {
      const oldest = inWindow[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return {
        allowed: false,
        reason: 'burst',
        retryAfterSec,
        message: `短时间内提交次数过多，请在 ${retryAfterSec} 秒后再试`,
      };
    }
  }

  return { allowed: true };
}

/**
 * 记录一次成功的反馈提交时间戳，用于后续节流判断。
 */
export function recordFeedbackSubmission(actionKey: string): void {
  const now = Date.now();
  const existing = readTimestamps(actionKey, now);
  existing.push(now);
  writeTimestamps(actionKey, existing, now);
}
