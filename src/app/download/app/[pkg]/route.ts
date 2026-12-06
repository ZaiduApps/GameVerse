import { NextResponse, type NextRequest } from 'next/server';

import { trackedApiFetch } from '@/lib/api';
import {
  buildCardDownloadRedirectPath,
  isSafeCardDownloadPkg,
  readCardDownloadSurface,
  resolvePrimaryCardDownloadChannel,
} from '@/lib/card-download-entry';
import { buildDownloadFailureLocation } from '@/lib/game-download-redirect';
import { classifyGameDetailPayload } from '@/lib/game-detail-resilience';

/**
 * 列表卡「一键下载」入口（#315）：`/download/app/[pkg]?surface=list`。
 *
 * 卡片上只有 pkg，原 302 入口需要 channelId。这里用现有的详情接口解析一次
 * 主渠道（与详情页/列表同一份数据，5 分钟缓存），再 302 进原签发链路
 * `/app/[id]/download/[channelId]`——下载计数、失败回跳、落地页分流全部复用，
 * 不在 HTML 里暴露直链。
 *
 * 解析失败按资源不可用回详情页（与 302 入口的失败口径一致），不返回 500。
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const NO_INDEX = { 'x-robots-tag': 'noindex, follow' } as const;
const DETAILS_TIMEOUT_MS = 4000;

type RouteContext = { params: Promise<{ pkg: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const params = await context.params;
  const pkg = String(params?.pkg || '').trim();
  const surface = readCardDownloadSurface(new URL(request.url).searchParams.get('surface'));

  if (!isSafeCardDownloadPkg(pkg)) {
    return new NextResponse('无效的包名', {
      status: 400,
      headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  let target: string | null = null;
  try {
    const response = await trackedApiFetch(
      `/game/details?param=${encodeURIComponent(pkg)}`,
      {
        // 主渠道变化频率以天计：5 分钟缓存足够新，也能挡住列表页点击的突发。
        cache: 'force-cache',
        next: { revalidate: 300 },
        timeoutMs: DETAILS_TIMEOUT_MS,
        logKey: 'card-download-entry',
      },
    );
    if (response.ok) {
      const parsed = classifyGameDetailPayload(await response.json());
      if (parsed.kind === 'ok') {
        target = buildCardDownloadRedirectPath({
          pkg,
          appId: parsed.data.app?._id,
          channelId: resolvePrimaryCardDownloadChannel(parsed.data.resources),
          surface,
        });
      }
    } else {
      console.warn('[card-download-entry] details responded with error', {
        pkg,
        status: response.status,
      });
    }
  } catch (error) {
    console.warn('[card-download-entry] details request failed', {
      pkg,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  if (!target) {
    return new NextResponse(null, {
      status: 302,
      headers: {
        ...NO_STORE,
        ...NO_INDEX,
        location: buildDownloadFailureLocation(pkg, 'resource'),
      },
    });
  }

  return new NextResponse(null, {
    status: 302,
    headers: { ...NO_STORE, ...NO_INDEX, location: target },
  });
}
