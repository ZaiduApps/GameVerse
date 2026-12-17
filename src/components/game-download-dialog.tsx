'use client';

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Flag,
  Gamepad2,
  Globe,
  Loader2,
  ShieldCheck,
  Smartphone,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogClose } from '@/components/ui/dialog';
import { AppModal, AppModalNotice } from '@/components/ui/app-modal';
import DownloadFailureAlert from '@/components/download-failure-alert';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/hooks/use-toast';
import {
  reportDownloadClick,
  reportDownloadFailure,
  reportDownloadStart,
} from '@/lib/download-click-tracking';
import {
  FeedbackSubmitError,
  buildResourceUnavailablePayload,
  submitFeedbackTicket,
} from '@/lib/feedback';
import {
  checkFeedbackThrottle,
  isFeedbackOnCooldown,
  recordFeedbackSubmission,
} from '@/lib/feedback-throttle';
import {
  isAppLatestFollowChannel,
  isChannelVersionStale,
  resolveChannelDisplayVersion,
  resolveDownloadChannelId,
  shouldGuideToApp,
  sortDownloadResourcesForDialog,
} from '@/lib/game-download-channel';
import {
  requestDownloadUrl,
  type DownloadFailureReasonKind,
} from '@/lib/download-request';
import {
  pickDownloadBackupTarget,
  pickDownloadRetryTarget,
} from '@/lib/download-retry';
import { formatFileSize } from '@/lib/game-detail-jsonld';
import type { GameSourceInfo } from '@/lib/game-source-link';
import { resolveDisplayVersion } from '@/lib/game-version';
import { cn } from '@/lib/utils';
import type { ApiDownloadResource, CardConfigItem } from '@/types';
import AppDownloadGuideDialog from '@/components/app-download-guide-dialog';

interface GameDownloadDialogProps {
  resources: ApiDownloadResource[];
  appId?: string;
  pkg?: string | null;
  gameName?: string;
  gameIcon?: string;
  shopVersion?: string;
  downloadNotices?: CardConfigItem[];
  sourceInfo?: GameSourceInfo | null;
  triggerClassName?: string;
  triggerLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

const iconMap: Record<string, React.ReactNode> = {
  app_store: <Smartphone className="h-5 w-5 text-muted-foreground" />,
  google_play: <Store className="h-5 w-5 text-muted-foreground" />,
  official_site: <Globe className="h-5 w-5 text-muted-foreground" />,
  taptap: <Gamepad2 className="h-5 w-5 text-muted-foreground" />,
  third_party: <Gamepad2 className="h-5 w-5 text-muted-foreground" />,
};

function formatVersionBadge(version: string): string {
  const clean = version.trim().replace(/^v/i, '');
  return clean ? `v${clean}` : '';
}

export default function GameDownloadDialog({
  resources,
  appId,
  pkg,
  gameName,
  gameIcon,
  shopVersion,
  downloadNotices,
  sourceInfo,
  triggerClassName,
  triggerLabel,
  open,
  onOpenChange,
  hideTrigger = false,
}: GameDownloadDialogProps) {
  const { token, user } = useAuth();
  const { toast } = useToast();
  const [loadingChannelId, setLoadingChannelId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedChannelId, setFailedChannelId] = useState<string | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [gameIconFailed, setGameIconFailed] = useState(false);
  const [failedChannelIcons, setFailedChannelIcons] = useState<Record<string, boolean>>({});
  const [reportingKey, setReportingKey] = useState<string | null>(null);
  const [reportedResources, setReportedResources] = useState<Record<string, boolean>>({});
  const emptyChannelsReported = useRef(false);

  useEffect(() => {
    setGameIconFailed(false);
  }, [gameIcon]);

  useEffect(() => {
    setFailedChannelIcons({});
  }, [resources]);

  useEffect(() => {
    if (!open || !resources || resources.length === 0) return;
    const sorted = sortDownloadResourcesForDialog(resources);
    const hydrated: Record<string, boolean> = {};
    sorted.forEach((resource, index) => {
      const channelId = resolveDownloadChannelId(resource);
      const reportKey = resource._id || channelId || `channel-${index}`;
      const throttleKey = `resource_broken:${resource._id || channelId || reportKey}`;
      if (isFeedbackOnCooldown(throttleKey)) {
        hydrated[reportKey] = true;
      }
    });
    if (Object.keys(hydrated).length > 0) {
      setReportedResources((prev) => ({ ...prev, ...hydrated }));
    }
  }, [open, resources]);

  /**
   * 打开弹窗却没有任何可点渠道（待决策 #140/#144）：这不是「点了没反应」，
   * 而是一个明确的失败态。每个打开周期最多上报一次，避免重复渲染刷事件。
   */
  const reportEmptyChannels = useCallback(() => {
    if (emptyChannelsReported.current) return;
    emptyChannelsReported.current = true;
    reportDownloadFailure({
      appId,
      pkg,
      pump: 'web_detail_dialog',
      stage: 'select_channel',
      reason: '当前没有可用的下载渠道',
      reasonKind: 'no_channel',
    });
  }, [appId, pkg]);

  useEffect(() => {
    if (open === true && (!resources || resources.length === 0)) {
      reportEmptyChannels();
    }
  }, [open, resources, reportEmptyChannels]);

  const handleDownloadClick = async (resource: ApiDownloadResource) => {
    const clickStartedAt = Date.now();
    const channelId = resolveDownloadChannelId(resource);
    const channelName = String(resource.channel?.name || '').trim();

    // 本次点击的 dedupe_key：点击、服务端签发、失败回执共用，三条事件才能对齐（#131）。
    // 参数缺失时还没产生点击，保持 null，失败回执不带键。
    let intentKey: string | null = null;

    // 失败一律：可见提示 + 记下失败渠道 + fail_reason 归因，不阻断换渠道重试。
    const fail = (
      message: string,
      reasonCode?: string | number | null,
      reasonKind?: DownloadFailureReasonKind,
    ) => {
      setError(message);
      setFailedChannelId(channelId || null);
      reportDownloadFailure({
        appId,
        pkg,
        channelId,
        channelCode: resource.channel?.code,
        channelName,
        pump: 'web_detail_dialog',
        stage: 'request_download_url',
        reason: message,
        reasonCode,
        reasonKind,
        dedupeKey: intentKey,
      });
    };

    if ((!appId && !pkg) || !channelId) {
      fail('下载参数缺失，请刷新页面后重试', 'missing_params', 'no_channel');
      return;
    }

    if (shouldGuideToApp(resource)) {
      setError(null);
      setIsGuideOpen(true);
      return;
    }

    // 用户真实点击了某个可直下渠道 → 客户端声明一次点击意图（服务端按 event_id 去重）。
    // 不阻塞跳转：上报失败静默，下载可用性优先。来源维度（#145）显式传 detail，
    // 不按当前 URL 猜，免得分不清列表卡与详情页。
    intentKey = reportDownloadClick({
      appId,
      pkg,
      channelId,
      surface: 'detail_dialog',
      source: 'detail',
    });

    setLoadingChannelId(channelId);
    setError(null);
    setFailedChannelId(null);

    try {
      const result = await requestDownloadUrl({
        appId,
        pkg,
        channelId,
        channelName,
        dedupeKey: intentKey,
        source: 'detail',
      });
      if (result.ok) {
        // 拿到地址、真正开始跳转时点上报 start；失败不打断跳转。
        reportDownloadStart({
          appId,
          pkg,
          channelId,
          surface: 'detail_dialog',
          dedupeKey: intentKey,
          startMs: Date.now() - clickStartedAt,
        });
        const opened = window.open(result.url, '_blank');
        if (opened) {
          opened.opener = null;
        } else {
          // 被浏览器/WebView 拦截弹窗时改为当前页跳转，避免点击无反应。
          window.location.assign(result.url);
        }
        return;
      }
      fail(result.message, result.reasonCode, result.reasonKind);
    } finally {
      setLoadingChannelId(null);
    }
  };

  const handleReportUnavailable = async (
    resource: ApiDownloadResource,
    reportKey: string,
    channelId: string,
    channelName: string,
    displayVersion: string,
  ) => {
    if (reportingKey !== null || reportedResources[reportKey]) {
      return;
    }

    const throttleKey = `resource_broken:${resource._id || channelId || reportKey}`;
    const throttle = checkFeedbackThrottle(throttleKey);
    if (!throttle.allowed) {
      toast({
        title: '操作过于频繁',
        description: throttle.message,
        variant: 'destructive',
      });
      return;
    }

    setReportingKey(reportKey);
    try {
      const payload = buildResourceUnavailablePayload({
        resourceId: resource._id,
        channelId,
        channelName,
        channelCode: resource.channel?.code,
        gameId: appId,
        gameName,
        pkg,
        version: displayVersion,
        user: user || undefined,
      });
      await submitFeedbackTicket(payload, token || undefined);
      recordFeedbackSubmission(throttleKey);
      setReportedResources((prev) => ({ ...prev, [reportKey]: true }));
      toast({
        title: '已反馈资源不可用',
        description: `感谢反馈，我们会尽快核查「${channelName || '该渠道'}」。`,
      });
    } catch (err) {
      if (err instanceof FeedbackSubmitError && err.status === 409) {
        recordFeedbackSubmission(throttleKey);
        setReportedResources((prev) => ({ ...prev, [reportKey]: true }));
        toast({
          title: '已收到您的反馈',
          description: err.message,
        });
        return;
      }
      if (err instanceof FeedbackSubmitError && err.status === 429) {
        toast({
          title: '操作过于频繁',
          description: err.message,
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: '反馈提交失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setReportingKey(null);
    }
  };

  const retryTarget = pickDownloadRetryTarget(resources, failedChannelId);
  const backupTarget = pickDownloadBackupTarget(resources, failedChannelId);
  const resolvedShopVersion = resolveDisplayVersion(shopVersion);
  const sortedResources = sortDownloadResourcesForDialog(resources || []);
  const firstDirectResourceId = sortedResources.find(
    (item) => !shouldGuideToApp(item) && !isChannelVersionStale(item, resolvedShopVersion),
  )?._id;
  const hasGameIcon = Boolean(gameIcon && !gameIconFailed);

  const modalDescription = gameName
    ? `${gameName}${resolvedShopVersion ? ` · 商店版本 ${formatVersionBadge(resolvedShopVersion)}` : ''}，请选择偏好的下载方式`
    : '请选择您偏好的下载方式，点击渠道即可开始下载。';

  return (
    <>
      <AppModal
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setError(null);
            setFailedChannelId(null);
            emptyChannelsReported.current = false;
          } else if (!resources || resources.length === 0) {
            reportEmptyChannels();
          }
          onOpenChange?.(nextOpen);
        }}
        trigger={
          !hideTrigger ? (
            <Button
              size="lg"
              className={`w-full md:w-auto btn-interactive ${triggerClassName || ''}`}
              data-acbox-action="game_download_open"
              data-acbox-label={triggerLabel || '获取游戏'}
            >
              <Download className="mr-2 h-5 w-5" />
              {triggerLabel || '获取游戏'}
            </Button>
          ) : undefined
        }
        size="lg"
        icon={
          hasGameIcon ? (
            <div className="relative h-10 w-10 overflow-hidden rounded-[11px]">
              <Image
                src={gameIcon as string}
                alt={gameName ? `${gameName} 图标` : '游戏图标'}
                fill
                sizes="40px"
                className="object-cover"
                onError={() => setGameIconFailed(true)}
              />
            </div>
          ) : (
            <Download className="h-5 w-5" />
          )
        }
        iconTone={hasGameIcon ? 'neutral' : 'primary'}
        title="选择下载渠道"
        description={modalDescription}
        headerExtra={
          sourceInfo ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>来源：{sourceInfo.label}</span>
              {sourceInfo.repoUrl ? (
                <a
                  className="underline decoration-dotted underline-offset-2 hover:text-foreground"
                  href={sourceInfo.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  GitHub 仓库
                </a>
              ) : null}
              <span>遵循 {sourceInfo.license} 许可</span>
            </p>
          ) : undefined
        }
        footer={
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-tone-green" aria-hidden="true" />
              <span>点击渠道后自动获取直链</span>
              <span aria-hidden="true">·</span>
              <Link
                href="/help/install"
                className="font-medium text-primary hover:underline"
              >
                安装遇到问题？
              </Link>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                variant="secondary"
                disabled={loadingChannelId !== null}
                data-acbox-action="game_download_close"
                data-acbox-label="关闭下载渠道弹窗"
              >
                关闭
              </Button>
            </DialogClose>
          </>
        }
      >
        <div className="space-y-4">
          {downloadNotices && downloadNotices.length > 0 ? (
            <div className="space-y-2">
              {downloadNotices.map((notice) => (
                <AppModalNotice
                  key={notice._id}
                  tone="amber"
                  icon={<AlertTriangle className="h-4 w-4" />}
                  title={notice.content.title}
                >
                  {notice.content.text}
                  {notice.content.html ? (
                    <div
                      dangerouslySetInnerHTML={{ __html: notice.content.html }}
                    />
                  ) : null}
                </AppModalNotice>
              ))}
            </div>
          ) : null}

          <div className="grid gap-2.5">
            {sortedResources.length > 0 ? (
              sortedResources.map((resource, index) => {
                const channelId = resolveDownloadChannelId(resource);
                const channelName = String(resource.channel?.name || '').trim() || '未知渠道';
                const loading = loadingChannelId === channelId;
                const guideToApp = shouldGuideToApp(resource);
                const isFeatured = isAppLatestFollowChannel(resource);
                const isStale = isChannelVersionStale(resource, resolvedShopVersion);
                const isRecommended = !guideToApp && !isStale && resource._id === firstDirectResourceId;
                const channelVersion = resolveChannelDisplayVersion(resource, resolvedShopVersion);
                const isVersionSynced =
                  isFeatured && Boolean(resolvedShopVersion) && channelVersion === resolvedShopVersion;
                const channelSize = formatFileSize(resource.size);
                const iconKey = resource._id || channelId || resource.channel?.icon || '';
                const showChannelIcon = Boolean(
                  resource.channel?.icon && !failedChannelIcons[iconKey],
                );
                const reportKey = resource._id || channelId || `channel-${index}`;
                const isReporting = reportingKey === reportKey;
                const isReported = Boolean(reportedResources[reportKey]);

                const trustCue = isFeatured
                  ? '自动跟随商店最新版本 · 一键直装'
                  : isStale
                    ? '该渠道版本可能落后于商店版本'
                    : guideToApp
                      ? '推荐使用 AC 盒子获取并安装'
                      : '官方源校验 · 点击自动获取直链';

                return (
                  <div
                    key={reportKey}
                    className={cn(
                      'overflow-hidden rounded-xl border transition-colors',
                      isFeatured
                        ? 'border-primary/40 bg-primary/[0.04] hover:border-primary/65'
                        : 'border-border/60 bg-background/60 hover:border-primary/45',
                    )}
                  >
                    <button
                      type="button"
                      className="group flex w-full items-center gap-3 p-3.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-60"
                      disabled={loadingChannelId !== null}
                      data-acbox-action="game_download_channel_click"
                      data-acbox-label={channelName}
                      onClick={() => handleDownloadClick(resource)}
                    >
                      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/60 bg-muted/50">
                        {loading ? (
                          <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        ) : showChannelIcon ? (
                          <Image
                            src={resource.channel?.icon as string}
                            alt={resource.channel?.name || 'channel'}
                            fill
                            sizes="40px"
                            className="object-contain p-1.5"
                            onError={() =>
                              setFailedChannelIcons((prev) => ({
                                ...prev,
                                [iconKey]: true,
                              }))
                            }
                          />
                        ) : (
                          iconMap[resource.channel?.code || ''] || (
                            <Download className="h-5 w-5 text-muted-foreground" />
                          )
                        )}
                      </span>

                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[15px] font-semibold text-foreground transition-colors group-hover:text-primary">
                            {channelName}
                          </span>
                          {isFeatured ? (
                            <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                              重点推荐
                            </span>
                          ) : null}
                          {guideToApp ? (
                            <span className="inline-flex items-center rounded-full border border-tone-blue/25 bg-tone-blue/10 px-2 py-0.5 text-xs font-medium text-tone-blue">
                              AC 盒子直装
                            </span>
                          ) : null}
                          {isVersionSynced ? (
                            <span className="inline-flex items-center rounded-full border border-tone-green/25 bg-tone-green/10 px-2 py-0.5 text-xs font-medium text-tone-green">
                              同步最新
                            </span>
                          ) : null}
                          {isRecommended ? (
                            <span className="inline-flex items-center rounded-full border border-tone-green/25 bg-tone-green/10 px-2 py-0.5 text-xs font-medium text-tone-green">
                              推荐渠道
                            </span>
                          ) : null}
                          {isStale ? (
                            <span
                              className="inline-flex items-center rounded-full border border-tone-amber/25 bg-tone-amber/10 px-2 py-0.5 text-xs font-medium text-tone-amber"
                              title="该渠道资源版本落后于商店版本，下载到的仍是旧包"
                            >
                              资源滞后
                            </span>
                          ) : null}
                        </span>

                        {resource.channel?.description ? (
                          <span className="block truncate text-xs text-muted-foreground">
                            {resource.channel.description}
                          </span>
                        ) : null}

                        {channelVersion || channelSize ? (
                          <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {channelVersion ? (
                              <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground">
                                {formatVersionBadge(channelVersion)}
                              </span>
                            ) : null}
                            {channelSize ? (
                              <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                {channelSize}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </span>

                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors',
                          isFeatured
                            ? 'border-primary/30 bg-primary/15 text-primary group-hover:bg-primary group-hover:text-white'
                            : guideToApp
                              ? 'border-tone-blue/25 bg-tone-blue/10 text-tone-blue group-hover:bg-tone-blue/15'
                              : 'border-primary/25 bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white',
                        )}
                      >
                        {loading ? (
                          '获取中…'
                        ) : isFeatured ? (
                          <>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>推荐直装</span>
                          </>
                        ) : guideToApp ? (
                          <>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>获取</span>
                          </>
                        ) : (
                          <>
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>下载</span>
                          </>
                        )}
                      </span>
                    </button>

                    {/* 底部工具条：与顶部渠道按钮分离，避免嵌套 button */}
                    <div className="flex items-center justify-between gap-2 border-t border-border/50 bg-muted/25 px-3.5 py-2">
                      <span className="min-w-0 truncate text-xs text-muted-foreground">
                        {trustCue}
                      </span>
                      <button
                        type="button"
                        disabled={isReporting || isReported}
                        data-acbox-action="game_download_resource_report"
                        aria-label={`反馈${channelName}资源不可用`}
                        onClick={() =>
                          handleReportUnavailable(
                            resource,
                            reportKey,
                            channelId,
                            channelName,
                            channelVersion,
                          )
                        }
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors',
                          isReported
                            ? 'border-tone-green/30 bg-tone-green/10 text-tone-green'
                            : 'border-border/60 bg-background/80 text-muted-foreground hover:border-destructive/40 hover:text-destructive disabled:opacity-60',
                        )}
                      >
                        {isReporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : isReported ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isReporting
                            ? '提交中…'
                            : isReported
                              ? '已反馈不可用'
                              : '反馈不可用'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="rounded-xl border border-border/60 bg-muted/30 px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">暂无可用下载渠道</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  当前游戏暂未收录可下载渠道，请稍后再试或反馈给我们。
                </p>
              </div>
            )}
          </div>

          {error ? (
            <DownloadFailureAlert
              message={error}
              retryLabel={retryTarget?.label}
              onRetry={
                retryTarget
                  ? () => handleDownloadClick(retryTarget.resource)
                  : undefined
              }
              backupLabel={backupTarget?.label}
              onBackup={
                backupTarget
                  ? () => handleDownloadClick(backupTarget.resource)
                  : undefined
              }
              disabled={loadingChannelId !== null}
            />
          ) : null}
        </div>
      </AppModal>

      <AppDownloadGuideDialog
        open={isGuideOpen}
        onOpenChange={setIsGuideOpen}
        title="推荐使用 AC 盒子下载"
      />
    </>
  );
}
