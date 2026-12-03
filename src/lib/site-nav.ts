import type { SiteNavItem } from '@/types';

export const SITE_NAV_MAX_DEPTH = 5;

export const DEFAULT_SITE_NAV_ITEMS: SiteNavItem[] = [
  {
    id: 'home',
    label: '首页',
    href: '/',
    icon: 'home',
    priority: 'primary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'app',
    label: '游戏库',
    href: '/app',
    icon: 'library',
    priority: 'primary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'rankings',
    label: '排行榜',
    href: '/rankings',
    icon: 'bar-chart-3',
    priority: 'primary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'community',
    label: '社区',
    href: '/community',
    icon: 'users',
    priority: 'primary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'box',
    label: '盒子',
    href: '/download/app',
    icon: 'download',
    priority: 'secondary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'submit',
    label: '资源投稿',
    href: '/submit-resource',
    icon: 'upload-cloud',
    priority: 'secondary',
    variant: 'default',
    open_in_new_tab: false,
    enabled: true,
  },
  {
    id: 'ai',
    label: 'AI',
    href: '/ai',
    icon: 'antigravity',
    priority: 'primary',
    variant: 'antigravity',
    open_in_new_tab: true,
    enabled: true,
  },
];

export function isSafeNavHref(href?: string): boolean {
  const value = String(href || '').trim();
  if (!value) return false;
  if (/^(?:javascript|data|vbscript):/i.test(value)) return false;
  return /^(\/(?!\/)|https?:\/\/)/i.test(value);
}

export function isExternalNavHref(href?: string): boolean {
  return /^https?:\/\//i.test(String(href || '').trim());
}

function sanitizeNavTree(
  items: unknown,
  depth = 1,
  state: { count: number } = { count: 0 },
): SiteNavItem[] {
  if (!Array.isArray(items) || depth > SITE_NAV_MAX_DEPTH || state.count >= 200) {
    return [];
  }

  const out: SiteNavItem[] = [];
  for (let index = 0; index < items.length; index += 1) {
    if (state.count >= 200) break;
    const raw = items[index] as Partial<SiteNavItem> | null | undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (raw.enabled === false) continue;

    const label = String(raw.label || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!label) continue;
    state.count += 1;

    const rawHref = String(raw.href || '').trim();
    const href = isSafeNavHref(rawHref) ? rawHref : '';
    const children =
      depth < SITE_NAV_MAX_DEPTH && Array.isArray(raw.children)
        ? sanitizeNavTree(raw.children, depth + 1, state)
        : [];

    if (!href && children.length === 0) continue;

    const rawIcon = String(raw.icon || '')
      .trim()
      .replace(/^lucide:/i, '')
      .toLowerCase();
    const icon = /^[a-z0-9-]{1,48}$/.test(rawIcon) ? rawIcon : undefined;
    const description = String(raw.description || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const id = String(raw.id || '').trim() || `nav-${depth}-${index + 1}-${state.count}`;

    out.push({
      id,
      label,
      ...(href ? { href } : {}),
      ...(icon ? { icon } : {}),
      open_in_new_tab: Boolean(raw.open_in_new_tab),
      variant: raw.variant === 'antigravity' ? 'antigravity' : 'default',
      priority: raw.priority === 'secondary' ? 'secondary' : 'primary',
      enabled: true,
      ...(description ? { description } : {}),
      ...(children.length > 0 ? { children } : {}),
    });
  }

  return out;
}

export function resolveSiteNavItems(raw?: SiteNavItem[] | null): SiteNavItem[] {
  const sanitized = sanitizeNavTree(raw);
  return sanitized.length > 0 ? sanitized : DEFAULT_SITE_NAV_ITEMS;
}

export function isNavItemHrefActive(href: string | undefined, pathname: string): boolean {
  const normalizedHref = String(href || '').trim();
  if (!normalizedHref || isExternalNavHref(normalizedHref)) return false;
  const cleanHref = normalizedHref.split(/[?#]/)[0] || '/';
  if (cleanHref === '/') return pathname === '/';
  return pathname === cleanHref || pathname.startsWith(`${cleanHref}/`);
}

export function isNavTreeActive(item: SiteNavItem, pathname: string): boolean {
  if (isNavItemHrefActive(item.href, pathname)) return true;
  if (!Array.isArray(item.children) || item.children.length === 0) return false;
  return item.children.some((child) => isNavTreeActive(child, pathname));
}
