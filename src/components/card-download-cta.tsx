import { Download } from 'lucide-react';

import { buildCardDownloadHref } from '@/lib/card-download-entry';

/**
 * 列表卡「一键下载」CTA（#315）。
 *
 * 各列表面（首页专辑、最近更新、分类页、搜索结果、游戏库）此前只有「去详情」，
 * 这里统一成一个 CTA 样式：链到 `/download/app/[pkg]?surface=list`（302 入口），
 * 由服务端解析主渠道后进入原有签发链路——不直出直链、不新增 interface 接口。
 *
 * 用原生 `<a>` 而不是 next/link：目标不是页面而是 302 Route Handler，
 * Link 的预取会把「用户没点」的请求打进签发链路。`rel="nofollow"` 避免爬虫跟下载。
 *
 * 缺 pkg 时整块不渲染（与卡片信息行的降级口径一致，不占位）。
 */
export default function CardDownloadCta({
  pkg,
  label = '下载',
  tone = 'primary',
  className = '',
}: {
  pkg?: string | null;
  label?: string;
  tone?: 'primary' | 'soft';
  className?: string;
}) {
  const href = buildCardDownloadHref(pkg);
  if (!href) return null;

  const toneClass =
    tone === 'soft'
      ? 'bg-[#b3d4ff] text-[#004a7e] hover:bg-[#9cc8ff]'
      : 'bg-[#005e9f] text-white hover:opacity-90';

  return (
    <a
      href={href}
      rel="nofollow"
      data-card-cta="list"
      aria-label={`下载 ${String(pkg)}`}
      className={`inline-flex items-center justify-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${toneClass} ${className}`}
    >
      <Download className="h-3 w-3" aria-hidden="true" />
      {label}
    </a>
  );
}
