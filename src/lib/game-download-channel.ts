import type { ApiDownloadResource } from '@/types';
import { resolveDisplayVersion } from '@/lib/game-version';

type ExtendedChannel = ApiDownloadResource['channel'] & {
  type?: string;
  url_prefix?: string;
  platform_scopes?: string[] | string;
};

/**
 * 渠道判定：客户端下载弹窗使用。
 */

export function resolveDownloadChannelId(resource?: ApiDownloadResource | null): string {
  return String(resource?.channel?._id || resource?.channel_id || '').trim();
}

function collectNormalizedValues(values: unknown[]): string[] {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter(Boolean)
    .map((value) => String(value).trim().toLowerCase());
}

function normalizeScopeTokens(value: unknown): string[] {
  return collectNormalizedValues([value]).flatMap((entry) =>
    entry
      .split(/[\s,|/]+/)
      .map((token) => token.trim())
      .filter(Boolean),
  );
}

/**
 * 判断渠道是否为「AC 盒子 / APKPure 跟随商店最新版本直装」渠道。
 */
export function isAppLatestFollowChannel(resource?: ApiDownloadResource | null): boolean {
  if (!resource) return false;
  const channel = resource.channel as ExtendedChannel | undefined;
  const urlPrefix = String(channel?.url_prefix || '').trim().toLowerCase();
  if (urlPrefix.startsWith('acbox://')) {
    return true;
  }

  const candidates = collectNormalizedValues([
    channel?.code,
    channel?.type,
    channel?.name,
    urlPrefix,
    channel?.description,
  ]);

  const combined = candidates.join(' | ');
  return (
    combined.includes('apkpure') ||
    combined.includes('acbox') ||
    combined.includes('ac_box') ||
    combined.includes('ac盒子') ||
    combined.includes('盒子直装')
  );
}

/**
 * 解析渠道展示版本号：
 * AC 盒子 / APKPure 等跟随最新版本的直装渠道，始终优先跟随商店最新版本。
 */
export function resolveChannelDisplayVersion(
  resource?: ApiDownloadResource | null,
  shopVersion?: string | null,
): string {
  if (isAppLatestFollowChannel(resource)) {
    return resolveDisplayVersion(shopVersion) || resolveDisplayVersion(resource?.version);
  }
  return resolveDisplayVersion(resource?.version);
}

/**
 * 判断渠道版本是否滞后：
 * 跟随最新版本的盒子直装渠道永远不标为滞后。
 */
export function isChannelVersionStale(
  resource?: ApiDownloadResource | null,
  _shopVersion?: string | null,
): boolean {
  if (!resource || isAppLatestFollowChannel(resource)) {
    return false;
  }
  return resource.version_relation === 'stale';
}

function hasAppOnlyMetadata(values: unknown[]): boolean {
  const combined = collectNormalizedValues(values).join(' | ');
  if (!combined) return false;
  return (
    combined.includes('apkpure') ||
    combined.includes('android') ||
    combined.includes('安卓') ||
    combined.includes('apk')
  );
}

/**
 * Web 侧对 APKPure / Android 定向渠道统一先做本地拦截，引导使用 AC 盒子，
 * 避免先发起 getAppDownload 请求后再发现该渠道并不适合当前 Web 端直下。
 */
export function shouldGuideToApp(resource?: ApiDownloadResource | null): boolean {
  if (!resource) return false;
  if (isAppLatestFollowChannel(resource)) return true;

  const channel = resource.channel as ExtendedChannel | undefined;
  if (
    hasAppOnlyMetadata([
      resource.platform_range,
      resource.platform_ranges,
      channel?.platform_range,
      channel?.platform_ranges,
    ])
  ) {
    return true;
  }

  // `platform_scopes` 由管理台显式配置为可用端列表（如 ['android', 'web'] / ['android']）。
  // 只要显式包含 web，Web 端就走常规直下；仅当排除 web 时才拦截到 AC 盒子。
  const platformScopes = normalizeScopeTokens(channel?.platform_scopes);
  if (platformScopes.length > 0) {
    return !platformScopes.includes('web');
  }

  return hasAppOnlyMetadata([
    channel?.code,
    channel?.type,
    channel?.name,
    channel?.url_prefix,
    channel?.description,
  ]);
}

/**
 * 弹窗渠道排序：
 * 1. AC 盒子 / APKPure 跟随最新直装渠道置顶推荐
 * 2. 商店同步版本（current）的直下渠道
 * 3. 其他非滞后直下/常规渠道
 * 4. 滞后（stale）渠道
 * 同层级内保持原有顺序稳定。
 */
export function sortDownloadResourcesForDialog(
  resources: ApiDownloadResource[],
): ApiDownloadResource[] {
  if (!Array.isArray(resources) || resources.length <= 1) {
    return Array.isArray(resources) ? [...resources] : [];
  }

  const getTier = (resource: ApiDownloadResource): number => {
    if (isAppLatestFollowChannel(resource)) return 0;
    if (isChannelVersionStale(resource)) return 3;
    if (!shouldGuideToApp(resource) && resource.version_relation === 'current') return 1;
    return 2;
  };

  return resources
    .map((resource, index) => ({
      resource,
      index,
      tier: getTier(resource),
    }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.resource);
}
