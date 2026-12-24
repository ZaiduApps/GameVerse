import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import {
  Apple,
  ArrowRight,
  Clock3,
  Download,
  Flame,
  MessageCircle,
  QrCode,
  Sparkles,
  Smartphone,
  Star,
  Zap,
  Wrench,
} from 'lucide-react';

import GameAnnouncements from '@/components/game-announcements';
import CardDownloadCta from '@/components/card-download-cta';
import {
  HeroScrollSection,
  HomeDynamicPosts,
  PreregFollowButton,
  RecentUpdatesSection,
} from '@/components/home/HomeBelowFold.client';
import HomeHeroCarousel from '@/components/home/HomeHeroCarousel';
import HomeNewsListReplica from '@/components/home/HomeNewsListReplica';
import HomeQuickSearchCard from '@/components/home/HomeQuickSearchCard';
import { getAlbumHref } from '@/lib/albums';
import { getClientLandingAppData, type ClientLandingAppData } from '@/lib/client-landing';
import { capByAuthor, getHomeLatestCommunityPosts } from '@/lib/home-community-posts';
import {
  toHomeDynamicPostCard,
  toHomeHeroBanner,
  toHomeHeroScrollGame,
  toHomeRecentGame,
} from '@/lib/home-client-payload';
import { buildGameCardMeta } from '@/lib/game-card-meta';
import { resolveGameName } from '@/lib/game-display-name';
import type { Announcement, ApiAlbum, ApiArticle, ApiBanner, ApiDynamicPost, ApiGame, HomeData } from '@/types';
import { trackedApiFetch } from '@/lib/api';
import { getPublicSiteConfig } from '@/lib/site-config';
import { absoluteUrl, getSiteShareImageUrl } from '@/lib/seo';

const FALLBACK_GAME_IMAGE = '/favicon.ico';
const FALLBACK_AVATAR = '/favicon.ico';
export const revalidate = 60;

function toNumber(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return '未知时间';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '未知时间';
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return '刚刚';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '刚刚';
  const diffMs = Date.now() - d.getTime();
  if (diffMs <= 0) return '刚刚';

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diffMs < hour) return `${Math.max(1, Math.floor(diffMs / minute))}分钟前`;
  if (diffMs < day) return `${Math.floor(diffMs / hour)}小时前`;
  if (diffMs < 7 * day) return `${Math.floor(diffMs / day)}天前`;
  return formatDate(dateStr);
}

function getGameHref(game: ApiGame): string {
  const target = String(game.pkg || game._id || '').trim();
  if (!target) return '/app';
  return `/app/${encodeURIComponent(target)}`;
}

function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function uniqueExternalUrls(values: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => String(value || '').trim())
        .filter((value) => /^https?:\/\//i.test(value)),
    ),
  );
}

function buildHomeSeoDescription(value?: string | null): string {
  const base = String(value || '').trim();
  if (!base) {
    return 'APKScc 提供热门安卓游戏、应用下载、排行榜、游戏资讯与玩家社区内容，帮助玩家发现安全、高速、实用的 APK 资源。';
  }
  if (Array.from(base).length >= 120) return base;
  return `${base} 覆盖排行榜、资讯与社区。`;
}

function isLowQualityDynamicText(value?: string | null): boolean {
  const normalized = String(value || '').trim();
  if (!normalized) return true;
  if (/测试|測試|开发中|開發中|smoke|demo|feedback|反馈/i.test(normalized)) return true;
  if (/^https?:\/\//i.test(normalized)) return true;
  if (/(.)\1{5,}/.test(normalized)) return true;
  return false;
}

function isSeoSafeDynamicPost(post: ApiDynamicPost): boolean {
  if (!post || !post._id) return false;
  if (isLowQualityDynamicText(post.author_name)) return false;
  if (isLowQualityDynamicText(post.title) && isLowQualityDynamicText(post.summary)) return false;
  if (/example\.com|placehold\.co/i.test(String(post.cover || '').trim())) return false;
  return true;
}

function normalizeAlbumGames(album: ApiAlbum | null | undefined): ApiGame[] {
  if (!album || !Array.isArray(album.games)) return [];
  return album.games.filter((game): game is ApiGame => Boolean(game && game._id));
}

type AlbumSectionKind = 'showcase' | 'recent' | 'prereg' | 'ranking' | 'tools' | 'hero' | 'marquee' | 'generic';

interface AlbumSection {
  kind: AlbumSectionKind;
  album: ApiAlbum;
  games: ApiGame[];
}

/**
 * 首页专题区完全跟随接口 albums 顺序（即 admin 后台的 sort 顺序），
 * 只按 album.style 决定用哪套渲染器，不再按标题关键词抢占槽位。
 */
function buildAlbumSections(albums: ApiAlbum[]): AlbumSection[] {
  let gridSlot = 0;
  const sections: AlbumSection[] = [];

  for (const album of albums) {
    const games = normalizeAlbumGames(album);
    if (games.length === 0) continue;

    const style = String(album.style || '');
    if (style === 'Box') {
      sections.push({ kind: 'ranking', album, games });
      continue;
    }
    if (style === 'List') {
      sections.push({ kind: 'tools', album, games });
      continue;
    }
    if (style === 'Pre') {
      // 预约专题只剩真正没有下载入口的游戏；不足 3 款说明还没成势，整块不渲染。
      if (games.length >= 3) sections.push({ kind: 'prereg', album, games });
      continue;
    }
    if (style === 'Grid') {
      // 第一个 Grid 用作「重磅精选」网格，其余 Grid 用最近更新渲染器。
      sections.push({ kind: gridSlot === 0 ? 'showcase' : 'recent', album, games });
      gridSlot += 1;
      continue;
    }
    if (style === 'Hero') {
      sections.push({ kind: 'hero', album, games });
      continue;
    }
    if (style === 'Marquee') {
      sections.push({ kind: 'marquee', album, games });
      continue;
    }
    sections.push({ kind: 'generic', album, games });
  }

  return sections;
}

function formatDeviceLabel(value: string | null | undefined): string {
  const normalized = String(value || '').trim();
  if (!normalized) return '';
  if (/android/i.test(normalized)) return 'Android';
  if (/ios|iphone|ipad/i.test(normalized)) return 'iOS';
  if (/pc|windows|win/i.test(normalized)) return 'PC';
  return normalized;
}

/** 专辑卡片直下信息（#125）：缺一项就不渲染那一项，不写「未知」占位。 */
function getGameCardMeta(game: ApiGame) {
  return buildGameCardMeta({
    version: game.version,
    fileSize: game.file_size,
    updatedAt: game.latest_at,
    sourceType: game.source_type,
  });
}

function GameCardMetaLine({
  meta,
  className = '',
}: {
  meta: ReturnType<typeof buildGameCardMeta>;
  className?: string;
}) {
  if (!(meta.version || meta.sizeText || meta.updatedText || meta.sourceLabel)) return null;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#595c5d] dark:text-[#9ca6b8] ${className}`}>
      {meta.version ? <span>v{meta.version}</span> : null}
      {meta.sizeText ? <span>{meta.sizeText}</span> : null}
      {meta.updatedText ? <span>{meta.updatedText} 更新</span> : null}
      {meta.sourceLabel ? (
        <span className="rounded bg-[#eff1f2] px-1.5 py-0.5 font-medium dark:bg-[#223043]">{meta.sourceLabel}</span>
      ) : null}
    </p>
  );
}

interface CombinedHomeData {
  homeData: HomeData | null;
  newsData: ApiArticle[];
  dynamicPosts: ApiDynamicPost[];
  clientLanding: ClientLandingAppData | null;
}

async function fetchHomeDataWithRetry(
  query: string,
  options?: {
    timeoutMs?: number;
    retries?: number;
  },
): Promise<HomeData | null> {
  const timeoutMs = Math.max(2000, Number(options?.timeoutMs || 12000));
  const retries = Math.max(0, Number(options?.retries || 1));
  let lastError: unknown = null;
  const requestPath = `/home?${query}`;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const attemptNo = attempt + 1;
    const startedAt = Date.now();
    try {
      const res = await trackedApiFetch(requestPath, {
        cache: 'force-cache',
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const durationMs = Date.now() - startedAt;
      if (!res.ok) {
        const message = `home request failed: status=${res.status} statusText=${res.statusText} durationMs=${durationMs}`;
        lastError = new Error(message);
        console.error('[home-ssr] non-200 response', {
          requestPath,
          attempt: attemptNo,
          retries: retries + 1,
          status: res.status,
          statusText: res.statusText,
          durationMs,
        });
        continue;
      }

      const json = await res.json();
      if (json?.code !== 0 || !json?.data) {
        const code = String(json?.code ?? 'unknown');
        lastError = new Error(`home api code invalid: code=${code} durationMs=${durationMs}`);
        console.error('[home-ssr] invalid payload', {
          requestPath,
          attempt: attemptNo,
          retries: retries + 1,
          code,
          durationMs,
        });
        continue;
      }

      if (attemptNo > 1) {
        console.warn('[home-ssr] recovered after retry', {
          requestPath,
          attempt: attemptNo,
          retries: retries + 1,
          durationMs,
        });
      }
      return json.data as HomeData;
    } catch (error) {
      lastError = error;
      const durationMs = Date.now() - startedAt;
      const errorName =
        typeof error === 'object' && error && 'name' in error
          ? String((error as { name?: unknown }).name || 'UnknownError')
          : 'UnknownError';
      const errorMessage =
        error instanceof Error ? error.message : String(error || 'unknown');
      const isTimeout =
        errorName.includes('Timeout') ||
        /timeout/i.test(errorMessage);
      console.error('[home-ssr] request exception', {
        requestPath,
        attempt: attemptNo,
        retries: retries + 1,
        durationMs,
        errorType: isTimeout ? 'timeout' : 'exception',
        errorName,
        errorMessage,
      });
      // 网络层抛错后不再重试同一个 URL：Next 15.0.7 在 origin fetch reject 时不会释放该
      // cacheKey 的 fetch 缓存锁，同 URL 的第二次 fetch 会永久等在锁上，整个渲染挂死。
      // 5xx / 脏数据（fetch 已 resolve）仍然按上面的 continue 重试。
      return null;
    }
  }

  console.error('[home-ssr] failed after retries', {
    requestPath,
    retries: retries + 1,
    timeoutMs,
    lastErrorMessage:
      lastError instanceof Error ? lastError.message : String(lastError || 'unknown'),
  });
  return null;
}

async function getHomeAndNewsData(): Promise<CombinedHomeData> {
  try {
    const dynamicCount = Math.min(20, Math.max(1, toNumber(process.env.HOME_DYNAMIC_COUNT, 8)));
    const newsCount = Math.min(12, Math.max(1, toNumber(process.env.HOME_NEWS_COUNT, 6)));
    const platform = process.env.NEXT_PUBLIC_CLIENT_PLATFORM || process.env.CLIENT_PLATFORM || 'web';
    const region = process.env.NEXT_PUBLIC_CLIENT_REGION || process.env.CLIENT_REGION || '';
    const clientVersion = process.env.NEXT_PUBLIC_CLIENT_VERSION || process.env.CLIENT_VERSION || '';

    const params = new URLSearchParams();
    params.set('dynamic_count', String(dynamicCount));
    params.set('news_count', String(newsCount));
    if (platform) params.set('platform', platform);
    if (region) params.set('region', region);
    if (clientVersion) params.set('client_version', clientVersion);

    const [homeData, clientLanding, latestCommunityPosts] = await Promise.all([
      fetchHomeDataWithRetry(params.toString(), {
        timeoutMs: 12000,
        retries: 1,
      }),
      getClientLandingAppData(60).catch(() => null),
      getHomeLatestCommunityPosts(20).catch(() => [] as ApiDynamicPost[]),
    ]);
    const safeArticles = Array.isArray(homeData?.articles) ? homeData.articles : [];
    // 首页动态优先用 /content/feed 的真正最新 20 条；该请求失败时回退 /home 的抽样结果。
    const fallbackDynamicPosts = Array.isArray(homeData?.dynamic_posts) ? homeData.dynamic_posts : [];
    const safeDynamicPosts =
      Array.isArray(latestCommunityPosts) && latestCommunityPosts.length > 0
        ? latestCommunityPosts
        : fallbackDynamicPosts;

    return {
      homeData,
      newsData: safeArticles,
      dynamicPosts: safeDynamicPosts,
      clientLanding,
    };
  } catch {
    return { homeData: null, newsData: [], dynamicPosts: [], clientLanding: null };
  }
}

async function buildDownloadQrCodeDataUrl(downloadUrl: string): Promise<string> {
  const url = String(downloadUrl || '').trim();
  if (!url) return '';
  try {
    const qrcode = await import('qrcode');
    return await qrcode.toDataURL(url, {
      width: 180,
      margin: 1,
      color: {
        dark: '#0c0f10',
        light: '#ffffff',
      },
    });
  } catch {
    return '';
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const config = await getPublicSiteConfig(300);
  const siteSlogan = config?.basic?.site_slogan || 'APKScc';
  const seoDescription = buildHomeSeoDescription(config?.seo?.description);
  const siteName = config?.basic?.site_name || 'APKScc';
  const shareImage = getSiteShareImageUrl(config?.basic?.share_image);
  const keywords = (config?.seo?.keywords || 'APKScc')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  return {
    title: { absolute: siteSlogan },
    description: seoDescription,
    keywords,
    alternates: {
      canonical: '/',
      languages: {
        'zh-CN': '/',
        'x-default': '/',
      },
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    openGraph: {
      title: siteSlogan,
      description: seoDescription,
      url: absoluteUrl('/'),
      siteName: siteName,
      images: [{ url: shareImage, width: 1200, height: 630, alt: siteName }],
      type: 'website',
      locale: 'zh_CN',
    },
    twitter: {
      card: 'summary_large_image',
      title: siteSlogan,
      description: seoDescription,
      images: [shareImage],
    },
  };
}

export default async function HomePage() {
  const { homeData, newsData, dynamicPosts, clientLanding } = await getHomeAndNewsData();

  if (!homeData) {
    return <div className="py-12 text-center text-muted-foreground">无法加载首页数据，请稍后重试。</div>;
  }

  const allAlbums = (Array.isArray(homeData.albums) ? [...homeData.albums] : []).filter(
    (album): album is ApiAlbum => Boolean(album && album._id),
  );
  const bannerItems = (Array.isArray(homeData.banner) ? homeData.banner : [])
    .filter((banner): banner is ApiBanner => Boolean(banner && banner._id))
    .map(toHomeHeroBanner);
  const safeNewsItems = (Array.isArray(newsData) ? newsData : []).filter(
    (item): item is ApiArticle => Boolean(item && (item._id || item.gid)),
  );
  // 社区位只出 6 条，同作者最多 2 条（不足 6 条按原顺序回填）。
  // 去重键必须是 author_name：线上 zaidu 与「聪明牛🐮」共用同一个 author_id。
  const safeDynamicPosts = capByAuthor(
    (Array.isArray(dynamicPosts) ? dynamicPosts : [])
      .filter(
        (post): post is ApiDynamicPost => Boolean(post && post._id && isSeoSafeDynamicPost(post)),
      )
      .sort((a, b) => {
        const timeA = Date.parse(String(a.publish_at || a.last_commented_at || ''));
        const timeB = Date.parse(String(b.publish_at || b.last_commented_at || ''));
        const valueA = Number.isFinite(timeA) ? timeA : -1;
        const valueB = Number.isFinite(timeB) ? timeB : -1;
        return valueB - valueA;
      }),
    2,
    6,
    ['author_name'],
  );

  const clientDynamicPosts = safeDynamicPosts.map(toHomeDynamicPostCard);
  const albumSections = buildAlbumSections(allAlbums);
  // 原版布局：热门游戏榜 / 效率工具固定在右侧 aside（榜单 → 工具），主列只渲染其余专辑。
  const rankingSections = albumSections.filter(({ kind }) => kind === 'ranking');
  const toolsSections = albumSections.filter(({ kind }) => kind === 'tools');
  const mainAlbumSections = albumSections.filter(({ kind }) => kind !== 'ranking' && kind !== 'tools');

  const promoAnnouncement: Announcement | null =
    homeData.announcements?.popup?.[0] || homeData.announcements?.normal?.[0] || homeData.announcements?.marquee?.[0] || null;
  const promoHref = String(promoAnnouncement?.link?.url || '').trim() || '/submit-resource';
  const promoIsExternal = isExternalUrl(promoHref);
  const androidDownloadHref = String(clientLanding?.client?.download_url || '').trim() || '/download/app';
  const androidDownloadIsExternal = isExternalUrl(androidDownloadHref);
  const iosDownloadHref =
    String(process.env.NEXT_PUBLIC_IOS_DOWNLOAD_URL || process.env.IOS_DOWNLOAD_URL || '').trim() || '/download/app';
  const iosDownloadIsExternal = isExternalUrl(iosDownloadHref);
  const downloadVersion = String(clientLanding?.client?.latest_version || '').trim();
  const downloadSize = String(clientLanding?.client?.file_size_text || '').trim();
  const qrCodeTarget = absoluteUrl(androidDownloadHref);
  const downloadQrCodeDataUrl = await buildDownloadQrCodeDataUrl(qrCodeTarget);
  const siteConfig = await getPublicSiteConfig(300);
  const siteName = siteConfig?.basic?.site_name || 'APKScc';
  const siteDescription = buildHomeSeoDescription(siteConfig?.seo?.description);
  const logoUrl = siteConfig?.basic?.logo_url ? absoluteUrl(siteConfig.basic.logo_url) : '';
  const shareImage = getSiteShareImageUrl(siteConfig?.basic?.share_image);
  const sameAs = uniqueExternalUrls([
    ...(siteConfig?.friend_links || []).map((item) => item.url),
    process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK_URL,
    process.env.NEXT_PUBLIC_SOCIAL_X_URL,
    process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE_URL,
    process.env.NEXT_PUBLIC_SOCIAL_DISCORD_URL,
  ]);

  const homeJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: siteName,
        url: absoluteUrl('/'),
        description: siteDescription,
        logo: logoUrl || undefined,
        image: shareImage,
        sameAs: sameAs.length > 0 ? sameAs : undefined,
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer support',
          url: absoluteUrl('/contact'),
          availableLanguage: ['zh-CN'],
        },
      },
      {
        '@type': 'WebSite',
        name: siteName,
        url: absoluteUrl('/'),
        description: siteDescription,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${absoluteUrl('/app')}?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };

  const shouldShowPromoCard = Boolean(promoAnnouncement && String(promoAnnouncement?.content || '').trim());

  return (
    <div className="home-page space-y-8 pb-2 text-foreground">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd) }} />
      <h1 className="sr-only">APKScc 安卓游戏与应用下载平台</h1>

      <section className="flex flex-col gap-5 lg:h-[480px] lg:flex-row lg:gap-6">
        <div className="w-full lg:h-full lg:w-3/4">
          <HomeHeroCarousel bannerItems={bannerItems} compact className="h-full" />
        </div>
        <div className="grid w-full grid-cols-1 gap-5 sm:grid-cols-2 lg:h-full lg:w-1/4 lg:grid-cols-1 lg:gap-6">
          <HomeQuickSearchCard />

          <section className="flex flex-col justify-between rounded-2xl border-t-2 border-tone-blue bg-white p-5 shadow-sm dark:border-t-tone-blue dark:bg-[#111824]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-lg font-semibold text-[#2c2f30] dark:text-[#edf2fb]">
                  <Smartphone className="h-4 w-4 text-tone-blue" />
                  ACBOX 客户端下载
                </h3>
                <span className="rounded-full bg-[#eff1f2] px-2 py-0.5 text-[10px] font-bold text-[#595c5d] dark:bg-[#223043] dark:text-[#9ca6b8]">
                  {downloadVersion ? `v${downloadVersion}` : '最新版'}
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-[#e0e3e4] bg-white p-1.5 shadow-sm dark:border-[#2a3442] dark:bg-[#0f1723]">
                  {downloadQrCodeDataUrl ? (
                    <img
                      src={downloadQrCodeDataUrl}
                      alt="ACBOX 下载二维码"
                      width={80}
                      height={80}
                      decoding="async"
                      className="h-full w-full rounded-lg object-contain"
                    />
                  ) : (
                    <QrCode className="h-9 w-9 text-[#757778] dark:text-[#9ca6b8]" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1 text-xs font-bold text-[#005e9f] dark:text-[#7fc1ff]">
                    <Zap className="h-3.5 w-3.5" />
                    更流畅体验
                  </p>
                  <p className="flex items-center gap-1 text-xs font-bold text-[#755700] dark:text-[#f4c97a]">
                    <Sparkles className="h-3.5 w-3.5" />
                    独家签到特权
                  </p>
                  {downloadSize && <p className="text-[11px] font-semibold text-[#595c5d] dark:text-[#9ca6b8]">安装包大小：{downloadSize}</p>}
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-2.5">
              {androidDownloadIsExternal ? (
                <a
                  href={androidDownloadHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#005e9f] py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#004a7e]"
                >
                  <Download className="h-4 w-4" />
                  Android 下载
                </a>
              ) : (
                <Link
                  href={androidDownloadHref}
                  prefetch={false}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#005e9f] py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#004a7e]"
                >
                  <Download className="h-4 w-4" />
                  Android 下载
                </Link>
              )}
              {iosDownloadIsExternal ? (
                <a
                  href={iosDownloadHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#e0e3e4] py-2.5 text-sm font-bold text-[#2c2f30] transition-colors hover:bg-[#d1d5d7] dark:bg-[#223043] dark:text-[#edf2fb] dark:hover:bg-[#2a3b52]"
                >
                  <Apple className="h-4 w-4" />
                  iOS 下载
                </a>
              ) : (
                <Link
                  href={iosDownloadHref}
                  prefetch={false}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#e0e3e4] py-2.5 text-sm font-bold text-[#2c2f30] transition-colors hover:bg-[#d1d5d7] dark:bg-[#223043] dark:text-[#edf2fb] dark:hover:bg-[#2a3b52]"
                >
                  <Apple className="h-4 w-4" />
                  iOS 下载
                </Link>
              )}
            </div>
          </section>
        </div>
      </section>

      {homeData.announcements ? <GameAnnouncements announcements={homeData.announcements} position="home" /> : null}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-12 xl:gap-10">
        <div className="space-y-8 xl:col-span-8">
          {mainAlbumSections.map(({ kind, album, games }) => {
            if (kind === 'recent') {
              return (
                <RecentUpdatesSection
                  key={album._id}
                  title={album.title || '最近更新'}
                  games={games.map(toHomeRecentGame)}
                  fallbackImage={FALLBACK_GAME_IMAGE}
                  viewAllHref={getAlbumHref(album)}
                />
              );
            }

            if (kind === 'showcase') {
              return (
                <section key={album._id}>
                  <div className="mb-5 flex items-end justify-between">
                    <div>
                      <h3 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
                        <Star className="h-5 w-5 fill-[#b71211] text-[#b71211]" />
                        {album.title || '重磅推荐'}
                      </h3>
                      <p className="mt-1 text-sm font-medium text-[#595c5d] dark:text-[#9ca6b8]">编辑精选必玩佳作</p>
                    </div>
                    <Link href={getAlbumHref(album)} prefetch={false} className="text-sm font-bold text-[#005e9f] hover:underline">
                      查看全部
                      <span className="sr-only">{album.title || '重磅推荐'}</span>
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-3.5">
                    {games.map((game) => (
                      <article
                        key={game._id}
                        className="group relative flex h-full w-full flex-col rounded-2xl border border-border/60 bg-white p-2 shadow-sm transition-shadow hover:shadow-md dark:bg-[#111824]"
                      >
                        {typeof game.star === 'number' && game.star > 0 && (
                          <div className="absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                            <Star className="h-3 w-3 fill-[#fdc003] text-[#fdc003]" />
                            {game.star.toFixed(1)}
                          </div>
                        )}
                        <div className="relative mb-2 h-32 w-full overflow-hidden rounded-xl bg-[#e6e8ea] dark:bg-[#1a2433]">
                          <Image
                            src={game.header_image || game.icon || FALLBACK_GAME_IMAGE}
                            alt={resolveGameName(game)}
                            fill
                            className="rounded-xl object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                            sizes="(max-width: 767px) 50vw, 25vw"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <h4 className="min-w-0 flex-1 truncate text-sm font-semibold">{resolveGameName(game)}</h4>
                          {game.metadata?.region && (
                            <span className="inline-flex rounded-md bg-[#eff1f2] px-1 py-0.5 text-[10px] font-bold text-[#595c5d] dark:bg-[#223043] dark:text-[#9ca6b8]">
                              {game.metadata.region}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-1 text-[11px] text-[#595c5d] dark:text-[#9ca6b8]">{game.summary || game.tags?.[0] || '精品推荐'}</p>
                        <GameCardMetaLine meta={getGameCardMeta(game)} />
                        <CardDownloadCta pkg={game.pkg} tone="soft" className="relative z-40 mt-1.5 w-full py-1" />
                        <Link
                          href={getGameHref(game)}
                          prefetch={false}
                          className="absolute inset-0 z-30 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                          aria-label={`查看${resolveGameName(game)}详情`}
                        >
                          <span className="sr-only">查看{resolveGameName(game)}详情</span>
                        </Link>
                      </article>
                    ))}
                  </div>
                </section>
              );
            }

            if (kind === 'prereg') {
              // 信息列表：48px 图标 + 名字/评分/简介三行 + 关注胶囊，行间只用分隔线，不用卡片。
              return (
                <section key={album._id}>
                  <div className="mb-4 flex items-end justify-between gap-3">
                    <div>
                      <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{album.title || '事前登录'}</h3>
                      {album.subtitle && (
                        <p className="mt-1 text-sm text-[#595c5d] dark:text-[#9ca6b8]">{album.subtitle}</p>
                      )}
                    </div>
                    <Link href={getAlbumHref(album)} prefetch={false} className="shrink-0 text-sm font-bold text-[#005e9f] hover:underline">
                      查看全部
                      <span className="sr-only">{album.title || '事前登录'}</span>
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
                    {games.slice(0, 24).map((game) => {
                      const score = typeof game.star === 'number' ? game.star : Number(game.star || 0);
                      const hasScore = Number.isFinite(score) && score > 0;
                      const deviceLabel = Array.from(
                        new Set(
                          (Array.isArray(game.metadata?.deviceList) ? game.metadata.deviceList : [])
                            .map((item) => formatDeviceLabel(item))
                            .filter(Boolean),
                        ),
                      )
                        .slice(0, 2)
                        .join(' / ');
                      const gameName = resolveGameName(game);

                      return (
                        <article
                          key={game._id}
                          className="group relative flex items-center gap-3 border-b border-border/60 py-2.5"
                        >
                          <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl bg-[#eff1f2] dark:bg-[#223043]">
                            <Image
                              src={game.icon || FALLBACK_GAME_IMAGE}
                              alt={gameName}
                              fill
                              className="object-cover"
                              sizes="48px"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-sm font-semibold transition-colors group-hover:text-[#005e9f]"
                              title={gameName}
                            >
                              {gameName}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-semibold text-[#595c5d] dark:text-[#9ca6b8]">
                              {hasScore ? (
                                <>
                                  <Star className="h-3 w-3 shrink-0 fill-[#fdc003] text-[#fdc003]" />
                                  {score.toFixed(1)}
                                </>
                              ) : deviceLabel ? (
                                <>
                                  <Smartphone className="h-3 w-3 shrink-0 text-tone-blue" />
                                  {deviceLabel}
                                </>
                              ) : (
                                <span>{game.tags?.[0] || '预约中'}</span>
                              )}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-[#8a8d8f] dark:text-[#7c8798]">
                              {game.summary || '上线前预约，开服第一时间收到提醒'}
                            </p>
                          </div>
                          <PreregFollowButton appId={game._id} gameName={gameName} />
                          <Link
                            href={getGameHref(game)}
                            prefetch={false}
                            className="absolute inset-0 z-30 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                            aria-label={`查看${gameName}预约详情`}
                          >
                            <span className="sr-only">查看{gameName}预约详情</span>
                          </Link>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            }

            if (kind === 'hero') {
              // 宽屏三张 21:9 大卡横滑（客户端组件负责左右按钮与原生横滑）。
              return (
                <HeroScrollSection
                  key={album._id}
                  title={album.title || '今日推荐'}
                  games={games.map(toHomeHeroScrollGame)}
                  fallbackImage={FALLBACK_GAME_IMAGE}
                  viewAllHref={getAlbumHref(album)}
                />
              );
            }

            if (kind === 'marquee') {
              // 横滑小条：48px 图标 + 名字/评分两行，无卡片底板，原生横滑。
              return (
                <section key={album._id}>
                  <div className="mb-3 flex items-end justify-between gap-3">
                    <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                      <Flame className="h-4 w-4 text-tone-amber" />
                      {album.title || '热门推荐'}
                    </h3>
                    <Link href={getAlbumHref(album)} prefetch={false} className="shrink-0 text-sm font-bold text-[#005e9f] hover:underline">
                      查看全部
                      <span className="sr-only">{album.title || '热门推荐'}</span>
                    </Link>
                  </div>
                  <div className="flex gap-4 overflow-x-auto pb-2 [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [-ms-overflow-style:none]">
                    {games.slice(0, 12).map((game) => {
                      const score = typeof game.star === 'number' ? game.star : Number(game.star || 0);
                      const hasScore = Number.isFinite(score) && score > 0;
                      const gameName = resolveGameName(game);
                      const metaText = hasScore ? `${score.toFixed(1)}分` : '新游';
                      const tag = String(game.tags?.[0] || '').trim();

                      return (
                        <article
                          key={game._id}
                          className="group relative flex w-auto flex-shrink-0 items-center gap-2.5"
                        >
                          <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl bg-[#eff1f2] dark:bg-[#223043]">
                            <Image
                              src={game.icon || FALLBACK_GAME_IMAGE}
                              alt={gameName}
                              fill
                              className="object-cover"
                              sizes="48px"
                            />
                          </div>
                          <div className="min-w-0 max-w-[9rem]">
                            <p
                              className="truncate text-xs font-semibold transition-colors group-hover:text-[#005e9f]"
                              title={gameName}
                            >
                              {gameName}
                            </p>
                            <p className="truncate text-[11px] text-[#595c5d] dark:text-[#9ca6b8]">
                              {metaText}
                              {tag ? ` · ${tag}` : ''}
                            </p>
                          </div>
                          <Link
                            href={getGameHref(game)}
                            prefetch={false}
                            className="absolute inset-0 z-30 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                            aria-label={`查看${gameName}详情`}
                          >
                            <span className="sr-only">查看{gameName}详情</span>
                          </Link>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            }

            // 兜底：非 Grid/Box/Pre/List 的样式沿用通用专辑网格。
            return (
              <section key={album._id}>
                <div className="mb-5 flex items-end justify-between">
                  <div>
                    <h3 className="text-xl font-semibold tracking-tight">{album.title || '推荐专辑'}</h3>
                    {album.subtitle && <p className="mt-1 text-sm text-[#595c5d] dark:text-[#9ca6b8]">{album.subtitle}</p>}
                  </div>
                  <Link href={getAlbumHref(album)} prefetch={false} className="text-sm font-bold text-[#005e9f] hover:underline">
                    查看全部
                    <span className="sr-only">{album.title || '推荐专辑'}</span>
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {games.slice(0, 6).map((game) => (
                    <article
                      key={game._id}
                      className="relative rounded-2xl border border-border/60 bg-white p-3 shadow-sm transition-shadow hover:shadow-md dark:bg-[#111824]"
                    >
                      <div className="relative mb-2.5 aspect-square overflow-hidden rounded-xl bg-[#e6e8ea] dark:bg-[#1a2433]">
                        <Image
                          src={game.icon || FALLBACK_GAME_IMAGE}
                          alt={resolveGameName(game)}
                          fill
                          className="object-cover"
                          sizes="(max-width: 640px) 45vw, 160px"
                        />
                      </div>
                      <p className="line-clamp-1 text-sm font-semibold">{resolveGameName(game)}</p>
                      <p className="mt-1 line-clamp-1 text-xs text-[#595c5d] dark:text-[#9ca6b8]">{game.tags?.[0] || game.summary || '热门推荐'}</p>
                      <GameCardMetaLine meta={getGameCardMeta(game)} className="mt-1" />
                      <CardDownloadCta pkg={game.pkg} tone="soft" className="relative z-40 mt-1.5 w-full" />
                      <Link
                        href={getGameHref(game)}
                        prefetch={false}
                        className="absolute inset-0 z-30 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                        aria-label={`查看${resolveGameName(game)}详情`}
                      >
                        <span className="sr-only">查看{resolveGameName(game)}详情</span>
                      </Link>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}

          {safeDynamicPosts.length > 0 && (
            <section className="rounded-2xl border border-border/70 bg-white p-3 shadow-sm sm:p-5">
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <h3 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
                    <MessageCircle className="h-5 w-5 text-[#b71211]" />
                    社区动态
                  </h3>
                  <p className="mt-1 text-sm font-medium text-[#595c5d]">玩家最近分享的动态</p>
                </div>
                <Link href="/community" prefetch={false} className="text-sm font-bold text-[#005e9f] hover:underline">
                  去社区
                </Link>
              </div>
              <HomeDynamicPosts posts={clientDynamicPosts} />
            </section>
          )}
        </div>

        <aside className="space-y-8 xl:col-span-4">
          <Link
            href="/updates"
            prefetch={false}
            className="flex items-center gap-3 rounded-2xl border border-border/70 bg-white p-4 shadow-sm transition-colors [@media(hover:hover)]:hover:border-primary/40 dark:bg-[#111824]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Clock3 className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">近 7 天更新榜</span>
              <span className="mt-0.5 block truncate text-xs text-[#595c5d] dark:text-[#9ca6b8]">
                看看最近有新版本的 30 款游戏
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#8a8d8f]" aria-hidden="true" />
          </Link>

          {rankingSections.map(({ album, games }) => (
            <section
              key={album._id}
              className="rounded-2xl border border-border/70 bg-white p-5 shadow-sm dark:bg-[#111824] sm:p-6"
            >
              <div className="mb-6 flex items-start justify-between gap-3">
                <h3 className="text-xl font-semibold tracking-tight">{album.title || '热门游戏'}</h3>
                <div className="flex flex-col items-end gap-2">
                  <Link href={getAlbumHref(album)} prefetch={false} className="text-sm font-bold text-[#005e9f] hover:underline">
                    查看全部
                    <span className="sr-only">{album.title || '热门游戏'}</span>
                  </Link>
                  <div className="rounded-full bg-[#eff1f2] p-1 text-[10px] font-bold text-[#595c5d] dark:bg-[#223043] dark:text-[#9ca6b8]">
                    <span className="rounded-full bg-white px-3 py-1 dark:bg-[#111824]">总榜</span>
                    <span className="px-3 py-1">新作</span>
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                {games.slice(0, 8).map((game, index) => (
                  <article key={game._id} className="group relative flex items-center gap-3">
                    <span
                      className={`w-8 text-center text-xl font-semibold ${
                        index === 0 ? 'text-[#b71211]' : index === 1 ? 'text-[#b71211]/75' : index === 2 ? 'text-[#b71211]/55' : 'text-[#abadae]'
                      }`}
                    >
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl bg-[#eff1f2] dark:bg-[#223043]">
                      <Image
                        src={game.icon || FALLBACK_GAME_IMAGE}
                        alt={resolveGameName(game)}
                        fill
                        className="object-cover"
                        sizes="48px"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold group-hover:text-[#b71211]">{resolveGameName(game)}</p>
                      <p className="truncate text-xs text-[#595c5d] dark:text-[#9ca6b8]">
                        {game.tags?.[0] || '热门'} · {typeof game.star === 'number' && game.star > 0 ? `${game.star.toFixed(1)}分` : '玩家推荐'}
                      </p>
                    </div>
                    {index < 3 && <Flame className="h-4 w-4 text-tone-amber" />}
                    <Link
                      href={getGameHref(game)}
                      prefetch={false}
                      className="absolute inset-0 z-30 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                      aria-label={`查看${resolveGameName(game)}详情`}
                    >
                      <span className="sr-only">查看{resolveGameName(game)}详情</span>
                    </Link>
                  </article>
                ))}
              </div>
              <Link
                href="/rankings"
                prefetch={false}
                className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-[#eff1f2] py-2 text-sm font-semibold text-[#595c5d] transition-colors hover:bg-[#e0e3e4] dark:bg-[#223043] dark:text-[#9ca6b8] dark:hover:bg-[#2a3b52]"
              >
                查看完整榜单
              </Link>
            </section>
          ))}

          {toolsSections.map(({ album, games }) => (
            <section key={album._id} className="rounded-2xl border border-border/60 bg-[#e6e8ea] p-5 sm:p-6">
              <div className="mb-5 flex items-end justify-between gap-3">
                <h3 className="flex items-center gap-2 text-lg font-semibold">
                  <Wrench className="h-5 w-5 text-tone-blue" />
                  {album.title || '效率工具'}
                </h3>
                <Link href={getAlbumHref(album)} prefetch={false} className="text-sm font-bold text-[#005e9f] hover:underline">
                  查看全部
                  <span className="sr-only">{album.title || '效率工具'}</span>
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {games.slice(0, 6).map((game) => (
                  <article
                    key={game._id}
                    className="relative rounded-2xl bg-white p-4 text-center shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="relative mx-auto mb-2.5 h-12 w-12 overflow-hidden rounded-full bg-[#eff1f2]">
                      <Image
                        src={game.icon || FALLBACK_GAME_IMAGE}
                        alt={resolveGameName(game)}
                        fill
                        className="object-cover"
                        sizes="48px"
                      />
                    </div>
                    <p className="line-clamp-1 text-sm font-semibold">{resolveGameName(game)}</p>
                    <Link
                      href={getGameHref(game)}
                      prefetch={false}
                      className="absolute inset-0 z-30 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005e9f]"
                      aria-label={`查看${resolveGameName(game)}详情`}
                    >
                      <span className="sr-only">查看{resolveGameName(game)}详情</span>
                    </Link>
                  </article>
                ))}
              </div>
            </section>
          ))}

          {shouldShowPromoCard ? (
          <section className="relative overflow-hidden rounded-2xl border border-border/70 bg-[#b71211] p-6 text-white">
            <div className="relative z-10">
              <h3 className="text-xl font-semibold leading-tight">
                {promoAnnouncement?.title || '加入 ACBOX'}
                <br />
                开发者计划
              </h3>
              <p className="mt-2 text-sm text-white/85">
                {promoAnnouncement?.summary || promoAnnouncement?.content || '让你的作品被更多玩家看见。'}
              </p>
              {promoIsExternal ? (
                <a
                  href={promoHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 inline-flex items-center rounded-full bg-white px-5 py-2 text-sm font-semibold text-[#b71211] transition-colors hover:opacity-90"
                >
                  立即申请
                </a>
              ) : (
                <Link
                  href={promoHref}
                  prefetch={false}
                  className="mt-5 inline-flex items-center rounded-full bg-white px-5 py-2 text-sm font-semibold text-[#b71211] transition-colors hover:opacity-90"
                >
                  立即申请
                </Link>
              )}
            </div>
          </section>
          ) : null}
        </aside>
      </div>

      {safeNewsItems.length > 0 && (
        <HomeNewsListReplica
          title="最新资讯"
          subtitle="最新上架的资讯与公告"
          moreHref="/community"
          articles={safeNewsItems}
          fallbackImage={FALLBACK_GAME_IMAGE}
        />
      )}
    </div>
  );
}
