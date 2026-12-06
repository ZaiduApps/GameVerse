import type { ApiDownloadResource } from '@/types';

/**
 * 列表卡「一键下载」入口（#315）的纯逻辑。
 *
 * 卡片只有 pkg，没有渠道 id；302 入口 `/app/[id]/download/[channelId]` 又必须带渠道。
 * 因此卡片统一链到 `/download/app/[pkg]?surface=list`（GameVerse Route Handler）：
 * 那里用现有的 `/game/details` 解析一次主渠道，再 302 进原签发链路——
 * 不新造 interface 接口、不把直链暴露到 HTML。
 *
 * 这里的函数不读 env/Next Runtime，node:test 直接 import。
 */

/** 卡片 CTA 的来源位；interface 的 `DOWNLOAD_SURFACES` 用 `list_card` 承接。 */
export const CARD_DOWNLOAD_SURFACE = 'list';

/** 包名长度上限与 302 入口的 MAX_ID_LENGTH 一致。 */
const PKG_MAX_LENGTH = 160;

/** 包名只允许字母/数字与 `. _ -`；首字符不能是分隔符，避免拼出奇怪的路径。 */
const PKG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;

export function isSafeCardDownloadPkg(value: unknown): boolean {
  const text = String(value ?? '').trim();
  if (!text || text.length > PKG_MAX_LENGTH) return false;
  return PKG_PATTERN.test(text);
}

/** 卡片的下载入口：始终带上 `surface=list`，供签发事件归因（#315）。 */
export function buildCardDownloadHref(pkg: unknown): string | null {
  const text = String(pkg ?? '').trim();
  if (!isSafeCardDownloadPkg(text)) return null;
  return `/download/app/${encodeURIComponent(text)}?surface=${CARD_DOWNLOAD_SURFACE}`;
}

/**
 * 只接受 `surface=list`。其它值一律返回空串：这个参数会决定转发给
 * interface 的 `x-ac-surface` / `x-ac-click-source`，不开放自由文本。
 */
export function readCardDownloadSurface(value: unknown): typeof CARD_DOWNLOAD_SURFACE | '' {
  return String(value ?? '').trim().toLowerCase() === CARD_DOWNLOAD_SURFACE ? CARD_DOWNLOAD_SURFACE : '';
}

type RankableResource = ApiDownloadResource & {
  download_count?: number | null;
  created_at?: string | null;
};

function resourceChannelId(resource: RankableResource): string {
  return String(resource?.channel?._id || resource?.channel_id || '').trim();
}

/**
 * 主渠道与 interface `getUpdatedGames` 的排序口径一致：
 * 正常资源（status=1） > 最新版本 > 下载量 > version_code > 创建时间。
 * 缺渠道的资源直接跳过；一个可用渠道都没有时返回空串。
 */
export function resolvePrimaryCardDownloadChannel(
  resources: ApiDownloadResource[] | null | undefined,
): string {
  const usable = (Array.isArray(resources) ? resources : [])
    .filter((resource): resource is RankableResource => Boolean(resource))
    .filter((resource) => Boolean(resourceChannelId(resource)));
  if (!usable.length) return '';

  const rank = (resource: RankableResource): number[] => [
    resource.status === 1 ? 1 : 0,
    resource.is_latest_version === true ? 1 : 0,
    Number(resource.download_count || 0),
    Number(resource.version_code || 0),
    Date.parse(String(resource.created_at || '')) || 0,
  ];

  let best = usable[0];
  for (const candidate of usable.slice(1)) {
    const left = rank(candidate);
    const right = rank(best);
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] === right[index]) continue;
      if (left[index] > right[index]) best = candidate;
      break;
    }
  }
  return resourceChannelId(best);
}

/**
 * 进入原 302 签发链路的路径。`pkg` 缺 id 时也能用（入口按包名解析），
 * 但优先用详情返回的 `_id`，少一次 pkg→id 的猜测。
 */
export function buildCardDownloadRedirectPath(input: {
  pkg: string;
  appId?: string | null;
  channelId: string;
  surface?: string;
}): string | null {
  const channelId = String(input?.channelId ?? '').trim();
  if (!/^[a-fA-F0-9]{24}$/.test(channelId)) return null;
  const target = String(input?.appId || input?.pkg || '').trim();
  if (!target) return null;
  const base = `/app/${encodeURIComponent(target)}/download/${encodeURIComponent(channelId)}`;
  return input?.surface === CARD_DOWNLOAD_SURFACE ? `${base}?surface=${CARD_DOWNLOAD_SURFACE}` : base;
}
