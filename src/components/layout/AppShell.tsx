'use client';

import { Suspense } from 'react';
import { usePathname } from 'next/navigation';

import Header from '@/components/layout/header';
import AuthStatusBanner from '@/components/layout/AuthStatusBanner';
import Footer from '@/components/layout/footer';
import PageTransitionLoader from '@/components/layout/PageTransitionLoader';
import ScreenViewTracker from '@/components/layout/ScreenViewTracker';
import { Toaster } from '@/components/ui/toaster';
import type { SiteConfig } from '@/types';

interface AppShellProps {
  children: React.ReactNode;
  siteName?: string;
  logoUrl?: string;
  siteConfig: SiteConfig | null;
}

export default function AppShell({ children, siteName, logoUrl, siteConfig }: AppShellProps) {
  const pathname = usePathname();
  const isStandaloneDownloadPage = pathname === '/download/app' || pathname.startsWith('/download/app/');
  const isGameDetailPage = pathname.startsWith('/app/');
  const isCommunityPage = pathname === '/community';
  const isCommunityTopicsPage = pathname === '/community/topics';
  const isCommunityPostPage = pathname.startsWith('/community/post/');
  const isAiPage = pathname === '/ai' || pathname.startsWith('/ai/');
  const isHomePage = pathname === '/';

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[10001] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-primary"
      >
        跳到主要内容
      </a>
      <ScreenViewTracker />
      <Suspense fallback={null}>
        <PageTransitionLoader />
      </Suspense>

      {isStandaloneDownloadPage ? (
        <main id="main-content" className="min-h-screen">{children}</main>
      ) : isGameDetailPage ? (
        <>
          {/* Header 的 containing block 是这个包裹层，sticky 必须挂在这里，挂在 Header 上会随页面滚走。 */}
          <div className="sticky top-0 z-50 hidden lg:block">
            <Header siteName={siteName} logoUrl={logoUrl} navItems={siteConfig?.nav_items} />
          </div>
          <main id="main-content" className="min-h-screen flex-grow">{children}</main>
          <div className="hidden lg:block">
            <Footer config={siteConfig} />
          </div>
        </>
      ) : (
        <>
          <Header siteName={siteName} logoUrl={logoUrl} navItems={siteConfig?.nav_items} />
          <main
            id="main-content"
            className={
              isCommunityTopicsPage
                ? 'min-h-screen flex-grow overflow-x-hidden px-0 py-0'
                : isAiPage
                  ? 'min-h-[calc(100vh-4rem)] flex-grow overflow-x-hidden px-0 py-0'
                  : isCommunityPage
                  ? 'min-h-[calc(100vh-4rem)] flex-grow px-0 py-0'
                  : isCommunityPostPage
                    ? 'container mx-auto min-h-[calc(100vh-4rem)] flex-grow px-3 py-3 sm:px-4 sm:py-5'
                  : isHomePage
                    // 首页首屏就是 banner：移动端（< lg）顶部留白收到 0，交给 .home-page 自己的 space-y-8（32px）；
                    // lg 及以上与改动前完全一致（32px），其它页面走下面的默认值。
                    ? 'container mx-auto min-h-[calc(100vh-4rem)] flex-grow px-4 pb-8 pt-0 lg:pt-8'
                    : 'container mx-auto min-h-[calc(100vh-4rem)] flex-grow px-4 py-8'
            }
          >
            {children}
          </main>
          <Footer config={siteConfig} />
        </>
      )}

      <Toaster />
      <AuthStatusBanner />
    </>
  );
}
