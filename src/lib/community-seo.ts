import type { CommunityCommentItem, CommunityCommentThread } from '@/lib/community-api';
import { isBlockedCommunityDetailLink } from '@/lib/community-link-policy';
import { getCommunityAuthorProfileHref } from '@/lib/community-profile';
import {
  absoluteUrl,
  buildSeoDescription,
  getSiteShareImageUrl,
  hasSeoMarkupNoise,
  normalizeSeoAssetUrl,
  sanitizeSeoText,
} from '@/lib/seo';
import type { CommunityPost } from '@/types';

type LinkedPageMention = {
  '@type': 'WebPage';
  url: string;
  name: string;
  description?: string;
  image?: string;
};

export function clampCommunitySeoText(input: string, max: number): string {
  if (input.length <= max) return input;
  return `${input.slice(0, Math.max(1, max - 3)).trim()}...`;
}

function buildCommunitySeoDescriptionAdditions(post: CommunityPost, source: string): string[] {
  const tags = Array.isArray(post.tags)
    ? post.tags.map((tag) => sanitizeSeoText(tag)).filter(Boolean).slice(0, 3)
    : [];
  const relatedAppName = sanitizeSeoText(post.relatedApp?.name || '');
  const category = sanitizeSeoText(post.category || '');
  return [
    relatedAppName && !source.includes(relatedAppName)
      ? `关联游戏：${relatedAppName}`
      : '',
    category && category !== relatedAppName && !source.includes(category)
      ? `社区话题：${category}`
      : '',
    tags.length > 0 ? `涵盖${tags.join('、')}等讨论线索` : '',
    '查看下载、安装、更新、登录、网络、机型、玩法体验和玩家回复',
    'APKScc 社区同步整理正文内容、图片线索、外部链接与评论互动，方便继续判断资源可用性、版本变化和后续讨论价值',
  ].filter(Boolean);
}

export function buildCommunityPostSeoTitle(post: CommunityPost, siteName: string): string {
  const core =
    sanitizeSeoText(post.title || post.summary || '社区帖子') || '社区帖子';
  return clampCommunitySeoText(`${core} | ${siteName} 社区`, 90);
}

export function buildCommunityPostSeoDescription(post: CommunityPost): string {
  const summary = sanitizeSeoText(post.summary);
  const content = sanitizeSeoText(post.content);
  const source =
    (!summary ||
    (hasSeoMarkupNoise(post.summary) && content.length > summary.length)
      ? content || summary
      : summary || content) || '查看社区帖子详情';
  return buildSeoDescription(source, buildCommunitySeoDescriptionAdditions(post, source));
}

export function getCommunityPostContentImage(post: CommunityPost): string {
  return normalizeSeoAssetUrl(post.imageUrl);
}

export function getCommunityPostShareImage(post: CommunityPost, fallbackImage: string): string {
  return getCommunityPostContentImage(post) || getSiteShareImageUrl(fallbackImage);
}

/**
 * 帖子发布/更新时间。
 *
 * OpenGraph 的 article:published_time / article:modified_time 与 JSON-LD 的
 * datePublished / dateModified 必须同源取值，否则结构化数据与 head meta 会互相
 * 矛盾。公告类帖子（如「维护通知」）标题高度雷同，发布日期正是搜索引擎区分
 * 它们的主要依据，所以这里只补结构化时间，不去改标题文案。
 */
export function getCommunityPostPublishedTimes(post: CommunityPost): {
  published?: string;
  modified?: string;
} {
  const published = String(post.rawTimestamp || '').trim() || undefined;
  const candidates = [
    String(post.updatedAt || '').trim(),
    String(post.lastCommentedAt || '').trim(),
    published || '',
  ].filter(Boolean);

  let bestIso: string | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const parsedTime = Date.parse(candidate);
    if (Number.isFinite(parsedTime) && parsedTime > bestTime) {
      bestTime = parsedTime;
      bestIso = candidate;
    }
  }

  const modified = bestIso || candidates[0] || undefined;
  return { published, modified };
}

export function buildCommunityPostSeoKeywords(post: CommunityPost, siteName: string): string[] {
  const normalizedSite = sanitizeSeoText(siteName) || 'APKScc';
  const title = sanitizeSeoText(post.title || '');
  const summaryFallback = !title ? sanitizeSeoText(post.summary || post.content || '') : '';
  const primaryKeyword =
    title ||
    (summaryFallback.length > 30 ? summaryFallback.slice(0, 30).trim() : summaryFallback);

  const candidates = [
    primaryKeyword,
    ...(Array.isArray(post.topicNames) ? post.topicNames : []),
    ...(Array.isArray(post.topicLinks) ? post.topicLinks.map((item) => item?.name) : []),
    post.relatedApp?.name,
    post.category,
    `${normalizedSite}社区`,
    ...(Array.isArray(post.tags) ? post.tags : []),
  ];

  return Array.from(
    new Set(
      candidates
        .map((item) => sanitizeSeoText(item))
        .filter((item) => Boolean(item) && (item === primaryKeyword || item.length <= 50)),
    ),
  ).slice(0, 12);
}

export function getCommunityAuthorProfileUrl(post: CommunityPost): string | undefined {
  const href = getCommunityAuthorProfileHref(post);
  return href ? absoluteUrl(href) : undefined;
}

function getAuthorAvatarImage(post: CommunityPost): string | undefined {
  const avatar = String(post.user?.avatarUrl || '').trim();
  if (!avatar || avatar === '/favicon.ico') return undefined;
  return normalizeSeoAssetUrl(avatar) || undefined;
}

function buildInteractionStatistic(post: CommunityPost) {
  return [
    {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/LikeAction',
      userInteractionCount: Number(post.likesCount || 0),
    },
    {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/CommentAction',
      userInteractionCount: Number(post.commentsCount || 0),
    },
    {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/ViewAction',
      userInteractionCount: Number(post.viewsCount || 0),
    },
  ];
}

function buildLinkedPageMentions(post: CommunityPost): LinkedPageMention[] {
  return (post.linkPreviews || [])
    .map((preview): LinkedPageMention | null => {
      const url = String(preview.url || '').trim();
      if (!/^https?:\/\//i.test(url)) return null;
      if (isBlockedCommunityDetailLink(url)) return null;
      return {
        '@type': 'WebPage',
        url,
        name: sanitizeSeoText(preview.title || preview.site_name || url) || url,
        description: sanitizeSeoText(preview.description || '') || undefined,
        image: normalizeSeoAssetUrl(preview.image || preview.icon) || undefined,
      };
    })
    .filter((item): item is LinkedPageMention => Boolean(item))
    .slice(0, 5);
}

function normalizeCommentAuthorUrl(href?: string): string | undefined {
  const value = String(href || '').trim();
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/u/')) return absoluteUrl(value);
  return undefined;
}

function buildCommentAuthor(user?: CommunityCommentItem['user']) {
  return {
    '@type': 'Person',
    name: sanitizeSeoText(user?.name || '匿名用户') || '匿名用户',
    url: normalizeCommentAuthorUrl(user?.profileHref),
    image: normalizeSeoAssetUrl(user?.avatarUrl) || undefined,
  };
}

export function buildCommunityPostDiscussionJsonLd(params: {
  post: CommunityPost;
  comments: CommunityCommentThread[];
  siteName: string;
  siteLogoUrl?: string;
  canonicalUrl: string;
}) {
  const { post, comments, siteName, siteLogoUrl, canonicalUrl } = params;
  const postDescription = buildCommunityPostSeoDescription(post);
  const postImage = getCommunityPostContentImage(post);
  const authorProfileUrl = getCommunityAuthorProfileUrl(post);
  const { published: postPublishedAt, modified: postModifiedAt } = getCommunityPostPublishedTimes(post);
  const authorName = String(post.user?.name || '匿名用户').trim();
  const headline = sanitizeSeoText(post.title || '');
  const cleanText = sanitizeSeoText(post.content || '') || postDescription || undefined;
  const wordCount = cleanText ? cleanText.replace(/\s+/g, '').length : undefined;
  const relatedAppName = sanitizeSeoText(post.relatedApp?.name || '');
  const relatedAppPkg = String(post.relatedApp?.pkg || '').trim();
  const primaryTopic = post.topicLinks?.[0];
  const primaryTopicTarget = String(primaryTopic?.slug || primaryTopic?.id || '').trim();
  const primaryTopicName = sanitizeSeoText(primaryTopic?.name || '');
  const linkedPageMentions = buildLinkedPageMentions(post);

  return {
    '@context': 'https://schema.org',
    '@type': 'DiscussionForumPosting',
    '@id': `${canonicalUrl}#post`,
    headline: headline || undefined,
    name: headline || undefined,
    description: postDescription || undefined,
    text: cleanText,
    wordCount,
    image: postImage ? [postImage] : undefined,
    datePublished: postPublishedAt,
    dateModified: postModifiedAt,
    url: canonicalUrl,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
    inLanguage: 'zh-CN',
    about: relatedAppName
      ? {
          '@type': 'SoftwareApplication',
          name: relatedAppName,
          applicationCategory: 'GameApplication',
          ...(relatedAppPkg
            ? { url: absoluteUrl(`/app/${encodeURIComponent(relatedAppPkg)}`) }
            : {}),
        }
      : undefined,
    author: {
      '@type': 'Person',
      name: authorName,
      url: authorProfileUrl,
      image: getAuthorAvatarImage(post),
    },
    publisher: {
      '@type': 'Organization',
      name: siteName,
      logo: siteLogoUrl
        ? {
            '@type': 'ImageObject',
            url: normalizeSeoAssetUrl(siteLogoUrl),
          }
        : undefined,
    },
    articleSection: String(post.category || '社区').trim(),
    isPartOf:
      primaryTopic && primaryTopicTarget
        ? {
            '@type': 'WebPage',
            url: absoluteUrl(`/community/topic/${encodeURIComponent(primaryTopicTarget)}`),
            name: primaryTopicName || primaryTopic.name,
          }
        : {
            '@type': 'WebPage',
            url: absoluteUrl('/community'),
            name: `${siteName} 社区`,
          },
    discussionUrl: canonicalUrl,
    commentCount: Number(post.commentsCount || 0),
    keywords: Array.isArray(post.tags) ? post.tags.filter(Boolean).join(',') : undefined,
    interactionStatistic: buildInteractionStatistic(post),
    sharedContent: linkedPageMentions.length > 0 ? linkedPageMentions : undefined,
    comment: (comments || [])
      .slice(0, 20)
      .map((comment) => {
        const text = sanitizeSeoText(comment.text || '');
        return {
          '@type': 'Comment',
          text,
          datePublished: comment.createdAt || undefined,
          author: {
            ...buildCommentAuthor(comment.user),
          },
          interactionStatistic: [
            {
              '@type': 'InteractionCounter',
              interactionType: 'https://schema.org/LikeAction',
              userInteractionCount: Number(comment.likeCount || 0),
            },
          ],
          comment: (comment.replies || [])
            .slice(0, 5)
            .map((reply) => ({
              '@type': 'Comment',
              text: sanitizeSeoText(reply.text || ''),
              datePublished: reply.createdAt || undefined,
              author: {
                ...buildCommentAuthor(reply.user),
              },
              interactionStatistic: [
                {
                  '@type': 'InteractionCounter',
                  interactionType: 'https://schema.org/LikeAction',
                  userInteractionCount: Number(reply.likeCount || 0),
                },
              ],
            }))
            .filter((reply) => Boolean(reply.text && reply.datePublished)),
        };
      })
      .filter((comment) => Boolean(comment.text && comment.datePublished)),
  };
}

export function serializeCommunityPostJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
