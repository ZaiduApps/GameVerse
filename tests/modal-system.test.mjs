import './helpers/alias-loader.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = (relativePath) => readFile(new URL(relativePath, import.meta.url), 'utf8');

const [
  dialogSource,
  appModalSource,
  authModalSource,
  headerSource,
  downloadDialogSource,
  guideDialogSource,
  reportDialogSource,
  announcementsSource,
  gameDetailViewSource,
  gameDetailActionsSource,
  submitResourceSource,
] = await Promise.all([
  readSource('../src/components/ui/dialog.tsx'),
  readSource('../src/components/ui/app-modal.tsx'),
  readSource('../src/components/auth/auth-modal.tsx'),
  readSource('../src/components/layout/header.tsx'),
  readSource('../src/components/game-download-dialog.tsx'),
  readSource('../src/components/app-download-guide-dialog.tsx'),
  readSource('../src/components/content-report-dialog.tsx'),
  readSource('../src/components/game-announcements.tsx'),
  readSource('../src/app/app/[id]/GameDetailView.tsx'),
  readSource('../src/app/app/[id]/GameDetailActions.client.tsx'),
  readSource('../src/app/submit-resource/page.tsx'),
]);

const {
  isAppLatestFollowChannel,
  isChannelVersionStale,
  resolveChannelDisplayVersion,
  shouldGuideToApp,
  sortDownloadResourcesForDialog,
} = await import('../src/lib/game-download-channel.ts');

const {
  checkFeedbackThrottle,
  isFeedbackOnCooldown,
  recordFeedbackSubmission,
  resetFeedbackThrottleState,
} = await import('../src/lib/feedback-throttle.ts');

test('AppModal 与 Dialog 底座提供统一圆角、边框与可滚动正文容器', () => {
  assert.match(appModalSource, /export function AppModal\b/);
  assert.match(appModalSource, /export function AppModalNotice\b/);
  assert.match(dialogSource, /rounded-2xl/);
  assert.match(dialogSource, /border-border\/60/);
  assert.match(appModalSource, /max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(appModalSource, /overflow-y-auto/);
});

test('核心弹窗组件统一收口到 AppModal', () => {
  for (const [name, source] of [
    ['AuthModal', authModalSource],
    ['GameDownloadDialog', downloadDialogSource],
    ['AppDownloadGuideDialog', guideDialogSource],
    ['ContentReportDialog', reportDialogSource],
    ['GameAnnouncements', announcementsSource],
  ]) {
    assert.match(source, /from '@\/components\/ui\/app-modal'/, `${name} 应导入 AppModal`);
    assert.match(source, /<AppModal\b/, `${name} 应使用 <AppModal>`);
  }
});

test('AuthModal 支持 defaultTab、密码明文切换、独立发送验证码态与内联 role="alert"', () => {
  assert.match(authModalSource, /defaultTab\?:/);
  assert.match(authModalSource, /isSendingCode/);
  assert.match(authModalSource, /isSubmitting/);
  assert.match(authModalSource, /role="alert"/);
  assert.match(authModalSource, /type=\{[^}]*\?\s*'text'\s*:\s*'password'/);
});

test('Header 同时暴露登录与注册入口并透传 defaultTab', () => {
  assert.match(headerSource, /登录/);
  assert.match(headerSource, /注册/);
  assert.match(headerSource, /defaultTab=/);
});

test('GameDetailView 已移除版本与渠道变体区块及直链下载表格', () => {
  assert.doesNotMatch(gameDetailViewSource, /版本与渠道变体/);
  assert.doesNotMatch(gameDetailViewSource, /GameVariantTable/);
  assert.doesNotMatch(gameDetailViewSource, /game-detail-variants/);
  assert.doesNotMatch(gameDetailViewSource, /\/download\/\$\{/);
});

test('GameDownloadDialog 安全展示单渠道版本与包体大小且不渲染裸 /download/ 链接', () => {
  assert.match(downloadDialogSource, /resolveChannelDisplayVersion\(resource,\s*resolvedShopVersion\)/);
  assert.match(downloadDialogSource, /formatFileSize\(resource\.size\)/);
  assert.doesNotMatch(downloadDialogSource, /<a\b[^>]*href=[^>]*\/download\//);
  assert.doesNotMatch(downloadDialogSource, /\/download\/\$\{/);
});

test('apkpure / AC盒子直装渠道始终跟随商店最新版本、永不标滞后且排序置顶', () => {
  const staleResource = {
    _id: 'res-stale',
    version: '4.1.0',
    version_relation: 'stale',
    channel: { _id: 'ch-stale', name: '第三方网盘', icon: '', code: 'third_party' },
  };
  const normalDirect = {
    _id: 'res-other',
    version: '4.6.0',
    version_relation: 'unknown',
    channel: { _id: 'ch-other', name: '备用直链', icon: '', code: 'official_site' },
  };
  const currentDirect = {
    _id: 'res-current',
    version: '4.7.0',
    version_relation: 'current',
    channel: { _id: 'ch-current', name: '官方直连', icon: '', code: 'official_site' },
  };
  const pan123Direct = {
    _id: 'res-pan123',
    version: '4.7.0',
    version_relation: 'current',
    channel: {
      _id: 'ch-pan123',
      name: '123云盘',
      icon: '',
      code: 'third_party',
      platform_scopes: ['android', 'web'],
    },
  };
  const apkpureResource = {
    _id: 'res-apkpure',
    version: '4.3',
    version_relation: 'stale',
    channel: { _id: 'ch-apkpure', name: 'AC 盒子直装', icon: '', code: 'apkpure' },
  };

  assert.equal(isAppLatestFollowChannel(apkpureResource), true);
  assert.equal(isAppLatestFollowChannel(pan123Direct), false);
  assert.equal(shouldGuideToApp(pan123Direct), false);
  assert.equal(resolveChannelDisplayVersion(apkpureResource, '4.7.0'), '4.7.0');
  assert.equal(isChannelVersionStale(apkpureResource, '4.7.0'), false);
  assert.equal(isChannelVersionStale(staleResource, '4.7.0'), true);

  const sorted = sortDownloadResourcesForDialog([
    staleResource,
    normalDirect,
    currentDirect,
    pan123Direct,
    apkpureResource,
  ]);
  assert.deepEqual(
    sorted.map((item) => item._id),
    ['res-apkpure', 'res-current', 'res-pan123', 'res-other', 'res-stale'],
  );
});

test('feedback-throttle 支持单目标冷却、跨目标全局突发限制与只读冷却查询', async () => {
  resetFeedbackThrottleState();

  const cooldownKey = `test-cooldown-${Date.now()}-${Math.random()}`;
  assert.equal(isFeedbackOnCooldown(cooldownKey, 5_000), false);
  assert.equal(checkFeedbackThrottle(cooldownKey, { cooldownMs: 5_000, windowMs: 60_000, maxPerWindow: 3 }).allowed, true);
  recordFeedbackSubmission(cooldownKey);
  assert.equal(isFeedbackOnCooldown(cooldownKey, 5_000), true);

  const blockedCooldown = checkFeedbackThrottle(cooldownKey, { cooldownMs: 5_000, windowMs: 60_000, maxPerWindow: 3 });
  assert.equal(blockedCooldown.allowed, false);
  assert.equal(blockedCooldown.reason, 'cooldown');
  assert.ok(blockedCooldown.retryAfterSec >= 1);

  resetFeedbackThrottleState();
  recordFeedbackSubmission('res-a');
  recordFeedbackSubmission('res-b');
  recordFeedbackSubmission('res-c');
  const blockedGlobalBurst = checkFeedbackThrottle('res-d', { cooldownMs: 5_000, windowMs: 60_000, maxPerWindow: 3 });
  assert.equal(blockedGlobalBurst.allowed, false);
  assert.equal(blockedGlobalBurst.reason, 'burst');
  assert.ok(blockedGlobalBurst.retryAfterSec >= 1);

  resetFeedbackThrottleState();
});

test('GameDownloadDialog 集成免登录一键「反馈不可用」、409 去重同步、图标前置与字号规范', () => {
  assert.match(downloadDialogSource, /data-acbox-action="game_download_resource_report"/);
  assert.match(downloadDialogSource, /反馈不可用/);
  assert.match(downloadDialogSource, /已反馈不可用/);
  assert.match(downloadDialogSource, /checkFeedbackThrottle\(/);
  assert.match(downloadDialogSource, /isFeedbackOnCooldown\(/);
  assert.match(downloadDialogSource, /FeedbackSubmitError/);
  assert.match(downloadDialogSource, /err\.status === 409/);
  assert.match(downloadDialogSource, /recordFeedbackSubmission\(/);
  assert.match(downloadDialogSource, /buildResourceUnavailablePayload\(/);
  assert.match(downloadDialogSource, /submitFeedbackTicket\(payload,\s*token \|\| undefined\)/);
  assert.match(downloadDialogSource, /<ArrowUpRight[^>]*\/>\s*<span>推荐直装<\/span>/);
  assert.doesNotMatch(downloadDialogSource, /text-\[1[01]px\]/);
  assert.doesNotMatch(downloadDialogSource, /ContentReportDialog/);
});

test('GameDetailActions / ContentReportDialog / SubmitResourcePage 支持游客免登录反馈与节流', () => {
  assert.match(gameDetailActionsSource, /checkFeedbackThrottle\(/);
  assert.match(gameDetailActionsSource, /recordFeedbackSubmission\(/);
  assert.match(gameDetailActionsSource, /submitFeedbackTicket\([\s\S]*?token \|\| undefined/);

  assert.match(reportDialogSource, /checkFeedbackThrottle\(/);
  assert.match(reportDialogSource, /recordFeedbackSubmission\(/);
  assert.match(reportDialogSource, /submitFeedbackTicket\(payload,\s*token\)/);
  assert.doesNotMatch(reportDialogSource, /AuthModal/);

  assert.match(submitResourceSource, /checkFeedbackThrottle\(/);
  assert.match(submitResourceSource, /recordFeedbackSubmission\(/);
  assert.match(submitResourceSource, /submitFeedbackTicket\(payload,\s*token\)/);
  assert.doesNotMatch(submitResourceSource, /function requireLogin/);
});
