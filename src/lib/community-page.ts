import type { Metadata } from 'next';

import type { CommunityTopicItem } from '@/lib/community-api';
import {
  absoluteUrl,
  buildSeoDescription,
  getSiteShareImageUrl,
  normalizeSeoAssetUrl,
} from '@/lib/seo';
import type { CommunityPost } from '@/types';

export const COMMUNITY_PAGE_DESCRIPTION = buildSeoDescription(
  '浏览 APKScc 社区最新帖子、热门话题、最新回复、安卓游戏讨论、攻略分享、资源反馈与玩家互动动态',
  [
    '查看玩家围绕游戏下载、安装更新、账号登录、机型兼容、网络稳定性和资源可用性的真实反馈',
    '发现值得关注的游戏圈子、实用攻略、最新回复讨论、图片线索与社区交流记录',
  ],
);

export const DEFAULT_COMMUNITY_RULES_MARKDOWN = `### 社区发布规范

1. **文明发言**：尊重不同玩家与游戏体验，禁止人身攻击与刷屏引战。
2. **反馈附信息**：反馈闪退、卡顿或安装失败时，请附带机型、系统版本与复现步骤。
3. **资源与外链**：分享安装包或外部链接请说明来源与用途，禁止携带恶意诱导广告。`;

export function clampCommunityText(input: string, max: number): string {
  const text = String(input || '').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 3)).trim()}...`;
}

export function resolveCommunityRulesMarkdown(
  rulesMarkdown?: string | null,
  rules?: string[] | null,
): string {
  const normalizedMarkdown = String(rulesMarkdown || '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (normalizedMarkdown) return normalizedMarkdown;

  const fallbackLines = Array.isArray(rules)
    ? rules.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  if (fallbackLines.length > 0) {
    return fallbackLines.join('\n');
  }

  return DEFAULT_COMMUNITY_RULES_MARKDOWN;
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function buildCommunityPageMetadata(params: {
  siteName: string;
  shareImage?: string | null;
  feedKeyword?: string;
  page: number;
  siteKeywords?: string | null;
}): Metadata {
  const siteName = String(params.siteName || 'APKScc').trim() || 'APKScc';
  const feedKeyword = String(params.feedKeyword || '').trim();
  const page = Math.max(1, Number(params.page || 1));
  const pageTitleSuffix = page > 1 && !feedKeyword ? `（第 ${page} 页）` : '';
  const title = feedKeyword
    ? `「${clampCommunityText(feedKeyword, 24)}」相关讨论 - ${siteName} 社区`
    : `${siteName} 社区 - 安卓游戏讨论、最新回复与攻略分享动态${pageTitleSuffix}`;
  const description = COMMUNITY_PAGE_DESCRIPTION;
  const shareImage = getSiteShareImageUrl(params.shareImage);
  const canonicalPath = page > 1 && !feedKeyword ? `/community?page=${page}` : '/community';
  const extraKeywords = String(params.siteKeywords || '')
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
  const keywords = Array.from(
    new Set([
      `${siteName}社区`,
      '安卓游戏社区',
      '手游讨论',
      '游戏攻略分享',
      'APK反馈',
      '热门话题',
      ...extraKeywords,
    ]),
  );

  return {
    title: { absolute: title },
    description,
    keywords,
    robots: feedKeyword
      ? { index: false, follow: true }
      : {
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
      type: 'website',
      locale: 'zh_CN',
      images: shareImage
        ? [{ url: shareImage, width: 1200, height: 630, alt: `${siteName} 社区` }]
        : [],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: shareImage ? [shareImage] : [],
    },
  };
}

export function buildCommunityJsonLdGraph(params: {
  siteName: string;
  canonicalPath: string;
  posts: CommunityPost[];
  topics: CommunityTopicItem[];
  page: number;
  feedKeyword?: string;
}) {
  const siteName = String(params.siteName || 'APKScc').trim() || 'APKScc';
  const canonicalUrl = absoluteUrl(params.canonicalPath);
  const feedKeyword = String(params.feedKeyword || '').trim();
  const page = Math.max(1, Number(params.page || 1));
  const jsonLdPosts = (params.posts || []).slice(0, 12);
  const jsonLdTopics = (params.topics || []).slice(0, 12);
  const latestModified =
    jsonLdPosts
      .map((post) => post.lastCommentedAt || post.updatedAt || post.rawTimestamp)
      .filter(Boolean)
      .sort()
      .pop() || undefined;

  const breadcrumbItems: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: siteName,
      item: absoluteUrl('/'),
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: `${siteName} 社区`,
      item: absoluteUrl('/community'),
    },
  ];
  if (page > 1 && !feedKeyword) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: `第 ${page} 页`,
      item: canonicalUrl,
    });
  }

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const postItemList = {
    '@type': 'ItemList',
    name: `${siteName} 社区讨论帖子`,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    numberOfItems: jsonLdPosts.length,
    itemListElement: jsonLdPosts.map((post, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: absoluteUrl(`/community/post/${encodeURIComponent(post.id)}`),
      name: clampCommunityText(post.title || post.summary || '社区帖子', 80),
      description: clampCommunityText(post.summary || post.content || '', 180) || undefined,
      image: normalizeSeoAssetUrl(post.imageUrl) || undefined,
    })),
  };

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonicalUrl}#collection`,
    name: page > 1 && !feedKeyword ? `${siteName} 社区（第 ${page} 页）` : `${siteName} 社区`,
    description: COMMUNITY_PAGE_DESCRIPTION,
    inLanguage: 'zh-CN',
    url: canonicalUrl,
    dateModified: latestModified,
    isPartOf: {
      '@type': 'WebSite',
      name: siteName,
      url: absoluteUrl('/'),
    },
    ...(jsonLdPosts.length > 0 ? { mainEntity: postItemList } : {}),
  };

  const topicItemListJsonLd =
    jsonLdTopics.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: `${siteName} 社区话题频道`,
          itemListOrder: 'https://schema.org/ItemListOrderDescending',
          numberOfItems: jsonLdTopics.length,
          itemListElement: jsonLdTopics.map((topic, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: absoluteUrl(
              `/community/topic/${encodeURIComponent(String(topic.slug || topic._id || '').trim())}`,
            ),
            name: String(topic.name || '社区话题').trim(),
            description: clampCommunityText(topic.description || '', 140) || undefined,
            image: normalizeSeoAssetUrl(topic.icon || topic.cover || topic.app_info?.icon) || undefined,
          })),
        }
      : null;

  return {
    breadcrumbJsonLd,
    collectionJsonLd,
    topicItemListJsonLd,
  };
}
