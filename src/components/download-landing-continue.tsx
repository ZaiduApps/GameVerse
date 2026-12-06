'use client';

import { Download } from 'lucide-react';

import { reportDownloadStart } from '@/lib/download-click-tracking';

/**
 * 直达下载落地页的「继续下载」（2026-12-06 下载漏斗方案 §5.1）。
 *
 * 落地页是服务端组件；只有加了这段客户端逻辑，落地页上的点击才能被算进
 * `download_start`。surface 单独记 `download_landing`：它不是 302 无 JS 路径，
 * 不能混进 `detail_ssr` 的「没有开始事件」口径。
 *
 * 上报不阻塞跳转：先发 beacon（keepalive），随后浏览器正常导航到 302 入口。
 */
export default function DownloadLandingContinue({
  href,
  pkg,
  channelId,
}: {
  href: string;
  pkg: string;
  channelId: string;
}) {
  return (
    <a
      href={href}
      onClick={() => {
        reportDownloadStart({
          pkg,
          channelId,
          surface: 'download_landing',
        });
      }}
      className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      data-acbox-action="download_landing_continue"
    >
      <Download className="h-4 w-4" aria-hidden />
      继续下载
    </a>
  );
}
