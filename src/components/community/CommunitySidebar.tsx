'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { CommunityTopicItem } from '@/lib/community-api';
import { formatRelativeActivityTime } from '@/lib/community-ranking';
import { cn } from '@/lib/utils';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Flame,
  Hash,
  Heart,
  Layers,
  ShieldCheck,
} from 'lucide-react';

interface CommunitySidebarProps {
  hotTopics: CommunityTopicItem[];
  officialTopics: CommunityTopicItem[];
  followedTopics?: CommunityTopicItem[];
  selectedTopicId?: string;
  onSelectTopic: (topic: CommunityTopicItem | null) => void;
  followedTopicIds?: string[];
  onToggleFollow?: (topic: CommunityTopicItem) => void;
  followLoadingTopicId?: string;
  loading?: boolean;
  followedCollapsedCount?: number;
  showAllFollowed?: boolean;
  onToggleFollowedExpand?: () => void;
}

export default function CommunitySidebar({
  hotTopics,
  officialTopics,
  followedTopics = [],
  selectedTopicId,
  onSelectTopic,
  followedTopicIds = [],
  onToggleFollow,
  followLoadingTopicId = '',
  loading = false,
  followedCollapsedCount = 6,
  showAllFollowed = false,
  onToggleFollowedExpand,
}: CommunitySidebarProps) {
  const followedSet = new Set((followedTopicIds || []).map((id) => String(id || '').trim()));
  const visibleFollowedTopics = showAllFollowed
    ? followedTopics
    : followedTopics.slice(0, Math.max(1, followedCollapsedCount));
  const hasFollowedOverflow = followedTopics.length > Math.max(1, followedCollapsedCount);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFailedIcons({});
  }, [hotTopics, officialTopics, followedTopics]);

  const renderTopicRow = (topic: CommunityTopicItem, sectionPrefix: string) => {
    const topicId = String(topic._id || '').trim();
    const topicKey = `${sectionPrefix}-${topicId || String(topic.slug || topic.name || '').trim()}`;
    const iconKey = topicId || String(topic.slug || topic.name || '').trim();
    const isActive = Boolean(topicId) && topicId === selectedTopicId;
    const isFollowed = Boolean(topicId) && followedSet.has(topicId);
    const followBusy = topicId === followLoadingTopicId;
    const icon = topic.icon || topic.app_info?.icon || '';
    const showIcon = Boolean(icon) && !failedIcons[iconKey];
    const targetSegment = String(topic.slug || topic._id || '').trim();
    const topicHref = targetSegment
      ? `/community/topic/${encodeURIComponent(targetSegment)}`
      : `/community?topicName=${encodeURIComponent(topic.name)}`;
    const recentLabel = formatRelativeActivityTime(
      topic.last_activity_at || topic.last_post_at,
    );
    const postCount = Math.max(0, Number(topic.post_count || 0));

    return (
      <div
        key={topicKey}
        className={cn(
          'group flex items-center gap-2 rounded-xl border px-2 py-2 transition-colors',
          isActive
            ? 'border-primary/35 bg-primary/10 text-primary'
            : 'border-transparent text-foreground/85 hover:border-border/60 hover:bg-muted/50',
        )}
      >
        <Link
          href={topicHref}
          prefetch={false}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onSelectTopic(topic);
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          {showIcon ? (
            <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-border/50 bg-muted/60">
              <Image
                src={icon}
                alt={topic.name}
                width={36}
                height={36}
                className="h-full w-full object-cover"
                onError={() => {
                  setFailedIcons((prev) => ({ ...prev, [iconKey]: true }));
                }}
              />
            </span>
          ) : (
            <span
              className={cn(
                'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                topic.is_official
                  ? 'border-[hsl(var(--tone-blue)/0.25)] bg-[hsl(var(--tone-blue)/0.1)] text-[hsl(var(--tone-blue))]'
                  : 'border-border/50 bg-muted/70 text-muted-foreground',
              )}
            >
              {topic.is_official ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <Hash className="h-4 w-4" />
              )}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="line-clamp-1 text-xs font-medium text-foreground group-hover:text-primary sm:text-[13px]">
                {topic.name}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {topic.is_official ? (
                <span className="rounded bg-[hsl(var(--tone-blue)/0.12)] px-1 py-0.5 text-[10px] font-medium leading-none text-[hsl(var(--tone-blue))]">
                  官方
                </span>
              ) : null}
              <span className="truncate">
                {postCount} 帖{recentLabel ? ` · ${recentLabel}` : ''}
              </span>
            </div>
          </div>
        </Link>

        {onToggleFollow ? (
          <button
            type="button"
            disabled={followBusy}
            onClick={() => onToggleFollow(topic)}
            className={cn(
              'shrink-0 rounded-lg border px-2 py-1 text-[11px] font-medium leading-none transition-colors',
              isFollowed
                ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                : 'border-border/70 bg-background text-muted-foreground hover:border-primary/40 hover:text-primary',
              followBusy && 'cursor-not-allowed opacity-60',
            )}
          >
            {followBusy ? '...' : isFollowed ? '已关注' : '关注'}
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <Card className="overflow-hidden rounded-2xl border-border/60 shadow-sm">
      <CardHeader className="border-b border-border/60 bg-muted/25 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-sm font-semibold">
            <Layers className="h-4 w-4 text-primary" />
            社区话题
          </CardTitle>
          <Link
            href="/community/topics"
            prefetch={false}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
          >
            全部
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-3">
        <section className="space-y-1.5" aria-label="官方话题">
          <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 text-foreground/85">
              <ShieldCheck className="h-3.5 w-3.5 text-[hsl(var(--tone-blue))]" />
              官方频道
            </span>
            {officialTopics.length > 0 ? (
              <span className="rounded-full bg-[hsl(var(--tone-blue)/0.1)] px-1.5 py-0.5 text-[10px] font-medium text-[hsl(var(--tone-blue))]">
                {officialTopics.length}
              </span>
            ) : null}
          </div>
          {officialTopics.length > 0 ? (
            <div className="space-y-1">
              {officialTopics.map((topic) => renderTopicRow(topic, 'official'))}
            </div>
          ) : !loading ? (
            <div className="rounded-xl border border-dashed border-border/60 px-3 py-2.5 text-xs text-muted-foreground">
              暂无官方频道
            </div>
          ) : null}
        </section>

        <div className="border-t border-border/50 pt-3">
          <section className="space-y-1.5" aria-label="热门话题">
            <div className="flex items-center justify-between gap-2 px-1 text-xs font-semibold text-muted-foreground">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground/85">
                <Flame className="h-3.5 w-3.5 text-[hsl(var(--tone-amber))]" />
                热门话题
              </span>
              <Link
                href="/community/topics"
                prefetch={false}
                className="inline-flex items-center gap-0.5 text-[11px] font-normal text-muted-foreground hover:text-primary"
              >
                更多
                <ChevronRight className="h-3 w-3" />
              </Link>
            </div>
            {hotTopics.length > 0 ? (
              <div className="space-y-1">
                {hotTopics.map((topic) => renderTopicRow(topic, 'hot'))}
              </div>
            ) : !loading ? (
              <div className="rounded-xl border border-dashed border-border/60 px-3 py-2.5 text-xs text-muted-foreground">
                暂无热门话题
              </div>
            ) : null}
          </section>
        </div>

        {followedTopics.length > 0 ? (
          <div className="border-t border-border/50 pt-3">
            <section className="space-y-1.5" aria-label="我关注的话题">
              <div className="flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 text-foreground/85">
                  <Heart className="h-3.5 w-3.5 text-[hsl(var(--tone-red))]" />
                  我的关注
                </span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  {followedTopics.length}
                </span>
              </div>
              <div className="space-y-1">
                {visibleFollowedTopics.map((topic) => renderTopicRow(topic, 'followed'))}
              </div>
              {hasFollowedOverflow ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 w-full justify-center rounded-xl text-xs text-muted-foreground hover:text-foreground"
                  onClick={onToggleFollowedExpand}
                >
                  {showAllFollowed ? (
                    <>
                      <ChevronUp className="mr-1 h-3.5 w-3.5" />
                      收起
                    </>
                  ) : (
                    <>
                      <ChevronDown className="mr-1 h-3.5 w-3.5" />
                      展开更多
                    </>
                  )}
                </Button>
              ) : null}
            </section>
          </div>
        ) : null}

        {loading && (
          <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-4 text-center text-xs text-muted-foreground">
            正在同步话题...
          </div>
        )}
      </CardContent>
    </Card>
  );
}
