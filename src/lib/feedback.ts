import { trackedApiFetch } from '@/lib/api';

type FeedbackUserLike = {
  _id?: string;
  email?: string;
  name?: string;
  username?: string;
};

export function buildFeedbackCommonFields(
  user?: FeedbackUserLike,
  refUrl?: null | string,
) {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return {
    user_id: user?._id || '',
    nickname: user?.name || user?.username || '游客',
    contact: user?.email || '',
    clientType: 'Web',
    clientVersion: process.env.NEXT_PUBLIC_CLIENT_VERSION || '',
    osVersion: userAgent,
    deviceModel: typeof navigator !== 'undefined' ? navigator.platform : '',
    userAgent,
    ipAddress: '',
    ref_url: refUrl || (typeof window !== 'undefined' ? window.location.href : ''),
  };
}

export interface ResourceUnavailableFeedbackInput {
  resourceId?: string | null;
  channelId?: string | null;
  channelName?: string | null;
  channelCode?: string | null;
  gameId?: string | null;
  gameName?: string | null;
  pkg?: string | null;
  version?: string | null;
  refUrl?: string | null;
  user?: FeedbackUserLike;
}

export function buildResourceUnavailablePayload(
  input: ResourceUnavailableFeedbackInput,
): Record<string, unknown> {
  const resourceId = String(input.resourceId || '').trim();
  const channelId = String(input.channelId || '').trim();
  const gameId = String(input.gameId || '').trim();
  const gameName = String(input.gameName || '').trim();
  const pkg = String(input.pkg || '').trim();
  const channelName = String(input.channelName || '').trim();
  const channelCode = String(input.channelCode || '').trim();
  const version = String(input.version || '').trim();

  const descriptionLines = [
    '用户一键反馈下载渠道资源不可用',
    `游戏：${gameName || '未知游戏'}${pkg ? ` (${pkg})` : ''}`,
    `渠道：${channelName || '未知渠道'}${channelCode ? ` [${channelCode}]` : ''}`,
    resourceId ? `资源ID：${resourceId}` : '',
    channelId ? `渠道ID：${channelId}` : '',
    gameId ? `游戏ID：${gameId}` : '',
    version ? `展示版本：${version}` : '',
  ].filter(Boolean);

  return {
    type: 'broken',
    target_id: resourceId || channelId || gameId,
    title: `资源不可用反馈：${gameName || pkg || '未知游戏'} - ${channelName || '未知渠道'}`,
    description: descriptionLines.join('\n'),
    ...buildFeedbackCommonFields(input.user, input.refUrl),
  };
}

export class FeedbackSubmitError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'FeedbackSubmitError';
    this.status = status;
  }
}

export async function submitFeedbackTicket(
  payload: Record<string, unknown>,
  token?: null | string,
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await trackedApiFetch('/feedbacks', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.code !== 0) {
    const serverMessage = typeof json?.message === 'string' ? json.message.trim() : '';
    if (res.status === 429) {
      throw new FeedbackSubmitError(serverMessage || '提交过于频繁，请稍后再试', 429);
    }
    if (res.status === 409) {
      throw new FeedbackSubmitError(serverMessage || '您近期已提交过该反馈，请勿重复提交', 409);
    }
    throw new FeedbackSubmitError(serverMessage || `HTTP ${res.status}`, res.status);
  }
}
