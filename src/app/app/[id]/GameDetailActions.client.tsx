'use client';

// 详情页操作区（视觉稿：PC 信息卡右侧 CTA 组 + 移动端浮动顶栏与底部操作栏）。
// 三块 UI 必须共享同一份收藏 / 更新提醒 / 下载弹窗状态，因此放在同一个客户端组件里：
// 1) PC：外层用 hidden lg:flex 控制的主下载按钮 + 次级操作（更新提醒 / 催更新 / 分享 / 收藏）；
// 2) 移动端：顶部浮动玻璃导航（滚动 120px 后变白）+ 底部悬浮操作栏（想玩 / 论坛 / 催更 / 更新提醒 + 主下载）；
// 3) 认证与页游引导弹窗只在交互后挂载；下载弹窗常驻以在 hydration 后立即预取 chunk，
//    点击主按钮时弹窗与渠道按钮即时可用（open=false 时不渲染内容）。

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, BellPlus, BookmarkPlus, Download, Heart, MessageSquare, RefreshCw, Share2, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/context/auth-context';
import { useToast } from '@/hooks/use-toast';
import { reportDownloadClick } from '@/lib/download-click-tracking';
import { buildFeedbackCommonFields, submitFeedbackTicket } from '@/lib/feedback';
import { checkFeedbackThrottle, recordFeedbackSubmission } from '@/lib/feedback-throttle';
import { resolveGameName } from '@/lib/game-display-name';
import { fetchReservationFollowStatus, resolveReminderIntent } from '@/lib/game-reminder';
import { resolveGameSourceInfo } from '@/lib/game-source-link';
import { resolveDisplayVersion } from '@/lib/game-version';
import { getGamePrimaryActionKind, isWebGameType } from '@/lib/game-resource-type';
import { followReservationByAppId, unfollowReservationByAppId } from '@/lib/profile-dashboard-api';
import { cn } from '@/lib/utils';
import type { ApiDownloadResource, ApiGameDetail, CardConfigItem } from '@/types';

import { buildPrimaryActionMeta } from './game-detail-stitch-mapper';

const AuthModal = dynamic(() => import('@/components/auth/auth-modal'), { ssr: false });
const AppDownloadGuideDialog = dynamic(() => import('@/components/app-download-guide-dialog'), { ssr: false });
const GameDownloadDialog = dynamic(() => import('@/components/game-download-dialog'), { ssr: false });

// 移动端顶部栏滚动超过该距离后，从透明玻璃切换为实心导航。
const HEADER_SOLID_OFFSET = 120;

// PC 次级操作按钮的统一外观。
const secondaryButtonClass =
  'inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-[#abadae]/20 bg-[#eff1f2] px-3 text-xs font-medium text-[#2c2f30] transition-colors [@media(hover:hover)]:hover:bg-[#e6e8ea] dark:border-border/45 dark:bg-muted/60 dark:text-foreground dark:[@media(hover:hover)]:hover:bg-muted';

export type GameDetailActionGame = Pick<
  ApiGameDetail,
  '_id' | 'pkg' | 'name' | 'icon' | 'version' | 'type' | 'file_size' | 'source_type' | 'metadata'
>;

export interface GameDetailActionsInput {
  game: GameDetailActionGame;
  resources: ApiDownloadResource[];
  downloadNotices: CardConfigItem[];
  showUpdateReminder: boolean;
}

export default function GameDetailActions({
  game,
  resources,
  downloadNotices,
  showUpdateReminder,
}: GameDetailActionsInput) {
  const { isAuthenticated, token, user } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [isFavorite, setIsFavorite] = useState(false);
  const [isReminderEnabled, setIsReminderEnabled] = useState(false);
  const [isReminderSubmitting, setIsReminderSubmitting] = useState(false);
  const [isSubmittingUrge, setIsSubmittingUrge] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [appGuideOpen, setAppGuideOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [isHeaderSolid, setIsHeaderSolid] = useState(false);
  const isWebGame = isWebGameType(game.type);
  const primaryActionKind = getGamePrimaryActionKind(game.type);

  // 订阅状态以服务端为准（#181 T181-4）：登录后读一次 follow-status，
  // 不再用 localStorage，换设备/浏览器也能看到一致结果。未登录按未订阅展示。
  useEffect(() => {
    if (!isAuthenticated || !token || !game._id) {
      setIsReminderEnabled(false);
      return;
    }
    let active = true;
    void fetchReservationFollowStatus({ token, appId: game._id }).then((result) => {
      if (!active) return;
      if (result.ok) setIsReminderEnabled(result.followed);
    });
    return () => {
      active = false;
    };
  }, [game._id, isAuthenticated, token]);

  // 移动端顶栏：滚过封面后切换为实心导航。
  useEffect(() => {
    const onScroll = () => setIsHeaderSolid(window.scrollY > HEADER_SOLID_OFFSET);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const displayGameName = resolveGameName(game);

  const handleShare = useCallback(async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: displayGameName + ' - ACBOX', url: window.location.href });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        toast({ title: '复制成功', description: '链接已复制。' });
      }
    } catch {
      // 用户主动取消系统分享时无需提示错误。
    }
  }, [displayGameName, toast]);

  const handleFavoriteToggle = useCallback(() => {
    setIsFavorite((current) => {
      const next = !current;
      toast({
        title: next ? '已加入收藏' : '已取消收藏',
        description: next ? '你可以在收藏列表中快速找到该游戏。' : '该游戏已从收藏中移除。',
      });
      return next;
    });
  }, [toast]);

  const handleReminderToggle = useCallback(async () => {
    const intent = resolveReminderIntent({
      hasSession: Boolean(isAuthenticated && token),
      followed: isReminderEnabled,
    });
    if (intent === 'login') {
      setAuthModalOpen(true);
      toast({
        title: '请先登录或注册',
        description: '登录账号后即可订阅更新提醒。',
        variant: 'destructive',
      });
      return;
    }
    if (isReminderSubmitting || !token || !game._id) return;

    const next = intent === 'follow';
    setIsReminderSubmitting(true);
    setIsReminderEnabled(next);
    const result = next
      ? await followReservationByAppId({ token, appId: game._id })
      : await unfollowReservationByAppId({ token, appId: game._id });
    setIsReminderSubmitting(false);

    if (!result.ok) {
      // 失败回滚到点击前的状态，不留「看起来已订阅」的假象。
      setIsReminderEnabled(!next);
      toast({
        title: next ? '订阅失败' : '取消订阅失败',
        description: result.message,
        variant: 'destructive',
      });
      return;
    }

    toast({
      title: next ? '已订阅更新提醒' : '已取消更新提醒',
      description: next
        ? '有新版本时会通过站内消息通知你，可在消息中心查看。'
        : '你可以随时再次订阅更新提醒。',
    });
  }, [game._id, isAuthenticated, isReminderEnabled, isReminderSubmitting, toast, token]);

  const handleUrge = useCallback(async () => {
    if (isSubmittingUrge) return;
    const actionKey = `urge:${game._id || game.pkg || 'unknown'}`;
    const throttle = checkFeedbackThrottle(actionKey);
    if (!throttle.allowed) {
      toast({ title: '提交过于频繁', description: throttle.message });
      return;
    }
    setIsSubmittingUrge(true);
    try {
      const common = buildFeedbackCommonFields(user || undefined, window.location.href);
      await submitFeedbackTicket(
        {
          type: 'missing',
          target_id: game._id || game.pkg || '',
          title: '求添加资源反馈',
          description: [
            '缺少资源：' + resolveGameName(game),
            '游戏包名：' + (game.pkg || '未提供'),
            '当前版本：' + (resolveDisplayVersion(game.version) || '未提供'),
            '提交用户：' + (common.nickname || '游客'),
            '联系方式：' + (common.contact || '未提供'),
            '提交入口：Web /app/[id] 详情页催更',
          ].join('\n'),
          ...common,
        },
        token || undefined,
      );
      recordFeedbackSubmission(actionKey);
      toast({ title: '催更已提交', description: '工单已提交，请等待处理。' });
    } catch (error) {
      toast({
        title: '提交失败',
        description: error instanceof Error ? error.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setIsSubmittingUrge(false);
    }
  }, [game, isSubmittingUrge, token, toast, user]);

  const openPrimaryAction = useCallback(() => {
    if (primaryActionKind === 'app-guide') setAppGuideOpen(true);
    else {
      // 老板 2026-10-25 定口径：「获取游戏」按钮也算一次 download_click（surface=detail_open）。
      // 来源维度（#145）显式传 detail：这一处只发生在详情页。
      reportDownloadClick({ appId: game._id, pkg: game.pkg, surface: 'detail_open', source: 'detail' });
      setDownloadOpen(true);
    }
  }, [primaryActionKind, game._id, game.pkg]);

  const primaryActionLabel = isWebGame ? '前往 AC 盒子游玩' : '立即高速下载';
  const primaryActionMeta = buildPrimaryActionMeta(game);
  const reminderLabel = isReminderEnabled ? '已订阅' : '更新提醒';

  const floatingIconClass = cn(
    'flex h-10 w-10 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8',
    isHeaderSolid
      ? 'bg-[#eff1f2] text-[#2c2f30] dark:bg-muted/70 dark:text-foreground'
      : 'bg-black/30 text-white backdrop-blur-sm',
  );

  return (
    <>
      {/* PC：Hero 信息卡右侧主操作区。视觉稿只画了三个次级按钮，这里额外保留收藏方形按钮，避免 PC 端丢失既有收藏入口。 */}
      <div className="hidden w-full shrink-0 flex-col gap-2.5 lg:flex lg:w-72">
        <button
          type="button"
          aria-haspopup="dialog"
          data-acbox-action={isWebGame ? 'web_game_app_guide_open' : 'game_download_open'}
          data-acbox-label={resolveGameName(game)}
          onClick={openPrimaryAction}
          className="group flex h-14 w-full items-center justify-between rounded-xl bg-primary px-5 text-white transition-colors [@media(hover:hover)]:hover:bg-primary/90"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/20">
              {isWebGame ? <Smartphone className="h-5 w-5" /> : <Download className="h-5 w-5" />}
            </span>
            <span className="text-left">
              <span className="block text-sm font-bold leading-tight">{primaryActionLabel}</span>
              <span className="block text-xs font-normal text-white/85">{primaryActionMeta}</span>
            </span>
          </span>
          <ArrowRight className="h-[18px] w-[18px] text-white/85 transition-transform group-hover:translate-x-1" />
        </button>

        <div className="flex items-center gap-2">
          {isWebGame ? null : (
            <button type="button" onClick={() => void handleUrge()} disabled={isSubmittingUrge} className={cn(secondaryButtonClass, 'flex-1')}>
              <RefreshCw className="h-4 w-4 text-muted-foreground" />
              {isSubmittingUrge ? '提交中…' : '催更新'}
            </button>
          )}
          {showUpdateReminder ? (
            <button
              type="button"
              onClick={() => void handleReminderToggle()}
              disabled={isReminderSubmitting}
              aria-pressed={isReminderEnabled}
              className={cn(secondaryButtonClass, 'flex-1', isReminderEnabled && 'border-primary/40 bg-primary/10 text-primary')}
            >
              <BookmarkPlus className="h-4 w-4" />
              {isReminderEnabled ? '已订阅' : '更新提醒'}
            </button>
          ) : null}
          <button
            type="button"
            title="分享此游戏"
            aria-label="分享当前游戏页面"
            onClick={() => void handleShare()}
            className={cn(secondaryButtonClass, 'w-10 px-0')}
          >
            <Share2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            title={isFavorite ? '取消收藏' : '收藏此游戏'}
            aria-label={isFavorite ? '取消收藏当前游戏' : '收藏当前游戏'}
            aria-pressed={isFavorite}
            onClick={handleFavoriteToggle}
            className={cn(secondaryButtonClass, 'w-10 px-0', isFavorite && 'border-primary/40 bg-primary/10 text-primary')}
          >
            <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} />
          </button>
        </div>
      </div>

      {/* 移动端：顶部浮动导航，初始透明叠在封面上，滚动后变白并显示游戏名。 */}
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-[70] flex h-14 items-center justify-between px-3 transition-colors duration-300 lg:hidden',
          isHeaderSolid
            ? 'border-b border-[#abadae]/20 bg-white/85 backdrop-blur-md dark:border-border/45 dark:bg-[#111824]/90'
            : 'bg-transparent',
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-label="返回上一页"
            className={floatingIconClass}
            onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign('/app'))}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span
            className={cn(
              'truncate text-sm font-semibold transition-opacity duration-300',
              isHeaderSolid ? 'text-[#2c2f30] opacity-100 dark:text-foreground' : 'max-w-[170px] text-white/90 opacity-0',
            )}
          >
            {resolveGameName(game)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="分享当前游戏页面" className={floatingIconClass} onClick={() => void handleShare()}>
            <Share2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={isFavorite ? '取消收藏当前游戏' : '收藏当前游戏'}
            aria-pressed={isFavorite}
            className={cn(floatingIconClass, isFavorite && 'text-tone-red')}
            onClick={handleFavoriteToggle}
          >
            <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} />
          </button>
        </div>
      </header>

      {/* 移动端：底部悬浮操作栏。
          窄屏宽度只够「4 个图标 + 主 CTA」：次级按钮按 44px 触控面积定宽并 shrink-0，
          文字交给 sr-only，主 CTA 拿剩余宽度（flex-1 min-w-0）。
          过去次级按钮带可见文字，390px 视口下把主 CTA 挤到 130px，包体大小被 truncate 吃掉。 */}
      <div
        className="fixed inset-x-0 bottom-0 z-50 border-t border-[#abadae]/20 bg-white/95 px-4 pt-2.5 backdrop-blur-lg dark:border-border/45 dark:bg-[#111824]/95 lg:hidden"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.625rem)' }}
      >
        <div className="mx-auto flex max-w-md items-center gap-1">
          <button
            type="button"
            aria-label={isFavorite ? '取消当前游戏的收藏' : '收藏当前游戏'}
            aria-pressed={isFavorite}
            onClick={handleFavoriteToggle}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#595c5d] transition-colors active:bg-muted/60 dark:text-muted-foreground"
          >
            <Heart className={cn('h-5 w-5', isFavorite && 'fill-current text-tone-red')} />
            <span className="sr-only">想玩</span>
          </button>
          <Link
            href="/community"
            prefetch={false}
            aria-label="前往游戏社区"
            onMouseEnter={() => router.prefetch('/community')}
            onFocus={() => router.prefetch('/community')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#595c5d] transition-colors active:bg-muted/60 dark:text-muted-foreground"
          >
            <MessageSquare className="h-5 w-5" />
            <span className="sr-only">论坛</span>
          </Link>
          {isWebGame ? null : (
            <button
              type="button"
              aria-label="提交催更请求"
              disabled={isSubmittingUrge}
              onClick={() => void handleUrge()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#595c5d] transition-colors active:bg-muted/60 disabled:opacity-60 dark:text-muted-foreground"
            >
              <RefreshCw className="h-5 w-5" />
              <span className="sr-only">{isSubmittingUrge ? '提交中' : '催更'}</span>
            </button>
          )}
          {showUpdateReminder ? (
            <button
              type="button"
              aria-label={isReminderEnabled ? '已订阅更新提醒，点击取消' : '订阅更新提醒'}
              aria-pressed={isReminderEnabled}
              disabled={isReminderSubmitting}
              onClick={() => void handleReminderToggle()}
              className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#595c5d] transition-colors active:bg-muted/60 disabled:opacity-60 dark:text-muted-foreground', isReminderEnabled && 'text-primary')}
            >
              <BellPlus className={cn('h-5 w-5', isReminderEnabled && 'fill-current')} />
              <span className="sr-only">{reminderLabel}</span>
            </button>
          ) : null}
          <button
            type="button"
            aria-haspopup="dialog"
            data-acbox-action={isWebGame ? 'web_game_app_guide_open' : 'game_download_open'}
            data-acbox-label={resolveGameName(game)}
            onClick={openPrimaryAction}
            className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl bg-primary px-1.5 text-sm font-bold text-white transition-colors active:bg-primary/90 [@media(hover:hover)]:hover:bg-primary/90"
          >
            {/* 图标在 <360px 收起：320px 视口下「立即下载」本身也要 56px，16px 图标 + 4px 间距
                正好把它挤出可显示宽度；文案已表达动作，图标不是必要信息。 */}
            {isWebGame ? (
              <Smartphone className="hidden h-4 w-4 shrink-0 [@media(min-width:360px)]:block" />
            ) : (
              <Download className="hidden h-4 w-4 shrink-0 [@media(min-width:360px)]:block" />
            )}
            {/* 主 CTA 文案：390 及以上显示「立即下载 693 MB」完整文案；窄于 380px 时
                只显示「立即下载」，不出现省略号——360px 物理上放不下「4×44px 次级按钮 +
                完整包体后缀」，再压只能牺牲触控面积。包体大小没有信息损失：规格区
                「安装包大小」格与下载弹窗都还显示着它。truncate 仅作 <300px 的最后防线。 */}
            <span className="truncate">
              {isWebGame ? '在 AC 盒子中游玩' : '立即下载'}
              {!isWebGame && game.file_size ? (
                <span className="hidden [@media(min-width:380px)]:inline"> {formatSizeLabel(game.file_size)}</span>
              ) : null}
            </span>
          </button>
        </div>
      </div>

      <GameDownloadDialog
        open={downloadOpen}
        onOpenChange={setDownloadOpen}
        hideTrigger
        appId={game._id}
        pkg={game.pkg}
        gameName={resolveGameName(game)}
        gameIcon={game.icon}
        shopVersion={resolveDisplayVersion(game.version)}
        resources={resources}
        downloadNotices={downloadNotices}
        sourceInfo={resolveGameSourceInfo(game)}
        triggerLabel="立即下载"
      />
      {appGuideOpen ? (
        <AppDownloadGuideDialog
          open={appGuideOpen}
          onOpenChange={setAppGuideOpen}
          title="请在 AC 盒子中游玩"
          mobileDescription={resolveGameName(game) + ' 为页游，请先安装或打开 AC 盒子，在 App 内开始游玩。'}
          desktopDescription={'请使用手机扫码下载 AC 盒子，在 App 内搜索 ' + resolveGameName(game) + ' 并开始游玩。'}
          mobileFeatureText="AC 盒子会在 App 内打开页游，并应用现有 WebView 加速策略。"
          desktopQrCaption="使用手机扫码下载 AC 盒子，安装后在 App 内开始游玩。"
          primaryActionLabel="前往下载 AC 盒子"
        />
      ) : null}
      {authModalOpen ? <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} /> : null}
    </>
  );
}

// 底部主按钮上的包体大小展示，统一用 MB 口径，避免长小数挤压按钮宽度。
function formatSizeLabel(size?: number | null): string {
  if (!size || size <= 0) return '';
  const mb = size / 1024 / 1024;
  if (mb >= 1024) return (mb / 1024).toFixed(1) + ' GB';
  return (mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)) + ' MB';
}
