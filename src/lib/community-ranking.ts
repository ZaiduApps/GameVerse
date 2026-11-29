import type { CommunityTopicItem } from '@/lib/community-api';
import type { CommunityPost } from '@/types';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOISE_TOPIC_NAME_PATTERN = /^\d{1,6}$/;

function toMs(value?: string | null): number {
  const raw = String(value || '').trim();
  if (!raw) return 0;
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

export function isNoiseCommunityTopic(topic: CommunityTopicItem): boolean {
  const name = String(topic?.name || '').trim();
  if (!name) return true;
  if (topic?.is_official || topic?.is_recommended) return false;
  const type = String(topic?.type || 'general').trim().toLowerCase();
  const postCount = Math.max(0, Number(topic?.post_count || 0));
  if (type === 'general' && postCount <= 1 && NOISE_TOPIC_NAME_PATTERN.test(name)) {
    return true;
  }
  return false;
}

export function calcCommunityTopicHotRankScore(
  topic: CommunityTopicItem,
  nowMs = Date.now(),
): number {
  const activityMs = Math.max(
    toMs(topic.last_activity_at),
    toMs(topic.last_post_at),
  );
  const ageDays = activityMs ? Math.max(0, (nowMs - activityMs) / DAY_MS) : 120;
  const posts = Math.max(0, Number(topic.post_count || 0));
  const followers = Math.max(0, Number(topic.followers_count || 0));
  const heat = Math.max(0, Number(topic.heat_score || 0));
  const recommendedBoost = topic.is_recommended ? 18 : 0;

  const volumeWeight =
    Math.log10(posts + 1) * 28 +
    Math.log10(followers + 1) * 18 +
    Math.log10(heat + 1) * 14 +
    recommendedBoost;
  const decayedVolume = volumeWeight / Math.pow(ageDays / 7 + 1, 0.65);
  const recencyBoost = 90 / Math.pow(ageDays + 1.5, 0.85);
  return decayedVolume + recencyBoost;
}

export function rankHotTopics(
  topics: CommunityTopicItem[],
  options?: {
    excludeIds?: Iterable<string>;
    excludeOfficial?: boolean;
    limit?: number;
    nowMs?: number;
  },
): CommunityTopicItem[] {
  const nowMs = options?.nowMs ?? Date.now();
  const excludeIds = new Set(
    Array.from(options?.excludeIds || [])
      .map((id) => String(id || '').trim())
      .filter(Boolean),
  );
  const deduped = new Map<string, CommunityTopicItem>();

  for (const item of topics || []) {
    const id = String(item?._id || '').trim();
    if (!id) continue;
    const prev = deduped.get(id);
    if (!prev || Number(item.heat_score || 0) >= Number(prev.heat_score || 0)) {
      deduped.set(id, item);
    }
  }

  const filtered = Array.from(deduped.values()).filter((topic) => {
    const id = String(topic._id || '').trim();
    if (excludeIds.has(id)) return false;
    if (options?.excludeOfficial && topic.is_official) return false;
    if (isNoiseCommunityTopic(topic)) return false;
    const postCount = Math.max(0, Number(topic.post_count || 0));
    if (postCount === 0 && !topic.is_official && !topic.is_recommended) return false;
    return true;
  });

  const sorted = filtered.sort((a, b) => {
    const scoreDiff =
      calcCommunityTopicHotRankScore(b, nowMs) -
      calcCommunityTopicHotRankScore(a, nowMs);
    if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
    return Number(b.heat_score || 0) - Number(a.heat_score || 0);
  });

  const limit = options?.limit ? Math.max(1, options.limit) : sorted.length;
  return sorted.slice(0, limit);
}

export function calcCommunityPostHotRankScore(
  post: CommunityPost,
  nowMs = Date.now(),
): number {
  const likes = Math.max(0, Number(post.likesCount || 0));
  const comments = Math.max(0, Number(post.commentsCount || 0));
  const views = Math.min(500, Math.max(0, Number(post.viewsCount || 0)));
  const recommendedBoost = post.isRecommended ? 12 : 0;
  const engagement = likes * 4 + comments * 8 + views * 0.15 + recommendedBoost;

  const publishMs = toMs(post.rawTimestamp);
  const replyMs = toMs(post.lastCommentedAt);
  const anchorMs = Math.max(publishMs, replyMs);
  const activityAgeHours = anchorMs ? Math.max(0, (nowMs - anchorMs) / HOUR_MS) : 24 * 90;
  const baseScore = (engagement + 6) / Math.pow(activityAgeHours + 6, 1.35);

  let replyBonus = 0;
  if (replyMs > 0 && comments > 0) {
    const replyAgeHours = Math.max(0, (nowMs - replyMs) / HOUR_MS);
    if (replyAgeHours <= 72) {
      replyBonus = 18 / Math.pow(replyAgeHours + 2, 1.1);
    }
  }

  return baseScore + replyBonus;
}

export function rankHotPosts(
  posts: CommunityPost[],
  options?: {
    limit?: number;
    nowMs?: number;
  },
): CommunityPost[] {
  const nowMs = options?.nowMs ?? Date.now();
  const deduped = new Map<string, CommunityPost>();

  for (const post of posts || []) {
    const id = String(post?.id || '').trim();
    if (!id) continue;
    const prev = deduped.get(id);
    if (!prev) {
      deduped.set(id, post);
      continue;
    }
    const prevScore = calcCommunityPostHotRankScore(prev, nowMs);
    const nextScore = calcCommunityPostHotRankScore(post, nowMs);
    if (nextScore >= prevScore) {
      deduped.set(id, post);
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    const diff =
      calcCommunityPostHotRankScore(b, nowMs) -
      calcCommunityPostHotRankScore(a, nowMs);
    if (Math.abs(diff) > 0.0001) return diff;
    return toMs(b.lastCommentedAt || b.rawTimestamp) - toMs(a.lastCommentedAt || a.rawTimestamp);
  });

  const limit = options?.limit ? Math.max(1, options.limit) : sorted.length;
  return sorted.slice(0, limit);
}

export function formatRelativeActivityTime(
  isoString?: string | null,
  nowMs = Date.now(),
): string {
  const ts = toMs(isoString);
  if (!ts) return '';
  const diffMs = Math.max(0, nowMs - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return '刚刚';
  if (mins < 60) return `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}天前`;
  const d = new Date(ts);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${month}-${day}`;
}
