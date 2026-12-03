'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  Menu,
  Gamepad2,
  Search,
  LogIn,
  LogOut,
  User as UserIcon,
  Bell,
  KeyRound,
  UserPlus,
} from 'lucide-react';
import Image from 'next/image';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { DesktopNav, MobileNavList, TabletNav } from '@/components/layout/HeaderNav';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/context/auth-context';
import { trackedApiFetch } from '@/lib/api';
import { resolveSiteNavItems } from '@/lib/site-nav';
import type { SiteNavItem } from '@/types';

const SearchOverlay = dynamic(() => import('@/components/layout/SearchOverlay'), { ssr: false });
const AuthModal = dynamic(() => import('@/components/auth/auth-modal'), { ssr: false });

interface HeaderProps {
  siteName?: string;
  logoUrl?: string;
  navItems?: SiteNavItem[];
}

export default function Header({ siteName = 'APKScc', logoUrl, navItems }: HeaderProps) {
  const { user, token, isAuthenticated, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<'login' | 'register'>('login');
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(false);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const resolvedNavItems = useMemo(() => resolveSiteNavItems(navItems), [navItems]);

  // 移动抽屉里的账户入口：随抽屉挂载即渲染，必须显式关闭 Next 自动预取，只在用户表达意图（悬停/聚焦）时预取。
  const drawerAccountLinks: Array<{
    href: string;
    label: string;
    icon: ReactNode;
    showUnread?: boolean;
  }> = [
    { href: '/profile', label: '个人资料', icon: <UserIcon size={18} /> },
    { href: '/messages', label: '我的消息', icon: <Bell size={18} />, showUnread: true },
    { href: '/profile/api-keys', label: 'API密钥', icon: <KeyRound size={18} /> },
  ];

  const openAuthModal = (tab: 'login' | 'register') => {
    setAuthDefaultTab(tab);
    setAuthModalOpen(true);
  };

  const prefetchOnIntent = (href: string) => {
    router.prefetch(href);
  };

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setUnreadTotal(0);
      return;
    }

    let cancelled = false;
    let inFlight = false;

    async function loadUnreadSummary() {
      // 后台标签页不轮询：切回来时由 visibilitychange 立即补一次。
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await trackedApiFetch('/notifications/summary', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
          timeoutMs: 8000,
          logKey: 'header.unread',
        });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || json?.code !== 0) {
          setUnreadTotal(0);
          return;
        }
        setUnreadTotal(Number(json?.data?.total_unread || 0));
      } catch {
        if (!cancelled) setUnreadTotal(0);
      } finally {
        inFlight = false;
      }
    }

    void loadUnreadSummary();

    // 60s 轮询只在标签页可见时生效；路由变化由依赖里的 pathname 触发一次即时刷新。
    const timer = window.setInterval(() => {
      void loadUnreadSummary();
    }, 60_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadUnreadSummary();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, token, pathname]);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [logoUrl]);

  return (
    <>
      <header className="sticky top-0 z-50 w-full bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              prefetch={false}
              onMouseEnter={() => prefetchOnIntent('/')}
              onFocus={() => prefetchOnIntent('/')}
              className="flex items-center gap-2 text-primary hover:opacity-90 transition-opacity"
            >
              {logoUrl && !logoLoadFailed ? (
                <Image
                  src={logoUrl}
                  alt={siteName}
                  width={28}
                  height={28}
                  priority
                  fetchPriority="high"
                  onError={() => setLogoLoadFailed(true)}
                />
              ) : (
                <Gamepad2 size={28} />
              )}
              <span className="text-lg font-bold sm:text-xl tracking-wide">{siteName}</span>
            </Link>
            <TabletNav items={resolvedNavItems} pathname={pathname} onPrefetch={prefetchOnIntent} />
            <DesktopNav items={resolvedNavItems} pathname={pathname} onPrefetch={prefetchOnIntent} />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Search: icon at md-lg, short text at lg, full text at xl+ */}
            <div className="relative hidden md:flex lg:hidden">
              <Button
                variant="outline"
                size="icon"
                aria-label="打开搜索"
                className="h-11 w-11 rounded-xl border border-border/20 bg-card/90 shadow-sm transition-colors hover:bg-primary/8 hover:text-foreground hover:border-primary/15 lg:h-9 lg:w-9"
                onClick={() => setSearchOverlayOpen(true)}
              >
                <Search className="h-4 w-4" />
              </Button>
            </div>

            <div className="relative hidden lg:flex xl:hidden">
              <Button
                variant="outline"
                className="h-9 w-28 justify-start rounded-xl border border-border/20 bg-card/90 pl-3 pr-4 py-2 text-sm text-foreground/65 shadow-sm transition-colors hover:bg-primary/8 hover:text-foreground hover:border-primary/15"
                onClick={() => setSearchOverlayOpen(true)}
              >
                <Search className="mr-2 h-4 w-4" />
                搜索
              </Button>
            </div>

            <div className="relative hidden xl:flex">
              <Button
                variant="outline"
                className="h-9 w-56 justify-start rounded-xl border border-border/20 bg-card/90 pl-3 pr-4 py-2 text-sm text-foreground/65 shadow-sm transition-colors hover:bg-primary/8 hover:text-foreground hover:border-primary/15"
                onClick={() => setSearchOverlayOpen(true)}
              >
                <Search className="mr-2 h-4 w-4" />
                搜索...
              </Button>
            </div>

            <div className="md:hidden">
              <Button
                variant="ghost"
                size="icon"
                aria-label="打开搜索"
                className="h-11 w-11 lg:h-9 lg:w-9"
                onClick={() => setSearchOverlayOpen(true)}
              >
                <Search className="h-5 w-5" />
              </Button>
            </div>

            {isAuthenticated ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="relative h-11 w-11 rounded-full p-0 lg:h-9 lg:w-9" aria-label="打开用户菜单">
                    <Avatar className="h-11 w-11 lg:h-9 lg:w-9">
                      <AvatarImage src={user?.avatar} alt={user?.name || user?.username} />
                      <AvatarFallback>{(user?.name || user?.username || 'U').substring(0, 1).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    {unreadTotal > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] leading-none text-white ring-2 ring-background">
                        {unreadTotal > 99 ? '99+' : unreadTotal}
                      </span>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56" align="end" forceMount>
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-medium leading-none">{user?.name || user?.username}</p>
                      <p className="text-xs leading-none text-muted-foreground">{user?.email}</p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link
                      href="/profile"
                      prefetch={false}
                      onMouseEnter={() => prefetchOnIntent('/profile')}
                      onFocus={() => prefetchOnIntent('/profile')}
                    >
                      <UserIcon className="mr-2 h-4 w-4" />
                      <span>个人资料</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      href="/messages"
                      prefetch={false}
                      onMouseEnter={() => prefetchOnIntent('/messages')}
                      onFocus={() => prefetchOnIntent('/messages')}
                    >
                      <Bell className="mr-2 h-4 w-4" />
                      <span>我的消息</span>
                      {unreadTotal > 0 ? (
                        <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] leading-none text-white">
                          {unreadTotal > 99 ? '99+' : unreadTotal}
                        </span>
                      ) : null}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      href="/profile/api-keys"
                      prefetch={false}
                      onMouseEnter={() => prefetchOnIntent('/profile/api-keys')}
                      onFocus={() => prefetchOnIntent('/profile/api-keys')}
                    >
                      <KeyRound className="mr-2 h-4 w-4" />
                      <span>API密钥</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={logout}>
                    <LogOut className="mr-2 h-4 w-4" />
                    <span>退出登录</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className="hidden items-center gap-1.5 sm:inline-flex">
                <Button
                  variant="ghost"
                  size="sm"
                  className="hidden h-9 rounded-xl px-2.5 text-sm text-foreground/82 transition-colors hover:bg-primary/8 hover:text-primary sm:inline-flex"
                  onClick={() => openAuthModal('login')}
                >
                  <LogIn size={16} className="mr-1.5" />
                  登录
                </Button>
                <Button
                  size="sm"
                  className="hidden h-9 rounded-xl px-3 text-sm font-medium shadow-sm sm:inline-flex"
                  onClick={() => openAuthModal('register')}
                >
                  <UserPlus size={16} className="mr-1.5" />
                  注册
                </Button>
              </div>
            )}

            {/* 主题切换按钮由 ThemeToggle 内部渲染，移动端通过子选择器把热区提到 44×44，桌面维持 36×36 */}
            <div className="[&>button]:h-11 [&>button]:w-11 lg:[&>button]:h-9 lg:[&>button]:w-9">
              <ThemeToggle />
            </div>

            <div className="md:hidden">
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="icon" className="btn-interactive h-11 w-11 lg:h-9 lg:w-9">
                    <Menu className="h-6 w-6" />
                    <span className="sr-only">打开菜单</span>
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[280px] p-0 pt-6 flex flex-col">
                  <Link
                    href="/"
                    prefetch={false}
                    className="flex items-center gap-2 text-lg font-bold text-primary px-6 pb-4 border-b border-border/40"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {logoUrl && !logoLoadFailed ? (
                      <Image
                        src={logoUrl}
                        alt={siteName}
                        width={24}
                        height={24}
                        onError={() => setLogoLoadFailed(true)}
                      />
                    ) : (
                      <Gamepad2 size={24} />
                    )}
                    <span>{siteName}</span>
                  </Link>

                  <nav className="flex-grow mt-4 overflow-y-auto" aria-label="移动主导航">
                    <ul className="flex flex-col space-y-1 px-4">
                      <MobileNavList
                        items={resolvedNavItems}
                        pathname={pathname}
                        onPrefetch={prefetchOnIntent}
                        onCloseDrawer={() => setMobileMenuOpen(false)}
                      />

                      {!isAuthenticated && (
                        <li className="pt-2">
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              variant="outline"
                              className="h-10 rounded-xl text-sm font-medium"
                              onClick={() => {
                                setMobileMenuOpen(false);
                                openAuthModal('login');
                              }}
                            >
                              <LogIn size={16} className="mr-1.5" />
                              登录
                            </Button>
                            <Button
                              className="h-10 rounded-xl text-sm font-medium shadow-sm"
                              onClick={() => {
                                setMobileMenuOpen(false);
                                openAuthModal('register');
                              }}
                            >
                              <UserPlus size={16} className="mr-1.5" />
                              注册
                            </Button>
                          </div>
                        </li>
                      )}

                      {isAuthenticated && (
                        <>
                          {drawerAccountLinks.map((item) => (
                            <li key={item.href}>
                              <Link
                                href={item.href}
                                prefetch={false}
                                onMouseEnter={() => prefetchOnIntent(item.href)}
                                onFocus={() => prefetchOnIntent(item.href)}
                                className="w-full justify-start text-base font-medium text-foreground/80 hover:text-primary transition-colors px-2 py-2.5 rounded-md hover:bg-muted/50 flex items-center gap-2"
                                onClick={() => setMobileMenuOpen(false)}
                              >
                                {item.icon}
                                {item.label}
                                {item.showUnread && unreadTotal > 0 ? (
                                  <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] leading-none text-white">
                                    {unreadTotal > 99 ? '99+' : unreadTotal}
                                  </span>
                                ) : null}
                              </Link>
                            </li>
                          ))}
                          <li>
                            <Button
                              variant="ghost"
                              className="w-full text-base font-medium text-foreground/80 hover:text-destructive transition-colors px-2 py-2.5 rounded-md hover:bg-destructive/10 flex items-center gap-2 justify-start"
                              onClick={() => {
                                logout();
                                setMobileMenuOpen(false);
                              }}
                            >
                              <LogOut size={18} />
                              退出登录
                            </Button>
                          </li>
                        </>
                      )}
                    </ul>
                  </nav>

                  <div className="mt-auto p-4 border-t border-border/40">
                    <p className="text-xs text-center text-muted-foreground">
                      &copy; {new Date().getFullYear()} {siteName}
                    </p>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </div>
      </header>

      {searchOverlayOpen ? (
        <SearchOverlay isOpen={searchOverlayOpen} setIsOpen={setSearchOverlayOpen} />
      ) : null}
      {authModalOpen ? <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab={authDefaultTab} /> : null}
    </>
  );
}

