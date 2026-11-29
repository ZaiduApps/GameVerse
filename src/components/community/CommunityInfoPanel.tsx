'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Flame, Hash, ScrollText, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { CommunityTopicItem } from '@/lib/community-api';
import { resolveCommunityRulesMarkdown } from '@/lib/community-page';
import { formatRelativeActivityTime, rankHotPosts } from '@/lib/community-ranking';
import { renderMarkdown } from '@/lib/utils';
import type { CommunityPost } from '@/types';

interface CommunityInfoPanelProps {
  posts?: CommunityPost[];
  latestReplyPosts?: CommunityPost[];
  rules?: string[];
  rulesMarkdown?: string;
  searchValue?: string;
  topics?: CommunityTopicItem[];
}

export default function CommunityInfoPanel({
  posts,
  latestReplyPosts,
  rules,
  rulesMarkdown,
  searchValue = '',
  topics = [],
}: CommunityInfoPanelProps) {
  const router = useRouter();
  const [keyword, setKeyword] = useState(searchValue);
  const prefetchedHrefsRef = useRef(new Set<string>());

  const prefetchOnce = useCallback(
    (href: string) => {
      if (!href || prefetchedHrefsRef.current.has(href)) return;
      prefetchedHrefsRef.current.add(href);
      router.prefetch(href);
    },
    [router],
  );

  const hotPosts = useMemo(
    () =>
      rankHotPosts([...(posts || []), ...(latestReplyPosts || [])], {
        limit: 5,
      }),
    [latestReplyPosts, posts],
  );

  const renderedRules = useMemo(() => {
    const markdown = resolveCommunityRulesMarkdown(rulesMarkdown, rules);
    return renderMarkdown(markdown, {
      preset: 'compact',
      demoteLevelOneHeadings: true,
    });
  }, [rules, rulesMarkdown]);

  return (
    <Card className="rounded-2xl border-border/60 shadow-sm">
      <CardHeader className="px-3.5 pb-1.5 pt-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Search className="h-4 w-4 text-primary" />
          社区搜索
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3.5 pb-3">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const q = keyword.trim();
            window.location.href = q ? `/community?q=${encodeURIComponent(q)}` : '/community';
          }}
        >
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜帖子、攻略、游戏或话题"
            className="h-9 rounded-xl border-border/60"
          />
          <Button
            type="submit"
            size="sm"
            className="h-9 rounded-xl px-3"
            aria-label="搜索社区"
          >
            <Search className="h-4 w-4" />
          </Button>
        </form>
      </CardContent>

      {topics.length > 0 ? (
        <>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-t border-border/60 px-3.5 pb-1.5 pt-2.5">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Hash className="h-4 w-4 text-primary" />
              活跃话题
            </CardTitle>
            <Link
              href="/community/topics"
              prefetch={false}
              className="text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              全部
            </Link>
          </CardHeader>
          <CardContent className="space-y-0.5 px-3 pb-3">
            {topics.slice(0, 6).map((topic) => {
              const target = String(topic.slug || topic._id || '').trim();
              const href = target
                ? `/community/topic/${encodeURIComponent(target)}`
                : `/community?topicName=${encodeURIComponent(topic.name)}`;
              const recent = formatRelativeActivityTime(
                topic.last_activity_at || topic.last_post_at,
              );
              return (
                <Link
                  key={topic._id || topic.name}
                  href={href}
                  prefetch={false}
                  className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-xs transition-colors hover:bg-muted/60"
                >
                  <span className="min-w-0 truncate font-medium text-primary">
                    #{topic.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {Number(topic.post_count || 0)} 帖{recent ? ` · ${recent}` : ''}
                  </span>
                </Link>
              );
            })}
          </CardContent>
        </>
      ) : null}

      <CardHeader className="border-t border-border/60 px-3.5 pb-1.5 pt-2.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Flame className="h-4 w-4 text-[hsl(var(--tone-red))]" />
          近期热帖 &amp; 新回复
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3 pb-3 text-xs">
        {hotPosts.length > 0 ? (
          <ul className="space-y-0.5">
            {hotPosts.map((post, index) => {
              const postHref = `/community/post/${post.id}`;
              const replyTime = formatRelativeActivityTime(
                post.lastCommentedAt || post.rawTimestamp,
              );
              return (
                <li key={post.id}>
                  <Link
                    href={postHref}
                    prefetch={false}
                    onMouseEnter={() => prefetchOnce(postHref)}
                    onFocus={() => prefetchOnce(postHref)}
                    className="flex items-start gap-2 rounded-xl px-2 py-1.5 text-foreground transition-colors hover:bg-muted/60 hover:text-primary"
                    title={post.title || post.content.substring(0, 50)}
                  >
                    <span
                      className={
                        index === 0
                          ? 'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[hsl(var(--tone-red)/0.14)] text-[10px] font-bold text-[hsl(var(--tone-red))]'
                          : index === 1
                            ? 'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[hsl(var(--tone-amber)/0.14)] text-[10px] font-bold text-[hsl(var(--tone-amber))]'
                            : index === 2
                              ? 'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-primary/15 text-[10px] font-bold text-primary'
                              : 'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold text-muted-foreground'
                      }
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium leading-5">
                        {post.title ||
                          post.content.substring(0, 44) +
                            (post.content.length > 44 ? '...' : '')}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {Number(post.commentsCount || 0)} 回复 · {Number(post.likesCount || 0)} 赞
                        {replyTime ? ` · ${replyTime}` : ''}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2 text-muted-foreground">暂无社区内容</p>
        )}
      </CardContent>

      <CardHeader className="border-t border-border/60 px-3.5 pb-1.5 pt-2.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <ScrollText className="h-4 w-4 text-primary" />
          社区发布规范
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3.5 pb-3">
        <div
          className="community-rules-markdown break-words"
          dangerouslySetInnerHTML={renderedRules}
        />
      </CardContent>
    </Card>
  );
}
