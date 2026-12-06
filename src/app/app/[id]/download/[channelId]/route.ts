import { NextResponse, type NextRequest } from 'next/server';

import { apiUrl } from '@/lib/api';
import { readCardDownloadSurface } from '@/lib/card-download-entry';
import { normalizeDownloadPagePath } from '@/lib/download-path';
import {
  describeDownloadErrorPage,
  renderDownloadErrorPage,
} from '@/lib/download-error-page';
import {
  requestDownloadIssuedUrl,
  type DownloadIssuedRequestOutcome,
} from '@/lib/download-issued-request';
import {
  resolveDownloadLandingMode,
  resolveDownloadPagePath,
  shouldShowLanding,
} from '@/lib/download-landing';
import {
  decideDownloadRedirect,
  resolveIssuedDownloadUrl,
} from '@/lib/game-download-redirect';

/**
 * 下载 302 入口：`/app/[id]/download/[channelId]`。
 *
 * 服务端调 interface 的 `POST /game/getAppDownload` 拿真实地址后 302 过去；
 * 计数（download_url_issued / download_count）仍由 interface 在同一个 POST 里完成。
 * 这样详情页的下载链接在禁用 JS 的 HTML 里也能点，爬虫也能跟到真实文件。
 *
 * 不新增 interface 路由是有意为之：新增路由要重导 OpenAPI 契约，而本机跑不起
 * `contract:export`（需要 API + Mongo），生成物又不许手改。
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * 3 秒失败可见（待决策 #140）：上游请求总预算 2800ms（含 1 次重试），
 * 超时就回详情页的失败提示，不把用户挂在「点了没反应」的等待里。
 * 预算与重试规则见 `@/lib/download-issued-request`。
 */
const NO_STORE = { 'cache-control': 'no-store' } as const;
const VISITOR_UA_MAX_LENGTH = 256;
/**
 * 下载中转端点不进索引（待决策 #74）：它 302 到网盘/CDN，目标文件死了就是
 * 一条死链，被收录只会给 Bing 的 Crawl Errors 添数。`follow` 保留，
 * 让已经抓到的页面还能顺着回到游戏页。
 */
const NO_INDEX = { 'x-robots-tag': 'noindex, follow' } as const;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; channelId: string }> },
) {
  const params = await context.params;
  const requestId =
    String(request.headers.get('x-request-id') || '').trim() ||
    `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  // 列表卡直下（#315）：来源位随 query 进来，只认 `surface=list`；
  // 其它入口不带该参数，行为与改动前一致。
  const cardSurface = readCardDownloadSurface(new URL(request.url).searchParams.get('surface'));

  // 落地页分流（#179）：`off` 时下面整段不生效，行为与改动前逐字节一致。
  const landingMode = resolveDownloadLandingMode(process.env.DOWNLOAD_LANDING_MODE);
  const landingTarget = resolveDownloadPagePath(params?.id, params?.channelId, request);

  if (landingMode !== 'off' && landingTarget && shouldShowLanding(request, landingMode)) {
    // 307 保持方法语义；这里没有调 interface，所以不产生签发/计数事件。
    // 列表卡的来源位要穿过落地页，落页后的「继续下载」才能继续按 list 归因。
    return new NextResponse(null, {
      status: 307,
      headers: {
        ...NO_STORE,
        ...NO_INDEX,
        location: cardSurface ? `${landingTarget.path}?surface=${cardSurface}` : landingTarget.path,
      },
    });
  }

  // 归因（#179）：从落地页「继续下载」发出的请求记 `/download/{id}/{channelId}`，
  // 站内其余入口仍记 `/app/{id}`；`off` 下恒走后者，与改动前一致。
  const downloadPagePath =
    landingMode === 'off'
      ? normalizeDownloadPagePath(`/app/${encodeURIComponent(String(params?.id || ''))}`)
      : normalizeDownloadPagePath(landingTarget?.pagePath) ||
        normalizeDownloadPagePath(`/app/${encodeURIComponent(String(params?.id || ''))}`);

  // 发起请求的结果单独留存：`decideDownloadRedirect` 只消费 `{ok, payload}`，
  // 而 attempts / elapsed_ms / 失败分类只在这里落日志（24h 巡检口径）。
  const issuedState: { current: DownloadIssuedRequestOutcome | null } = { current: null };
  const decision = await decideDownloadRedirect({
    id: params?.id,
    channelId: params?.channelId,
    requestIssuedUrl: async (body) => {
      const outcome = await requestDownloadIssuedUrl({
        endpoint: apiUrl('/game/getAppDownload'),
        body,
        headers: buildIssuedHeaders(request, requestId, downloadPagePath, cardSurface),
      });
      issuedState.current = outcome;
      return outcome.result;
    },
  });

  const issued = issuedState.current;
  const issuedUrl = issued?.result.ok
    ? resolveIssuedDownloadUrl(issued.result.payload)
    : null;
  const logBase = {
    request_id: requestId,
    channel_id: String(params?.channelId || '').slice(0, 64),
    attempts: issued?.attempts ?? 0,
    elapsed_ms: issued?.elapsedMs ?? 0,
    aborted: issued?.aborted ?? false,
  };

  if (issued && !issuedUrl) {
    // 失败聚合日志的事件名保持不变，hk 巡检继续按这个 grep；新增 attempts/outcome。
    console.error('[download-redirect] interface request failed', {
      ...logBase,
      outcome: 'error_page',
      failure: issued.failure ?? 'no_url',
      ...(issued.status !== undefined ? { status: issued.status } : {}),
      ...(issued.error ? { error: issued.error } : {}),
    });
  }

  if (decision.kind === 'error_page') {
    // 显式错误页，不是裸 400/404 纯文本：说明原因 + 给出口 + noindex。
    const copy = describeDownloadErrorPage(decision.failure);
    console.error('[download-redirect] explicit error page', {
      ...logBase,
      outcome: 'error_page',
      status: copy.status,
      failure: decision.failure,
      app_id: String(params?.id || '').slice(0, 160),
    });
    return new NextResponse(
      renderDownloadErrorPage({
        status: copy.status,
        title: copy.title,
        message: copy.message,
        // 游戏不存在时不给「返回游戏页」：那里只会二次 404。
        appId: decision.failure === 'app_missing' ? undefined : params?.id,
        requestId,
      }),
      {
        status: copy.status,
        headers: {
          ...NO_STORE,
          ...NO_INDEX,
          'content-type': 'text/html; charset=utf-8',
        },
      },
    );
  }

  // 302 绝不能被 CDN / 浏览器缓存，否则计数与换渠道都失真。
  if (issuedUrl) {
    console.info('[download-redirect] issued', { ...logBase, outcome: 'success' });
  }
  return new NextResponse(null, {
    status: 302,
    headers: { ...NO_STORE, ...NO_INDEX, location: decision.location },
  });
}

function buildIssuedHeaders(
  request: NextRequest,
  requestId: string,
  pagePath: string,
  cardSurface = '',
): Record<string, string> {
  return {
    // 来源位：区分「服务端直出」与弹窗/原生 App，统计上必须能拆开。
    // 列表卡直下（#315）走 list_card；该值与 interface 的 DOWNLOAD_SURFACES 同一枚举。
    'x-ac-surface': cardSurface ? 'list_card' : 'detail_ssr',
    // 点击来源（待决策 #145）：这个 302 入口由详情页直链渲染，归 detail；
    // 列表卡 CTA 进入时归 list，与界面侧 download-click-source 口径一致。
    'x-ac-click-source': cardSurface ? 'list' : 'detail',
    // 页面路径：失败/签发事件按页面归因（待决策 #140）。
    ...(pagePath ? { 'x-ac-path': pagePath } : {}),
    // 真实访客 UA 转发给 interface：本请求的 UA 是 Next 的 fetch，不能用来判机器人。
    'x-ac-visitor-ua': resolveVisitorUserAgent(request),
    'x-request-id': requestId,
  };
}

function resolveVisitorUserAgent(request: NextRequest): string {
  return String(request.headers.get('user-agent') || '')
    .trim()
    .slice(0, VISITOR_UA_MAX_LENGTH);
}
