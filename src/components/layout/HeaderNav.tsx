'use client';

import Link from 'next/link';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { SiteNavIcon } from '@/components/layout/site-nav-icons';
import {
  isExternalNavHref,
  isNavItemHrefActive,
  isNavTreeActive,
} from '@/lib/site-nav';
import { cn } from '@/lib/utils';
import type { SiteNavItem } from '@/types';

interface NavRenderProps {
  items: SiteNavItem[];
  pathname: string;
  onPrefetch: (href: string) => void;
}

function NavAnchor({
  item,
  className,
  onPrefetch,
  onClick,
  children,
}: {
  item: SiteNavItem;
  className?: string;
  onPrefetch: (href: string) => void;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const href = String(item.href || '').trim();
  if (!href) {
    return (
      <button type="button" className={className} onClick={onClick}>
        {children}
      </button>
    );
  }
  const external = isExternalNavHref(href);
  const newTab = Boolean(item.open_in_new_tab || external);

  if (external || newTab) {
    return (
      <a
        href={href}
        target={newTab ? '_blank' : undefined}
        rel={newTab ? 'noopener noreferrer' : undefined}
        className={className}
        onClick={onClick}
      >
        {children}
      </a>
    );
  }

  return (
    <Link
      href={href}
      prefetch={false}
      onMouseEnter={() => onPrefetch(href)}
      onFocus={() => onPrefetch(href)}
      onClick={onClick}
      className={className}
    >
      {children}
    </Link>
  );
}

function DesktopSubmenuItem({
  item,
  depth,
  pathname,
  onPrefetch,
  onCloseAll,
}: {
  item: SiteNavItem;
  depth: number;
  pathname: string;
  onPrefetch: (href: string) => void;
  onCloseAll: () => void;
}) {
  const hasChildren = Array.isArray(item.children) && item.children.length > 0;
  const [open, setOpen] = useState(false);
  const [flipLeft, setFlipLeft] = useState(false);
  const itemRef = useRef<HTMLLIElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleOpen = () => {
    clearCloseTimer();
    if (hasChildren && itemRef.current && typeof window !== 'undefined') {
      const rect = itemRef.current.getBoundingClientRect();
      setFlipLeft(rect.right + 220 > window.innerWidth - 12);
    }
    setOpen(true);
  };

  const handleDelayedClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  useEffect(() => () => clearCloseTimer(), []);

  const active = isNavTreeActive(item, pathname);
  const selfActive = isNavItemHrefActive(item.href, pathname);
  const isNewTab = Boolean(item.open_in_new_tab || isExternalNavHref(item.href));

  return (
    <li
      ref={itemRef}
      className="relative"
      onMouseEnter={hasChildren ? handleOpen : undefined}
      onMouseLeave={hasChildren ? handleDelayedClose : undefined}
      onFocus={hasChildren ? handleOpen : undefined}
      onBlur={(e) => {
        if (hasChildren && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          handleDelayedClose();
        }
      }}
    >
      <NavAnchor
        item={item}
        onPrefetch={onPrefetch}
        onClick={() => {
          if (item.href) onCloseAll();
          else if (hasChildren) setOpen((prev) => !prev);
        }}
        className={cn(
          'group/sub flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors',
          selfActive
            ? 'bg-primary/12 font-semibold text-primary'
            : active
              ? 'bg-muted/70 font-medium text-primary'
              : 'text-foreground/85 hover:bg-muted/70 hover:text-primary',
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {item.icon ? (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted/80 text-muted-foreground transition-colors group-hover/sub:bg-primary/12 group-hover/sub:text-primary">
              <SiteNavIcon name={item.icon} size={15} />
            </span>
          ) : null}
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 truncate font-medium">
              <span className="truncate">{item.label}</span>
              {isNewTab && !hasChildren ? (
                <ExternalLink size={12} className="shrink-0 opacity-60" aria-hidden="true" />
              ) : null}
            </span>
            {item.description ? (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {item.description}
              </span>
            ) : null}
          </span>
        </span>
        {hasChildren ? (
          <ChevronRight
            size={14}
            className="shrink-0 text-muted-foreground transition-transform duration-150 group-hover/sub:translate-x-0.5"
            aria-hidden="true"
          />
        ) : null}
      </NavAnchor>

      {hasChildren && open ? (
        <div
          className={cn(
            'absolute top-0 z-50 min-w-[216px]',
            flipLeft ? 'right-full pr-1.5' : 'left-full pl-1.5',
          )}
          onMouseEnter={handleOpen}
          onMouseLeave={handleDelayedClose}
        >
          <ul className="rounded-2xl border border-border/60 bg-popover/95 p-1.5 shadow-sm backdrop-blur-md">
            {item.children!.map((child) => (
              <DesktopSubmenuItem
                key={child.id}
                item={child}
                depth={depth + 1}
                pathname={pathname}
                onPrefetch={onPrefetch}
                onCloseAll={() => {
                  setOpen(false);
                  onCloseAll();
                }}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

function DesktopTopItem({
  item,
  pathname,
  onPrefetch,
  compact = false,
}: {
  item: SiteNavItem;
  pathname: string;
  onPrefetch: (href: string) => void;
  compact?: boolean;
}) {
  const hasChildren = Array.isArray(item.children) && item.children.length > 0;
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleOpen = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const handleDelayedClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  useEffect(() => () => clearCloseTimer(), []);

  const selfActive = isNavItemHrefActive(item.href, pathname);
  const treeActive = isNavTreeActive(item, pathname);
  const isAntigravity = item.variant === 'antigravity';

  const triggerInner = (
    <>
      <SiteNavIcon name={item.icon} size={compact ? 14 : 16} className="shrink-0" />
      <span>{item.label}</span>
      {hasChildren ? (
        <ChevronDown
          size={13}
          className={cn(
            'shrink-0 opacity-75 transition-transform duration-150',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const baseTriggerClass = isAntigravity
    ? cn(
        'nav-antigravity-pill__inner font-semibold whitespace-nowrap',
        compact ? 'px-2.5 py-1 text-sm' : 'lg:px-2.5 xl:px-3.5 py-1.5 text-sm',
      )
    : cn(
        'inline-flex items-center justify-start gap-1.5 rounded-full font-semibold whitespace-nowrap transition-colors duration-150',
        compact ? 'px-2.5 py-1.5 text-sm' : 'lg:px-2.5 xl:px-3.5 py-2 text-sm',
        selfActive
          ? 'bg-primary text-primary-foreground shadow-sm'
          : treeActive
            ? 'bg-primary/12 text-primary'
            : 'text-foreground/80 hover:bg-primary/8 hover:text-primary',
      );

  return (
    <li
      className="relative"
      onMouseEnter={hasChildren ? handleOpen : undefined}
      onMouseLeave={hasChildren ? handleDelayedClose : undefined}
      onFocus={hasChildren ? handleOpen : undefined}
      onBlur={(e) => {
        if (hasChildren && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          handleDelayedClose();
        }
      }}
    >
      {isAntigravity ? (
        <span className="nav-antigravity-pill" data-active={treeActive ? 'true' : 'false'}>
          <NavAnchor
            item={item}
            onPrefetch={onPrefetch}
            onClick={() => {
              if (item.href) setOpen(false);
              else if (hasChildren) setOpen((prev) => !prev);
            }}
            className={baseTriggerClass}
          >
            {triggerInner}
          </NavAnchor>
        </span>
      ) : (
        <NavAnchor
          item={item}
          onPrefetch={onPrefetch}
          onClick={() => {
            if (item.href) setOpen(false);
            else if (hasChildren) setOpen((prev) => !prev);
          }}
          className={baseTriggerClass}
        >
          {triggerInner}
        </NavAnchor>
      )}

      {hasChildren && open ? (
        <div
          className="absolute left-0 top-full z-50 min-w-[228px] pt-2"
          onMouseEnter={handleOpen}
          onMouseLeave={handleDelayedClose}
        >
          <ul className="rounded-2xl border border-border/60 bg-popover/95 p-1.5 shadow-sm backdrop-blur-md">
            {item.children!.map((child) => (
              <DesktopSubmenuItem
                key={child.id}
                item={child}
                depth={2}
                pathname={pathname}
                onPrefetch={onPrefetch}
                onCloseAll={() => setOpen(false)}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

export function DesktopNav({ items, pathname, onPrefetch }: NavRenderProps) {
  return (
    <nav className="hidden lg:flex items-center justify-start" aria-label="桌面主导航">
      <ul className="flex items-center justify-start lg:space-x-1 xl:space-x-2.5 text-left">
        {items.map((item) => (
          <DesktopTopItem
            key={item.id}
            item={item}
            pathname={pathname}
            onPrefetch={onPrefetch}
          />
        ))}
      </ul>
    </nav>
  );
}

export function TabletNav({ items, pathname, onPrefetch }: NavRenderProps) {
  const primaryItems = items.filter((item) => item.priority !== 'secondary');
  const secondaryItems = items.filter((item) => item.priority === 'secondary');
  const secondaryActive = secondaryItems.some((item) => isNavTreeActive(item, pathname));
  const [moreOpen, setMoreOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => () => clearCloseTimer(), []);

  return (
    <nav className="hidden md:flex lg:hidden items-center gap-1" aria-label="平板主导航">
      <ul className="flex items-center gap-1">
        {primaryItems.map((item) => (
          <DesktopTopItem
            key={item.id}
            item={item}
            pathname={pathname}
            onPrefetch={onPrefetch}
            compact
          />
        ))}

        {secondaryItems.length > 0 ? (
          <li
            className="relative"
            onMouseEnter={() => {
              clearCloseTimer();
              setMoreOpen(true);
            }}
            onMouseLeave={() => {
              clearCloseTimer();
              closeTimerRef.current = window.setTimeout(() => setMoreOpen(false), 140);
            }}
          >
            <button
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-sm font-semibold transition-colors',
                secondaryActive
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-foreground/80 hover:bg-primary/8 hover:text-primary',
              )}
            >
              更多
              <ChevronDown
                size={13}
                className={cn('transition-transform duration-150', moreOpen && 'rotate-180')}
                aria-hidden="true"
              />
            </button>

            {moreOpen ? (
              <div className="absolute left-0 top-full z-50 min-w-[220px] pt-2">
                <ul className="rounded-2xl border border-border/60 bg-popover/95 p-1.5 shadow-sm backdrop-blur-md">
                  {secondaryItems.map((item) => (
                    <DesktopSubmenuItem
                      key={item.id}
                      item={item}
                      depth={2}
                      pathname={pathname}
                      onPrefetch={onPrefetch}
                      onCloseAll={() => setMoreOpen(false)}
                    />
                  ))}
                </ul>
              </div>
            ) : null}
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

function MobileNavItem({
  item,
  depth,
  pathname,
  onPrefetch,
  onCloseDrawer,
}: {
  item: SiteNavItem;
  depth: number;
  pathname: string;
  onPrefetch: (href: string) => void;
  onCloseDrawer: () => void;
}) {
  const hasChildren = Array.isArray(item.children) && item.children.length > 0;
  const selfActive = isNavItemHrefActive(item.href, pathname);
  const treeActive = isNavTreeActive(item, pathname);
  const [expanded, setExpanded] = useState(treeActive);
  const isAntigravity = item.variant === 'antigravity';
  const isNewTab = Boolean(item.open_in_new_tab || isExternalNavHref(item.href));

  const rowClass = isAntigravity
    ? 'nav-antigravity-pill__inner justify-between px-3 py-2 text-sm font-semibold'
    : cn(
        'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors',
        selfActive
          ? 'bg-primary text-primary-foreground'
          : treeActive
            ? 'bg-primary/10 text-primary'
            : 'text-foreground/85 hover:bg-muted/60 hover:text-primary',
      );

  const content = (
    <span className="flex min-w-0 items-center gap-2">
      <SiteNavIcon name={item.icon} size={depth === 1 ? 17 : 15} className="shrink-0" />
      <span className="truncate">{item.label}</span>
      {isNewTab && !hasChildren ? (
        <ExternalLink size={12} className="shrink-0 opacity-60" aria-hidden="true" />
      ) : null}
    </span>
  );

  return (
    <li>
      <div className="flex items-center gap-1">
        {isAntigravity ? (
          <span
            className="nav-antigravity-pill w-full flex-1"
            data-active={treeActive ? 'true' : 'false'}
          >
            <NavAnchor
              item={item}
              onPrefetch={onPrefetch}
              onClick={() => {
                if (item.href) onCloseDrawer();
                else if (hasChildren) setExpanded((prev) => !prev);
              }}
              className={rowClass}
            >
              {content}
            </NavAnchor>
          </span>
        ) : (
          <NavAnchor
            item={item}
            onPrefetch={onPrefetch}
            onClick={() => {
              if (item.href) onCloseDrawer();
              else if (hasChildren) setExpanded((prev) => !prev);
            }}
            className={cn(rowClass, 'flex-1')}
          >
            {content}
            {!item.href && hasChildren ? (
              <ChevronDown
                size={15}
                className={cn('shrink-0 transition-transform duration-150', expanded && 'rotate-180')}
                aria-hidden="true"
              />
            ) : null}
          </NavAnchor>
        )}

        {item.href && hasChildren ? (
          <button
            type="button"
            aria-label={expanded ? `收起${item.label}子菜单` : `展开${item.label}子菜单`}
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            <ChevronDown
              size={16}
              className={cn('transition-transform duration-150', expanded && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>

      {hasChildren && expanded ? (
        <ul className="ml-3 mt-1 space-y-1 border-l border-border/60 pl-2.5">
          {item.children!.map((child) => (
            <MobileNavItem
              key={child.id}
              item={child}
              depth={depth + 1}
              pathname={pathname}
              onPrefetch={onPrefetch}
              onCloseDrawer={onCloseDrawer}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function MobileNavList({
  items,
  pathname,
  onPrefetch,
  onCloseDrawer,
}: NavRenderProps & { onCloseDrawer: () => void }) {
  return (
    <>
      {items.map((item) => (
        <MobileNavItem
          key={item.id}
          item={item}
          depth={1}
          pathname={pathname}
          onPrefetch={onPrefetch}
          onCloseDrawer={onCloseDrawer}
        />
      ))}
    </>
  );
}
