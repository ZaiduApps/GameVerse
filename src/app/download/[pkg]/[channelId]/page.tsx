import { cache } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, ArrowRight, Download, LifeBuoy } from 'lucide-react';

import DownloadLandingContinue from '@/components/download-landing-continue';
import GameFaqSection from '@/components/game-detail/GameFaqSection';
import GameTrustStrip from '@/components/game-detail/GameTrustStrip';
import Breadcrumbs from '@/components/layout/Breadcrumbs';
import GameDetailSection from '@/app/app/[id]/GameDetailSection';
import GameScreenshotGallery from '@/app/app/[id]/GameScreenshotGallery.client';
import { applyLiveVersionHighlights } from '@/app/app/[id]/game-detail-highlights';
import { formatDescriptionHtml } from '@/app/app/[id]/game-detail-presenter';
import { trackedApiFetch } from '@/lib/api';
import { BREADCRUMB_ROOT } from '@/lib/breadcrumbs';
import {
  buildDownloadLandingMetadata,
  buildDownloadLandingView,
  type DownloadLandingView,
} from '@/lib/download-landing';
import {
  faqMarkdownToPlainText,
  normalizeGameFaqItems,
  selectDedicatedGameFaqItems,
} from '@/lib/game-faq';
import { isDownloadChannelId, resolveDownloadRedirectId } from '@/lib/game-download-redirect';
import { buildDetailJsonLd } from '@/lib/game-detail-jsonld';
import { classifyGameDetailPayload } from '@/lib/game-detail-resilience';
import { resolveGameName } from '@/lib/game-display-name';
import { readGameSeoAliases } from '@/lib/game-seo-aliases';
import { getPreviewImageUrl } from '@/lib/image-preview';
import { normalizeRecommendedGamesPayload } from '@/lib/recommended-games';
import {
  absoluteUrl,
  getSiteShareImageUrl,
  normalizeText,
  resolveGameSeoImage,
} from '@/lib/seo';
import { getPublicSiteConfig } from '@/lib/site-config';
import type {
  ApiDownloadResource,
  ApiGameDetail,
  ApiRecommendedGame,
  GameDetailData,
  SiteConfig,
} from '@/types';

/**
 * 直达下载落地页（#179）：`/download/[pkg]/[channelId]`。
 *
 * 外部浏览器从 302 入口被分流到这里，先看版本/包大小/更新日/来源/校验值，
 * 再点「继续下载」走原 `/app/{pkg}/download/{channelId}?confirm=1`（计数与签发不变）。
 *
 * 这是转化页不是 SEO 页：恒 noindex，canonical 指回详情页，不进 sitemap。
 * 渠道匹配不到、上游故障都渲染带出口的提示页，不抛 500，也不渲染空壳。
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const LANDING_API_TIMEOUT_MS = 8000;
const RECOMMENDED_GAMES_TIMEOUT_MS = 5000;
const RECOMMENDED_GAMES_REVALIDATE_SECONDS = 900;

type LandingData =
  | {
      status: 'ok';
      app: ApiGameDetail;
      resources: ApiDownloadResource[];
      faq: GameDetailData['faq'];
    }
  | { status: 'missing' }
  | { status: 'unavailable' };

const loadLandingData = cache(async (id: string): Promise<LandingData> => {
  try {
    const response = await trackedApiFetch(
      `/game/details?param=${encodeURIComponent(id)}`,
      {
        cache: 'no-store',
        timeoutMs: LANDING_API_TIMEOUT_MS,
        logKey: 'download-landing',
      },
    );
    if (!response.ok) {
      if (response.status === 404) return { status: 'missing' };
      console.error('[download-landing] details responded with error', {
        param: id,
        status: response.status,
      });
      return { status: 'unavailable' };
    }

    const parsed = classifyGameDetailPayload(await response.json());
    if (parsed.kind === 'ok') {
      return {
        status: 'ok',
        app: parsed.data.app,
        resources: Array.isArray(parsed.data.resources) ? parsed.data.resources : [],
        faq: parsed.data.faq,
      };
    }
    if (parsed.kind === 'missing') return { status: 'missing' };
    console.error('[download-landing] details payload unusable', {
      param: id,
      reason: parsed.reason,
      message: parsed.message,
    });
    return { status: 'unavailable' };
  } catch (error) {
    console.error('[download-landing] details request failed', {
      param: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: 'unavailable' };
  }
});

const getSiteConfig = cache(async (): Promise<SiteConfig | null> => getPublicSiteConfig(300));

async function loadRecommendedGames(
  app: ApiGameDetail,
  fallbackId: string,
): Promise<ApiRecommendedGame[]> {
  const param = normalizeText(app.pkg || app._id || fallbackId);
  if (!param) return [];
  try {
    const response = await trackedApiFetch(
      `/game/recommendedApp?param=${encodeURIComponent(param)}`,
      {
        cache: 'force-cache',
        next: { revalidate: RECOMMENDED_GAMES_REVALIDATE_SECONDS },
        timeoutMs: RECOMMENDED_GAMES_TIMEOUT_MS,
        logKey: 'download-landing-recommended',
      },
    );
    if (!response.ok) {
      console.warn('[download-landing] recommended games responded with error', {
        param,
        status: response.status,
      });
      return [];
    }
    return normalizeRecommendedGamesPayload(await response.json(), app);
  } catch (error) {
    console.error('[download-landing] recommended games request failed', {
      param,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

function detailPathFor(pkg: string | null | undefined, fallbackId: string): string {
  return `/app/${encodeURIComponent(String(pkg || fallbackId || '').trim())}`;
}

function buildLandingMetadata({
  pkg,
  channelId,
  app,
  view,
  siteConfig,
}: {
  pkg: string;
  channelId: string;
  app: ApiGameDetail | null;
  view: DownloadLandingView | null;
  siteConfig: SiteConfig | null;
}): Metadata {
  const siteName = normalizeText(siteConfig?.basic?.site_name) || 'APKScc';
  if (!app || !view) {
    return buildDownloadLandingMetadata({
      pkg: app?.pkg || pkg,
      channelId,
      gameName: app ? resolveGameName(app) : '',
      channelName: view?.channelName || '',
      siteName,
      indexable: false,
    });
  }
  const heroImage = resolveGameSeoImage(app, getSiteShareImageUrl(siteConfig?.basic?.share_image));
  return buildDownloadLandingMetadata({
    pkg: view.pkg,
    channelId: view.channelId,
    gameName: view.gameName,
    channelName: view.channelName,
    version: view.version,
    sizeText: view.sizeText,
    updatedText: view.updatedText,
    summary: view.summary,
    tags: view.tags,
    siteName,
    heroImage,
    indexable: true,
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ pkg: string; channelId: string }>;
}): Promise<Metadata> {
  const { pkg, channelId } = await params;
  const [data, siteConfig] = await Promise.all([loadLandingData(pkg), getSiteConfig()]);
  const app = data.status === 'ok' ? data.app : null;
  const view =
    data.status === 'ok'
      ? buildDownloadLandingView({
          app: data.app,
          resources: data.resources,
          channelId,
          fallbackId: pkg,
        })
      : null;

  return buildLandingMetadata({ pkg, channelId, app, view, siteConfig });
}

function LandingFallback({
  title,
  message,
  detailHref,
}: {
  title: string;
  message: string;
  detailHref?: string;
}) {
  return (
    <section className="mx-auto w-full max-w-2xl px-4 py-12">
      <div className="rounded-2xl border border-border/60 bg-card p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-tone-amber" aria-hidden />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-foreground">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              {detailHref ? (
                <Link
                  href={detailHref}
                  className="inline-flex items-center gap-1 font-semibold text-primary underline decoration-dotted underline-offset-2"
                >
                  返回游戏详情
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              ) : null}
              <Link
                href="/help/install"
                className="inline-flex items-center gap-1 font-semibold text-primary underline decoration-dotted underline-offset-2"
              >
                查看安装排障
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function LandingReady({
  view,
  app,
  resources,
  faq,
  siteConfig,
  description,
}: {
  view: DownloadLandingView;
  app: ApiGameDetail;
  resources: ApiDownloadResource[];
  faq: GameDetailData['faq'];
  siteConfig: SiteConfig | null;
  description: string;
}) {
  const heroImage = resolveGameSeoImage(app, getSiteShareImageUrl(siteConfig?.basic?.share_image));
  const descriptionHtml = formatDescriptionHtml(app.description || app.summary);
  const highlights = applyLiveVersionHighlights(app.seo?.highlights, app.version).slice(0, 8);
  const faqItems = normalizeGameFaqItems(faq);
  const dedicatedFaqItems = selectDedicatedGameFaqItems(faq);

  const breadcrumbItems = [
    BREADCRUMB_ROOT,
    { name: view.gameName, href: view.detailHref },
    { name: view.channelName ? `${view.channelName}下载` : '下载' },
  ];

  const detailJsonLd = buildDetailJsonLd({
    game: app,
    reviewSummary: undefined,
    resources,
    description,
    aliases: readGameSeoAliases(app) || [],
    canonicalUrl: absoluteUrl(view.canonicalPath),
    heroImage,
    genre: view.tags[0] || '',
    screenshots: view.screenshots.slice(0, 5),
  });

  const recommendedJsonLd =
    view.recommendedGames.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: `${view.gameName} 推荐游戏`,
          itemListElement: view.recommendedGames.map((item, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: item.name,
            url: absoluteUrl(item.href),
          })),
        }
      : null;

  const faqJsonLd =
    dedicatedFaqItems.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: dedicatedFaqItems.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: faqMarkdownToPlainText(item.answer_markdown),
            },
          })),
        }
      : null;

  const infoRows: Array<{ label: string; value: string; mono?: boolean }> = [];
  if (view.channelName) infoRows.push({ label: '下载渠道', value: view.channelName });
  if (view.channelDescription) infoRows.push({ label: '渠道说明', value: view.channelDescription });
  if (view.version) infoRows.push({ label: '版本', value: view.version });
  if (view.sizeText) infoRows.push({ label: '包大小', value: view.sizeText });
  if (view.updatedText) infoRows.push({ label: '更新日期', value: view.updatedText });
  if (view.sourceLabel) infoRows.push({ label: '来源', value: view.sourceLabel });
  if (view.developer) infoRows.push({ label: '开发者', value: view.developer });
  if (view.pkg) infoRows.push({ label: '包名', value: view.pkg, mono: true });
  if (view.signature) infoRows.push({ label: 'SHA-256', value: view.signature, mono: true });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(detailJsonLd) }}
      />
      {recommendedJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(recommendedJsonLd) }}
        />
      ) : null}
      {faqJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      ) : null}

      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <Breadcrumbs items={breadcrumbItems} className="mb-4" />

        <section className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm sm:p-6 lg:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-border/60 bg-muted sm:h-24 sm:w-24">
              {view.icon ? (
                <Image
                  src={getPreviewImageUrl(view.icon, 320)}
                  alt={`${view.gameName} 图标`}
                  fill
                  priority
                  sizes="96px"
                  className="object-cover"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-foreground lg:text-2xl">{view.gameName}</h1>
                {view.channelName ? (
                  <span className="inline-flex items-center rounded-full border border-border/60 bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                    {view.channelName}
                  </span>
                ) : null}
              </div>
              {view.summary ? (
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{view.summary}</p>
              ) : null}
              {view.tags.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {view.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded-full border border-border/60 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <GameTrustStrip items={view.trustItems} className="mt-5" />
          <DownloadLandingContinue
            href={view.continueHref}
            pkg={view.pkg}
            channelId={view.channelId}
          />
          <p className="mt-2 text-center text-xs text-muted-foreground">
            点击后会跳转到渠道资源地址；下载与安装由设备与渠道完成。
          </p>
          {view.signatureShort ? (
            <p className="mt-3 break-all text-center text-xs text-muted-foreground">
              SHA-256：<code className="font-mono text-foreground">{view.signatureShort}</code>
              <span className="ml-1">（前 12 位）</span>
            </p>
          ) : null}
        </section>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
          <div className="space-y-4">
            {view.screenshots.length > 0 ? (
              <GameDetailSection id="download-screenshots" title="游戏截图">
                <GameScreenshotGallery
                  gameName={view.gameName}
                  screenshots={view.screenshots}
                  icon={view.icon}
                />
              </GameDetailSection>
            ) : null}

            {descriptionHtml || highlights.length > 0 || view.tags.length > 0 ? (
              <GameDetailSection id="download-introduction" title="游戏介绍">
                {view.tags.length > 0 ? (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {view.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-full border border-border/60 bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
                      >
                        # {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
                {descriptionHtml ? (
                  <div
                    className="text-sm leading-7 text-muted-foreground [&_a]:text-primary [&_img]:my-3 [&_p]:mb-3 [&_p:last-child]:mb-0"
                    dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                  />
                ) : null}
                {highlights.length > 0 ? (
                  <div className="mt-4 border-t border-border/40 pt-3">
                    <p className="mb-2 text-sm font-bold text-foreground">游戏特色</p>
                    <ul className="grid gap-1.5 text-sm leading-7 text-muted-foreground sm:grid-cols-2">
                      {highlights.map((highlight, index) => (
                        <li key={index} className="list-inside list-disc">
                          {highlight}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </GameDetailSection>
            ) : null}

            {view.recommendedGames.length > 0 ? (
              <GameDetailSection id="download-recommended" title="推荐游戏">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {view.recommendedGames.map((item) => (
                    <Link
                      key={item.key}
                      href={item.href}
                      prefetch={false}
                      className="flex items-start gap-3 rounded-xl border border-border/60 bg-card p-3 shadow-sm transition-colors [@media(hover:hover)]:hover:border-primary/40"
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted">
                        {item.icon ? (
                          <Image
                            src={getPreviewImageUrl(item.icon, 96)}
                            alt={`${item.name} 图标`}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Download className="h-5 w-5" aria-hidden />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {item.name}
                        </p>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {item.meta}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </GameDetailSection>
            ) : null}

            {faqItems.length > 0 ? (
              <GameFaqSection id="download-faq" title="常见问题" items={faqItems} />
            ) : null}
          </div>

          <aside className="space-y-4">
            <GameDetailSection id="download-info" title="下载信息">
              <dl className="grid gap-2 text-sm">
                {infoRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-start justify-between gap-3 border-b border-border/40 pb-2 last:border-b-0 last:pb-0"
                  >
                    <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
                    <dd
                      className={
                        row.mono
                          ? 'min-w-0 break-all text-right font-mono text-xs text-foreground'
                          : 'min-w-0 text-right text-foreground'
                      }
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </GameDetailSection>

            <details className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
                <LifeBuoy className="h-4 w-4 text-tone-blue" aria-hidden />
                下载/安装遇到问题？
              </summary>
              <ul className="mt-3 grid gap-2 text-sm">
                {view.troubleshooting.map((item) => (
                  <li key={item.href + item.label}>
                    <Link
                      href={item.href}
                      className="text-primary underline decoration-dotted underline-offset-2"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>

            <p className="text-center text-sm">
              <Link
                href={view.detailHref}
                className="inline-flex items-center gap-1 font-semibold text-primary underline decoration-dotted underline-offset-2"
              >
                返回游戏详情
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </p>
          </aside>
        </div>
      </div>
    </>
  );
}

export default async function DownloadLandingPage({
  params,
  searchParams,
}: {
  params: Promise<{ pkg: string; channelId: string }>;
  searchParams: Promise<{ surface?: string }>;
}) {
  const { pkg, channelId } = await params;
  const { surface } = await searchParams;

  // 与 302 入口同一套格式校验；非法路径直接 404，不查上游。
  if (!resolveDownloadRedirectId(pkg) || !isDownloadChannelId(channelId)) {
    notFound();
  }

  const data = await loadLandingData(pkg);
  if (data.status === 'missing') {
    return (
      <LandingFallback
        title="游戏不存在或已下线"
        message="这个下载链接对应的游戏已经不在目录里，请回到游戏库重新查找。"
      />
    );
  }
  if (data.status === 'unavailable') {
    return (
      <LandingFallback
        title="暂时无法获取下载信息"
        message="下载信息暂时取不到，请稍后重试；你也可以直接回到游戏详情页重新下载。"
        detailHref={detailPathFor(null, pkg)}
      />
    );
  }

  const baseView = buildDownloadLandingView({
    app: data.app,
    resources: data.resources,
    channelId,
    fallbackId: pkg,
    surface,
  });
  if (!baseView) {
    return (
      <LandingFallback
        title="该渠道暂不可用"
        message="这个下载渠道当前没有可用资源，请回到游戏详情页选择其它渠道或版本。"
        detailHref={detailPathFor(data.app.pkg, pkg)}
      />
    );
  }

  const [recommendedGames, siteConfig] = await Promise.all([
    loadRecommendedGames(data.app, pkg),
    getSiteConfig(),
  ]);
  const view =
    buildDownloadLandingView({
      app: data.app,
      resources: data.resources,
      channelId,
      fallbackId: pkg,
      surface,
      recommendedGames,
    }) || baseView;

  const metadata = buildLandingMetadata({
    pkg,
    channelId,
    app: data.app,
    view,
    siteConfig,
  });
  const description = typeof metadata.description === 'string' ? metadata.description : '';

  return (
    <LandingReady
      view={view}
      app={data.app}
      resources={data.resources}
      faq={data.faq}
      siteConfig={siteConfig}
      description={description}
    />
  );
}
