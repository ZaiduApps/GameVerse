'use client';

import * as React from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type AppModalSize = 'sm' | 'md' | 'lg' | 'xl';
export type AppModalIconTone = 'primary' | 'blue' | 'green' | 'amber' | 'red' | 'neutral';

export interface AppModalProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  size?: AppModalSize;
  icon?: React.ReactNode;
  iconTone?: AppModalIconTone;
  badge?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  headerExtra?: React.ReactNode;
  headerAlign?: 'left' | 'center';
  footer?: React.ReactNode;
  closeable?: boolean;
  contentClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

const SIZE_CLASS_MAP: Record<AppModalSize, string> = {
  sm: 'sm:max-w-[420px]',
  md: 'sm:max-w-[460px]',
  lg: 'sm:max-w-[520px]',
  xl: 'sm:max-w-[680px]',
};

const ICON_TONE_CLASS_MAP: Record<AppModalIconTone, string> = {
  primary: 'border-primary/20 bg-primary/10 text-primary',
  blue: 'border-tone-blue/20 bg-tone-blue/10 text-tone-blue',
  green: 'border-tone-green/20 bg-tone-green/10 text-tone-green',
  amber: 'border-tone-amber/20 bg-tone-amber/10 text-tone-amber',
  red: 'border-tone-red/20 bg-tone-red/10 text-tone-red',
  neutral: 'border-border/60 bg-muted text-foreground',
};

const NOTICE_TONE_MAP: Record<
  'amber' | 'blue' | 'red' | 'green' | 'neutral',
  { container: string; icon: string }
> = {
  amber: {
    container: 'border-tone-amber/25 bg-tone-amber/10 text-foreground',
    icon: 'text-tone-amber',
  },
  blue: {
    container: 'border-tone-blue/25 bg-tone-blue/10 text-foreground',
    icon: 'text-tone-blue',
  },
  red: {
    container: 'border-tone-red/25 bg-tone-red/10 text-foreground',
    icon: 'text-tone-red',
  },
  green: {
    container: 'border-tone-green/25 bg-tone-green/10 text-foreground',
    icon: 'text-tone-green',
  },
  neutral: {
    container: 'border-border/60 bg-muted/40 text-foreground',
    icon: 'text-muted-foreground',
  },
};

/**
 * 通用结构化弹窗容器（Header / 可滚动 Body / 可选 Footer）。
 */
export function AppModal({
  open,
  onOpenChange,
  trigger,
  size = 'md',
  icon,
  iconTone = 'neutral',
  badge,
  title,
  description,
  headerExtra,
  headerAlign = 'left',
  footer,
  closeable = true,
  contentClassName,
  bodyClassName,
  children,
}: AppModalProps) {
  const isCentered = headerAlign === 'center';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        hideCloseButton={!closeable}
        onEscapeKeyDown={closeable ? undefined : (e) => e.preventDefault()}
        onInteractOutside={closeable ? undefined : (e) => e.preventDefault()}
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0',
          SIZE_CLASS_MAP[size],
          contentClassName,
        )}
      >
        <div
          className={cn(
            'shrink-0 border-b border-border/50 px-5 pb-4 pt-5 sm:px-6 sm:pt-6',
            !isCentered && 'pr-9',
          )}
        >
          <div
            className={cn(
              isCentered
                ? 'flex flex-col items-center gap-3 text-center'
                : 'flex items-start gap-3.5 text-left',
            )}
          >
            {icon ? (
              <div
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                  ICON_TONE_CLASS_MAP[iconTone],
                )}
              >
                {icon}
              </div>
            ) : null}

            <div className={cn('min-w-0 flex-1', isCentered && 'flex flex-col items-center')}>
              {badge ? <div className="mb-1.5">{badge}</div> : null}
              <DialogTitle className="text-lg font-bold leading-snug tracking-tight text-foreground">
                {title}
              </DialogTitle>
              {description ? (
                <DialogDescription className="mt-1 text-[13.5px] leading-5 text-muted-foreground">
                  {description}
                </DialogDescription>
              ) : null}
            </div>
          </div>

          {headerExtra ? <div className="mt-3">{headerExtra}</div> : null}
        </div>

        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5', bodyClassName)}>
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border/50 bg-muted/25 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export interface AppModalNoticeProps {
  tone?: 'amber' | 'blue' | 'red' | 'green' | 'neutral';
  icon?: React.ReactNode;
  title?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * 弹窗内轻量提示条，统一使用语义色板与圆角边框。
 */
export function AppModalNotice({
  tone = 'neutral',
  icon,
  title,
  children,
  className,
}: AppModalNoticeProps) {
  const palette = NOTICE_TONE_MAP[tone];

  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-5',
        palette.container,
        className,
      )}
    >
      {icon ? <span className={cn('mt-0.5 shrink-0', palette.icon)}>{icon}</span> : null}
      <div className="min-w-0 flex-1">
        {title ? <div className="mb-0.5 font-semibold text-foreground">{title}</div> : null}
        <div className="text-foreground/85">{children}</div>
      </div>
    </div>
  );
}
