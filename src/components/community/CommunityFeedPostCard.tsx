'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  EyeOff,
  Heart,
  ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Share2,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/hooks/use-toast';
import { trackedApiFetch } from '@/lib/api';
import { isDecorativeCommunityImageUrl } from '@/lib/community-api';
import { getCommunityAuthorProfileHref } from '@/lib/community-profile';
import { getCommunityPostPreviewText } from '@/lib/community-post-preview';
import { formatRelativeActivityTime } from '@/lib/community-ranking';
import { cn } from '@/lib/utils';
import type { CommunityPost } from '@/types';

const BOOKMARK_STORAGE_KEY = 'community:bookmarked-posts:v1';
const DISLIKE_STORAGE_KEY = 'community:disliked-posts:v1';

interface CommunityFeedPostCardProps {
  post: CommunityPost;
  index?: number;
  canManage?: boolean;
  className?: string;
  density?: 'default' | 'compact';
  hideAuthor?: boolean;
  hideLinkShortcuts?: boolean;
  imageLayout?: 'cropped' | 'natural';
  moderationBusy?: boolean;
  onDelete?: (post: CommunityPost) => void;
  onHide?: (post: CommunityPost) => void;
  onOpenPost?: (postId: string) => void;
}

function readStoredIds(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.map((item) => String(item || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function writeStoredIds(key: string, ids: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {}
}

function formatCount(value?: number): string {
  const count = Math.max(0, Number(value || 0));
  if (count >= 10000) return `${(count / 10000).toFixed(count >= 100000 ? 0 : 1)}万`;
  if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  return String(count);
}

function extractPostLinks(post: CommunityPost) {
  const byUrl = new Map<string, NonNullable<CommunityPost['linkPreviews']>[number]>();
  (post.linkPreviews || []).forEach((preview) => {
    const url = String(preview.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return;
    byUrl.set(url, preview);
  });

  const source = String(post.content || '');
  const matches = source.match(/\bhttps?:\/\/[^\s<>"')\]]+/gi) || [];
  matches.forEach((raw) => {
    const url = raw.replace(/[.,;!?，。；！？]+$/g, '');
    if (byUrl.has(url)) return;
    let host = '';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {}
    byUrl.set(url, {
      url,
      title: host || url,
      description: url,
      site_name: host,
    });
  });

  return Array.from(byUrl.values()).slice(0, 3);
}

function getSingleImageContainerClass(ratio: 'wide' | 'landscape' | 'portrait') {
  if (ratio === 'wide') return 'aspect-[2/1] max-w-[560px]';
  if (ratio === 'portrait') return 'aspect-[4/5] max-w-[340px]';
  return 'aspect-[16/9] max-w-[560px]';
}

export default function CommunityFeedPostCard({
  post,
  index = 0,
  canManage = false,
  className,
  density = 'default',
  hideAuthor = false,
  hideLinkShortcuts = false,
  imageLayout: _imageLayout = 'cropped',
  moderationBusy = false,
  onDelete,
  onHide,
  onOpenPost,
}: CommunityFeedPostCardProps) {
  const router = useRouter();
  const { isAuthenticated, token } = useAuth();
  const { toast } = useToast();
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(Math.max(0, Number(post.likesCount || 0)));
  const [likePending, setLikePending] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [dislikeCount, setDislikeCount] = useState(Math.max(0, Number(post.dislikesCount || 0)));
  const [dislikePending, setDislikePending] = useState(false);
  const [bookmarked, setBookmarked] = useState(false);
  const [statusWatchReady, setStatusWatchReady] = useState(index < 4);
  const [previewState, setPreviewState] = useState<{ images: string[]; index: number } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, true>>({});
  const [failedAppIcon, setFailedAppIcon] = useState(false);
  const [singleRatio, setSingleRatio] = useState<'wide' | 'landscape' | 'portrait'>('landscape');
  const touchStartX = useRef<number | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const prefetchedPostRef = useRef(false);

  const postId = String(post.id || '').trim();

  useEffect(() => {
    setFailedImages({});
    setFailedAppIcon(false);
    setSingleRatio('landscape');
  }, [postId]);

  const postHref = postId ? `/community/post/${encodeURIComponent(postId)}` : '/community';

  const prefetchPost = () => {
    if (prefetchedPostRef.current || !postId) return;
    prefetchedPostRef.current = true;
    router.prefetch(postHref);
  };
  const authorHref = getCommunityAuthorProfileHref(post);
  const previewText = getCommunityPostPreviewText(post, density === 'compact' ? 110 : 210, '暂无内容');
  const images = useMemo(
    () =>
      Array.from(
        new Set(
          [...(post.previewImages || []), post.imageUrl]
            .map((url) => String(url || '').trim())
            .filter((url) => Boolean(url) && !isDecorativeCommunityImageUrl(url)),
        ),
      ).slice(0, 9),
    [post.imageUrl, post.previewImages],
  );
  const visibleImages = useMemo(
    () => images.filter((url) => !failedImages[url]),
    [failedImages, images],
  );
  const links = useMemo(() => extractPostLinks(post), [post]);
  const topicChips = useMemo(() => {
    const linkByName = new Map(
      (post.topicLinks || []).map((item) => [item.name.trim(), item]),
    );
    const names = Array.from(
      new Set(
        [...(post.topicNames || []), ...(post.tags || [])]
          .map((tag) => String(tag || '').trim())
          .filter(Boolean),
      ),
    ).slice(0, 4);
    return names.map((name) => {
      const matched = linkByName.get(name);
      const slugOrId = matched?.slug || matched?.id;
      return {
        name,
        href: slugOrId
          ? `/community/topic/${encodeURIComponent(slugOrId)}`
          : `/community?topicName=${encodeURIComponent(name)}`,
      };
    });
  }, [post.tags, post.topicLinks, post.topicNames]);

  const replyActivityText = useMemo(() => {
    if (!post.lastCommentedAt || Number(post.commentsCount || 0) <= 0) return '';
    return formatRelativeActivityTime(post.lastCommentedAt);
  }, [post.commentsCount, post.lastCommentedAt]);

  useEffect(() => {
    setLikeCount(Math.max(0, Number(post.likesCount || 0)));
    setDislikeCount(Math.max(0, Number(post.dislikesCount || 0)));
  }, [post.dislikesCount, post.id, post.likesCount]);

  useEffect(() => {
    if (!postId) return;
    setBookmarked(readStoredIds(BOOKMARK_STORAGE_KEY).includes(postId));
    setDisliked(readStoredIds(DISLIKE_STORAGE_KEY).includes(postId));
  }, [postId]);

  useEffect(() => {
    if (statusWatchReady || !isAuthenticated || !token) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setStatusWatchReady(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setStatusWatchReady(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isAuthenticated, statusWatchReady, token]);

  useEffect(() => {
    let cancelled = false;
    if (!postId || !isAuthenticated || !token) {
      setLiked(false);
      return () => {
        cancelled = true;
      };
    }
    if (!statusWatchReady) return undefined;

    void trackedApiFetch(`/content/${encodeURIComponent(postId)}/like-status`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then((res) => res.json().catch(() => null).then((json) => ({ res, json })))
      .then(({ res, json }) => {
        if (cancelled || !res.ok || json?.code !== 0) return;
        setLiked(Boolean(json?.data?.liked));
      })
      .catch(() => {});

    void trackedApiFetch(`/content/${encodeURIComponent(postId)}/dislike-status`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then((res) => res.json().catch(() => null).then((json) => ({ res, json })))
      .then(({ res, json }) => {
        if (cancelled || !res.ok || json?.code !== 0) return;
        setDisliked(Boolean(json?.data?.disliked));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, postId, statusWatchReady, token]);

  useEffect(() => {
    if (!previewState) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewState(null);
      if (event.key === 'ArrowLeft') {
        setPreviewState((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length } : null,
        );
      }
      if (event.key === 'ArrowRight') {
        setPreviewState((prev) => (prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewState]);

  const persistReturnAndOpen = () => {
    if (!postId) return;
    onOpenPost?.(postId);
  };

  const handleToggleBookmark = () => {
    if (!postId) return;
    const ids = new Set(readStoredIds(BOOKMARK_STORAGE_KEY));
    const next = !ids.has(postId);
    if (next) ids.add(postId);
    else ids.delete(postId);
    writeStoredIds(BOOKMARK_STORAGE_KEY, Array.from(ids));
    setBookmarked(next);
    toast({ title: next ? '收藏成功' : '已取消收藏' });
  };

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}${postHref}` : postHref;
    try {
      await navigator.clipboard?.writeText(url);
      toast({ title: '复制链接成功' });
    } catch {
      toast({ title: '复制失败', variant: 'destructive' });
    }
  };

  const handleLike = async () => {
    if (!postId || likePending) return;
    if (!isAuthenticated || !token) {
      toast({ title: '需要登录', description: '请先登录后再点赞。', variant: 'destructive' });
      return;
    }
    const prevLiked = liked;
    const prevDisliked = disliked;
    const prevLikeCount = likeCount;
    const prevDislikeCount = dislikeCount;
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikeCount((count) => (nextLiked ? count + 1 : Math.max(0, count - 1)));
    if (nextLiked && disliked) {
      setDisliked(false);
      setDislikeCount((count) => Math.max(0, count - 1));
    }
    setLikePending(true);
    try {
      const res = await trackedApiFetch(`/content/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'toggle' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.code !== 0) throw new Error(json?.message || 'like failed');
      setLiked(Boolean(json?.data?.liked));
      setLikeCount(Math.max(0, Number(json?.data?.like_count ?? prevLikeCount)));
      if (json?.data?.disliked !== undefined) setDisliked(Boolean(json.data.disliked));
      if (json?.data?.dislike_count !== undefined) setDislikeCount(Math.max(0, Number(json.data.dislike_count)));
    } catch {
      setLiked(prevLiked);
      setDisliked(prevDisliked);
      setLikeCount(prevLikeCount);
      setDislikeCount(prevDislikeCount);
      toast({ title: '点赞失败', description: '请稍后重试。', variant: 'destructive' });
    } finally {
      setLikePending(false);
    }
  };

  const handleDislike = async () => {
    if (!postId || dislikePending) return;
    if (!isAuthenticated || !token) {
      toast({ title: '需要登录', description: '请先登录后再操作。', variant: 'destructive' });
      return;
    }
    const prevLiked = liked;
    const prevDisliked = disliked;
    const prevLikeCount = likeCount;
    const prevDislikeCount = dislikeCount;
    const nextDisliked = !disliked;
    setDisliked(nextDisliked);
    setDislikeCount((count) => (nextDisliked ? count + 1 : Math.max(0, count - 1)));
    if (nextDisliked && liked) {
      setLiked(false);
      setLikeCount((count) => Math.max(0, count - 1));
    }
    const ids = new Set(readStoredIds(DISLIKE_STORAGE_KEY));
    if (nextDisliked) ids.add(postId);
    else ids.delete(postId);
    writeStoredIds(DISLIKE_STORAGE_KEY, Array.from(ids));
    setDislikePending(true);
    try {
      const res = await trackedApiFetch(`/content/${encodeURIComponent(postId)}/dislike`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'toggle' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.code !== 0) return;
      setDisliked(Boolean(json?.data?.disliked));
      setDislikeCount(Math.max(0, Number(json?.data?.dislike_count ?? dislikeCount)));
      if (json?.data?.liked !== undefined) setLiked(Boolean(json.data.liked));
      if (json?.data?.like_count !== undefined) setLikeCount(Math.max(0, Number(json.data.like_count)));
    } catch {
      setDisliked(prevDisliked);
      setLiked(prevLiked);
      setDislikeCount(prevDislikeCount);
      setLikeCount(prevLikeCount);
      const rollbackIds = new Set(readStoredIds(DISLIKE_STORAGE_KEY));
      if (prevDisliked) rollbackIds.add(postId);
      else rollbackIds.delete(postId);
      writeStoredIds(DISLIKE_STORAGE_KEY, Array.from(rollbackIds));
      toast({ title: '操作失败', description: '请稍后重试。', variant: 'destructive' });
    } finally {
      setDislikePending(false);
    }
  };

  return (
    <article
      ref={cardRef}
      className={cn(
        'group relative rounded-2xl border border-border/60 bg-card px-4 py-4 shadow-sm transition-colors hover:border-border sm:px-5',
        index > 2 && '[contain-intrinsic-size:auto_260px] [content-visibility:auto]',
        density === 'compact' && 'px-3.5 py-3 sm:px-4',
        className,
      )}
    >
      <div className="flex gap-3">
        {!hideAuthor ? (
          <Link
            href={authorHref || postHref}
            prefetch={false}
            onClick={(event) => {
              if (!authorHref) event.preventDefault();
            }}
            className="mt-0.5 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Avatar className="h-9 w-9 border border-border/50">
              <AvatarImage src={post.user.avatarUrl} alt={post.user.name} />
              <AvatarFallback>{post.user.name.slice(0, 1)}</AvatarFallback>
            </Avatar>
          </Link>
        ) : null}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {!hideAuthor ? (
                <div className="flex flex-wrap items-center gap-1.5 text-sm leading-5">
                  <Link
                    href={authorHref || postHref}
                    prefetch={false}
                    className="font-semibold text-foreground hover:text-primary"
                  >
                    {post.user.name}
                  </Link>
                  {post.authorUsername ? (
                    <span className="text-xs text-muted-foreground">@{post.authorUsername}</span>
                  ) : null}
                  {post.isTop ? (
                    <Badge className="h-5 rounded-md bg-[hsl(var(--tone-amber)/0.14)] px-1.5 text-[10px] font-medium text-[hsl(var(--tone-amber))] hover:bg-[hsl(var(--tone-amber)/0.18)]">
                      置顶
                    </Badge>
                  ) : null}
                  {post.isRecommended ? (
                    <Badge
                      variant="secondary"
                      className="h-5 rounded-md bg-[hsl(var(--tone-blue)/0.1)] px-1.5 text-[10px] font-medium text-[hsl(var(--tone-blue))]"
                    >
                      精华
                    </Badge>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span>
                  {post.source ? `${post.source} · ` : ''}
                  {post.timestamp}
                </span>
                {replyActivityText ? (
                  <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground/75">
                    最新回复 {replyActivityText}
                  </span>
                ) : null}
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="更多操作"
                  className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground lg:h-8 lg:w-8"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="rounded-xl">
                <DropdownMenuLabel>帖子操作</DropdownMenuLabel>
                <DropdownMenuItem asChild>
                  <Link href={postHref} prefetch={false} onClick={persistReturnAndOpen}>
                    查看详情
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void handleShare()}>复制链接</DropdownMenuItem>
                {canManage ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={moderationBusy} onClick={() => onHide?.(post)}>
                      <EyeOff className="mr-2 h-4 w-4" />
                      隐藏
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={moderationBusy}
                      className="text-red-600 focus:text-red-600"
                      onClick={() => onDelete?.(post)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      删除
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <Link
            href={postHref}
            prefetch={false}
            onClick={persistReturnAndOpen}
            onMouseEnter={prefetchPost}
            onFocus={prefetchPost}
            className="mt-2 block min-w-0"
          >
            {post.title ? (
              <h3 className="mb-1 line-clamp-2 text-[15px] font-semibold leading-6 text-foreground group-hover:text-primary sm:text-base">
                {post.title}
              </h3>
            ) : null}
            <p
              className={cn(
                'whitespace-pre-line break-words text-[14px] leading-6 text-foreground/85 sm:text-[15px] sm:leading-7',
                density === 'compact' ? 'line-clamp-3' : 'line-clamp-5',
              )}
            >
              {previewText}
            </p>
          </Link>

          {topicChips.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {topicChips.map((chip) => (
                <Link
                  key={`${postId}-topic-${chip.name}`}
                  href={chip.href}
                  prefetch={false}
                  className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                >
                  #{chip.name}
                </Link>
              ))}
            </div>
          ) : null}

          {visibleImages.length > 0 ? (
            visibleImages.length === 1 ? (
              <div className="mt-3">
                <button
                  type="button"
                  className={cn(
                    'relative block w-full overflow-hidden rounded-xl border border-border/60 bg-muted/60 text-muted-foreground shadow-sm transition-[filter] hover:brightness-[0.98]',
                    getSingleImageContainerClass(singleRatio),
                  )}
                  onClick={() => setPreviewState({ images: visibleImages, index: 0 })}
                >
                  <img
                    src={visibleImages[0]}
                    alt={post.title ? `${post.title} 配图` : '帖子配图'}
                    loading={index === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={index === 0 ? 'high' : 'auto'}
                    referrerPolicy="no-referrer"
                    onLoad={(event) => {
                      const img = event.currentTarget;
                      if (!img.naturalWidth || !img.naturalHeight) return;
                      const ratio = img.naturalWidth / img.naturalHeight;
                      if (ratio >= 1.85) {
                        setSingleRatio('wide');
                      } else if (ratio <= 0.9) {
                        setSingleRatio('portrait');
                      } else {
                        setSingleRatio('landscape');
                      }
                    }}
                    onError={() => {
                      const failedUrl = visibleImages[0];
                      setFailedImages((prev) => ({ ...prev, [failedUrl]: true }));
                    }}
                    className={cn(
                      'h-full w-full object-cover',
                      singleRatio === 'portrait' && 'object-top',
                    )}
                  />
                </button>
              </div>
            ) : (
              <div
                className={cn(
                  'mt-3 grid max-w-[560px] gap-1.5 overflow-hidden',
                  visibleImages.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
                )}
              >
                {visibleImages.slice(0, 3).map((image, imageIndex) => {
                  const overflow = visibleImages.length > 3 && imageIndex === 2 ? visibleImages.length - 3 : 0;
                  return (
                    <button
                      key={`${postId}-image-${imageIndex}-${image}`}
                      type="button"
                      className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border/60 bg-muted/60 text-muted-foreground shadow-sm transition-[filter] hover:brightness-[0.98]"
                      onClick={() => setPreviewState({ images: visibleImages, index: imageIndex })}
                    >
                      <img
                        src={image}
                        alt={post.title ? `${post.title} 配图 ${imageIndex + 1}` : `帖子图片 ${imageIndex + 1}`}
                        loading={index === 0 && imageIndex === 0 ? 'eager' : 'lazy'}
                        decoding="async"
                        fetchPriority={index === 0 && imageIndex === 0 ? 'high' : 'auto'}
                        referrerPolicy="no-referrer"
                        onError={() => {
                          setFailedImages((prev) => ({ ...prev, [image]: true }));
                        }}
                        className="h-full w-full object-cover"
                      />
                      {overflow > 0 ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-semibold text-white">
                          +{overflow}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )
          ) : null}

          {!hideLinkShortcuts && links.length > 0 ? (
            <div className="mt-3 space-y-1.5">
              {links.map((link) => (
                <a
                  key={`${postId}-link-${link.url}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className="flex min-w-0 items-center gap-2 rounded-xl border border-border/50 bg-muted/45 px-2.5 py-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={(event) => event.stopPropagation()}
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{link.title || link.site_name || link.url}</span>
                </a>
              ))}
            </div>
          ) : null}

          {post.relatedApp ? (
            <Link
              href={post.relatedApp.pkg ? `/app/${encodeURIComponent(post.relatedApp.pkg)}` : postHref}
              prefetch={false}
              className="mt-3 flex items-center gap-2.5 rounded-xl border border-primary/15 bg-primary/5 px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-primary/10"
            >
              {post.relatedApp.icon && !failedAppIcon ? (
                <Image
                  src={post.relatedApp.icon}
                  alt={post.relatedApp.name}
                  width={24}
                  height={24}
                  referrerPolicy="no-referrer"
                  onError={() => setFailedAppIcon(true)}
                  className="rounded-lg object-cover"
                />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium text-foreground/85">
                {post.relatedApp.name}
              </span>
              <span className="shrink-0 font-medium text-primary">查看游戏</span>
            </Link>
          ) : null}

          <div className="mt-3 flex items-center justify-between gap-1 border-t border-border/50 pt-2 text-muted-foreground">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn('h-9 rounded-xl px-2 text-xs sm:h-8', liked && 'text-primary')}
              onClick={() => void handleLike()}
              disabled={likePending}
            >
              <Heart className={cn('mr-1 h-4 w-4', liked && 'fill-current')} />
              {formatCount(likeCount)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn('h-9 rounded-xl px-2 text-xs sm:h-8', disliked && 'text-primary')}
              onClick={() => void handleDislike()}
              disabled={dislikePending}
            >
              <ThumbsDown className={cn('mr-1 h-4 w-4', disliked && 'fill-current')} />
              {formatCount(dislikeCount)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-xl px-2 text-xs sm:h-8"
              onClick={() => {
                persistReturnAndOpen();
                router.push(`${postHref}#comments`);
              }}
            >
              <MessageCircle className="mr-1 h-4 w-4" />
              {formatCount(post.commentsCount)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={bookmarked ? '取消收藏' : '收藏'}
              className={cn('h-9 rounded-xl px-2 text-xs sm:h-8', bookmarked && 'text-primary')}
              onClick={handleToggleBookmark}
            >
              <Bookmark className={cn('h-4 w-4 sm:mr-1', bookmarked && 'fill-current')} />
              <span className="hidden sm:inline">{bookmarked ? '已收藏' : '收藏'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="分享帖子"
              className="h-9 rounded-xl px-2 text-xs sm:h-8"
              onClick={() => void handleShare()}
            >
              <Share2 className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">分享</span>
            </Button>
          </div>
        </div>
      </div>

      {previewState && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 px-3"
              role="dialog"
              aria-modal="true"
              onClick={() => setPreviewState(null)}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-4 top-4 z-10 rounded-full bg-white/15 text-white hover:bg-white/25"
                onClick={() => setPreviewState(null)}
              >
                <X className="h-4 w-4" />
              </Button>
              {previewState.images.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute left-4 z-10 rounded-full bg-white/15 text-white hover:bg-white/25"
                  onClick={(event) => {
                    event.stopPropagation();
                    setPreviewState((prev) =>
                      prev ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length } : null,
                    );
                  }}
                >
                  <ChevronLeft className="h-5 w-5" />
                </Button>
              ) : null}
              <div
                className="relative h-[78vh] w-full max-w-5xl"
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => {
                  touchStartX.current = event.clientX;
                }}
                onPointerUp={(event) => {
                  if (touchStartX.current === null || previewState.images.length <= 1) return;
                  const delta = event.clientX - touchStartX.current;
                  if (delta > 40) {
                    setPreviewState((prev) =>
                      prev ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length } : null,
                    );
                  }
                  if (delta < -40) {
                    setPreviewState((prev) => (prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null));
                  }
                  touchStartX.current = null;
                }}
              >
                <img
                  src={previewState.images[previewState.index]}
                  alt="预览图片"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
              {previewState.images.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-4 z-10 rounded-full bg-white/15 text-white hover:bg-white/25"
                  onClick={(event) => {
                    event.stopPropagation();
                    setPreviewState((prev) => (prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null));
                  }}
                >
                  <ChevronRight className="h-5 w-5" />
                </Button>
              ) : null}
              <div className="absolute bottom-4 rounded-full bg-black/45 px-3 py-1 text-xs text-white">
                {previewState.index + 1} / {previewState.images.length}
              </div>
            </div>,
            document.body,
          )
        : null}
    </article>
  );
}
