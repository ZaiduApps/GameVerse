import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import type { CommunityPost } from '@/types';
import CommunityPostDetailView from './CommunityPostDetailView';
import {
  getCommunityCommentThreads,
  getCommunityFeed,
  getCommunityPostById,
  type CommunityCommentThread,
} from '@/lib/community-api';
import { COMMUNITY_DETAIL_BLOCKED_LINK_HOSTS } from '@/lib/community-link-policy';
import { getPostMentionedGames } from '@/lib/community-post-games-server';
import {
  buildCommunityPostDiscussionJsonLd,
  buildCommunityPostSeoDescription,
  buildCommunityPostSeoKeywords,
  buildCommunityPostSeoTitle,
  getCommunityAuthorProfileUrl,
  getCommunityPostPublishedTimes,
  getCommunityPostShareImage,
  serializeCommunityPostJsonLd,
} from '@/lib/community-seo';
import { absoluteUrl, sanitizeSeoText } from '@/lib/seo';
import { decodeRouteSegment, isCommunityPostId } from '@/lib/route-identifier';
import { getPublicSiteConfig } from '@/lib/site-config';
import { buildRenderedMarkdownDocument } from '@/lib/utils';

export const revalidate = 120;

const getPostById = cache(async (id: string): Promise<CommunityPost | null> => {
  return getCommunityPostById(id);
});

/** 形状不对的 id 直接 404，连站点配置都不取。 */
function resolvePostId(id: string): string {
  const postId = decodeRouteSegment(id) ?? '';
  if (!isCommunityPostId(postId)) notFound();
  return postId;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const postId = resolvePostId(id);
  const [config, post] = await Promise.all([getPublicSiteConfig(300), getPostById(postId)]);

  // getCommunityPostById 只在后端明确 404 时返回 null，5xx / 超时等故障已抛错
  // （走 error.tsx / 500），因此这里的 null 可以安全地当作「帖子不存在」。
  if (!post) {
    notFound();
  }

  const siteName = String(config?.basic?.site_name || 'APKScc').trim();
  const canonicalPath = `/community/post/${encodeURIComponent(postId)}`;
  const title = buildCommunityPostSeoTitle(post, siteName);
  const description = buildCommunityPostSeoDescription(post);
  const keywords = buildCommunityPostSeoKeywords(post, siteName);
  const image = getCommunityPostShareImage(post, String(config?.basic?.share_image || '').trim());
  // 公告类帖子标题高度雷同，article:published_time 是搜索引擎区分它们的主要依据。
  const postTimes = getCommunityPostPublishedTimes(post);
  const authorUrl = getCommunityAuthorProfileUrl(post);

  return {
    title: { absolute: title },
    description,
    keywords,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    alternates: {
      canonical: canonicalPath,
      languages: {
        'zh-CN': canonicalPath,
        'x-default': canonicalPath,
      },
    },
    openGraph: {
      title,
      description,
      url: absoluteUrl(canonicalPath),
      siteName,
      type: 'article',
      publishedTime: postTimes.published,
      modifiedTime: postTimes.modified,
      locale: 'zh_CN',
      images: image
        ? [{ url: image, width: 1200, height: 630, alt: sanitizeSeoText(post.title || post.summary) || siteName }]
        : [],
      authors: post.user?.name ? [post.user.name] : undefined,
      tags: Array.isArray(post.tags) ? post.tags.filter(Boolean) : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: image ? [{ url: image, alt: sanitizeSeoText(post.title || post.summary) || siteName }] : [],
    },
    authors: post.user?.name
      ? [{ name: post.user.name, url: authorUrl }]
      : undefined,
  };
}

export default async function CommunityPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const postId = resolvePostId(id);

  const [config, post, apiComments, latestFeed] = await Promise.all([
    getPublicSiteConfig(300),
    getPostById(postId),
    // 评论是非关键依赖：上游超时/5xx 时降级为空列表，正文照常返回 200（#284）。
    // 打日志避免静默吞掉真实故障；帖子主体的失败语义不变，仍是 404 / 500。
    getCommunityCommentThreads(postId, 30).catch((error: unknown) => {
      console.warn('[community-post] comments degraded', error instanceof Error ? error.message : error);
      return [] as CommunityCommentThread[];
    }),
    getCommunityFeed('latest', { page: 1, pageSize: 8 }).catch(() => null),
  ]);

  // getCommunityPostById 只在后端明确 404 时返回 null，5xx / 超时等故障已抛错
  // （走 error.tsx / 500），因此这里的 null 可以安全地当作「帖子不存在」。
  if (!post) {
    notFound();
  }

  const siteName = String(config?.basic?.site_name || 'APKScc').trim();
  const canonicalPath = `/community/post/${encodeURIComponent(postId)}`;
  const canonicalUrl = absoluteUrl(canonicalPath);
  const communityPost = post as CommunityPost;
  // 「帖中提到的游戏」是可选增强：目录/详情接口失败时返回空数组，模块整块不渲染。
  // 关联游戏已经在正文下方单独展示，这里去重，避免同一游戏出现两次。
  const relatedPkg = String(communityPost.relatedApp?.pkg || '').trim().toLowerCase();
  const mentionedGames = (
    await getPostMentionedGames({
      title: communityPost.title,
      content: communityPost.content,
    })
  ).filter((game) => game.pkg.toLowerCase() !== relatedPkg);
  const initialRenderedContent = buildRenderedMarkdownDocument(communityPost.content, {
    preset: 'detail',
    blockedLinkHosts: COMMUNITY_DETAIL_BLOCKED_LINK_HOSTS,
    injectHeadingAnchors: true,
    renderFirstHeadingMatchingTextAsPlainBlock: communityPost.title || communityPost.summary,
    hiddenHeadingTexts: ['Excerpt'],
    demoteLevelOneHeadings: true,
  });

  const currentTopicIds = new Set((communityPost.topicIds || []).filter(Boolean));
  const currentTopicNames = new Set((communityPost.topicNames || []).filter(Boolean));
  const relatedPosts: CommunityPost[] = (latestFeed?.list || [])
    .filter((item) => item.id && item.id !== postId && item.id !== communityPost.id)
    .sort((a, b) => {
      const aMatch =
        (a.topicIds || []).some((topicId) => currentTopicIds.has(topicId)) ||
        (a.topicNames || []).some((topicName) => currentTopicNames.has(topicName))
          ? 1
          : 0;
      const bMatch =
        (b.topicIds || []).some((topicId) => currentTopicIds.has(topicId)) ||
        (b.topicNames || []).some((topicName) => currentTopicNames.has(topicName))
          ? 1
          : 0;
      return bMatch - aMatch;
    })
    .slice(0, 5)
    .map((item) => ({
      id: item.id,
      user: {
        name: item.user?.name || '匿名用户',
        avatarUrl: item.user?.avatarUrl || '/favicon.ico',
      },
      timestamp: item.timestamp,
      rawTimestamp: item.rawTimestamp,
      title: item.title,
      summary: item.summary,
      content: '',
      commentsCount: item.commentsCount,
      likesCount: item.likesCount,
      viewsCount: item.viewsCount,
      topicNames: item.topicNames,
      topicLinks: item.topicLinks,
      category: item.category,
    }));

  const discussionJsonLd = buildCommunityPostDiscussionJsonLd({
    post: communityPost,
    comments: apiComments as CommunityCommentThread[],
    siteName,
    siteLogoUrl: config?.basic?.logo_url,
    canonicalUrl,
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeCommunityPostJsonLd(discussionJsonLd) }} />
      <CommunityPostDetailView
        post={communityPost}
        initialComments={apiComments as CommunityCommentThread[]}
        initialRenderedContent={initialRenderedContent}
        relatedPosts={relatedPosts}
        mentionedGames={mentionedGames}
      />
    </>
  );
}
