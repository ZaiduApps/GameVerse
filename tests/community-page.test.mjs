import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeCommunityConfig } from '../src/lib/community-config.ts';
import {
  buildCommunityJsonLdGraph,
  buildCommunityPageMetadata,
  DEFAULT_COMMUNITY_RULES_MARKDOWN,
  resolveCommunityRulesMarkdown,
  serializeJsonLd,
} from '../src/lib/community-page.ts';
import {
  formatRelativeActivityTime,
  isNoiseCommunityTopic,
  rankHotPosts,
  rankHotTopics,
} from '../src/lib/community-ranking.ts';
import { renderMarkdown } from '../src/lib/utils.ts';

test('rankHotTopics elevates recently active topics above stale giant topics and strips numeric noise', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const topics = [
    {
      _id: 'old-giant',
      name: '陈年老区',
      slug: 'old-giant',
      type: 'game',
      post_count: 1900,
      followers_count: 20,
      heat_score: 19000,
      last_activity_at: new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString(),
    },
    {
      _id: 'fresh-active',
      name: '新游开荒',
      slug: 'fresh-active',
      type: 'game',
      post_count: 28,
      followers_count: 15,
      heat_score: 210,
      last_activity_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
    },
    {
      _id: 'noise-1162',
      name: '1162',
      slug: '1162',
      type: 'general',
      post_count: 1,
      heat_score: 32,
      last_activity_at: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
    },
    {
      _id: 'official-1',
      name: '我要反馈',
      slug: 'feedback',
      type: 'general',
      is_official: true,
      post_count: 5,
      heat_score: 30,
      last_activity_at: new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ];

  assert.equal(isNoiseCommunityTopic(topics[2]), true);
  assert.equal(isNoiseCommunityTopic(topics[1]), false);

  const ranked = rankHotTopics(topics, { excludeOfficial: true, nowMs: now });
  assert.deepEqual(
    ranked.map((t) => t._id),
    ['fresh-active', 'old-giant'],
  );
});

test('rankHotPosts prioritizes recently replied posts over ancient high-like posts', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const posts = [
    {
      id: 'ancient-camp',
      user: { name: 'old', avatarUrl: '/favicon.ico' },
      timestamp: '03-12 11:00',
      rawTimestamp: new Date(now - 180 * 24 * 60 * 60 * 1000).toISOString(),
      lastCommentedAt: new Date(now - 170 * 24 * 60 * 60 * 1000).toISOString(),
      content: 'legacy post',
      likesCount: 5,
      commentsCount: 4,
      viewsCount: 200,
    },
    {
      id: 'recent-reply',
      user: { name: 'fresh', avatarUrl: '/favicon.ico' },
      timestamp: '11-25 10:00',
      rawTimestamp: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
      lastCommentedAt: new Date(now - 1 * 60 * 60 * 1000).toISOString(),
      content: 'active reply post',
      likesCount: 1,
      commentsCount: 2,
      viewsCount: 35,
    },
  ];

  const ranked = rankHotPosts(posts, { nowMs: now });
  assert.equal(ranked[0].id, 'recent-reply');
  assert.equal(formatRelativeActivityTime(posts[1].lastCommentedAt, now), '1小时前');
});

test('community rules Markdown config supports rules_markdown, legacy rules fallback, and compact safe rendering', () => {
  const normalized = normalizeCommunityConfig({
    post_enabled: true,
    rules_markdown: '### 版规\r\n1. **禁止刷屏**\r\n2. 附 [链接](https://apks.cc)\r\n',
    rules: ['旧条文'],
  });
  assert.equal(
    normalized.rules_markdown,
    '### 版规\n1. **禁止刷屏**\n2. 附 [链接](https://apks.cc)',
  );

  assert.equal(
    resolveCommunityRulesMarkdown(normalized.rules_markdown, normalized.rules),
    normalized.rules_markdown,
  );
  assert.equal(
    resolveCommunityRulesMarkdown('', ['1. 文明发言', '2. 禁止广告']),
    '1. 文明发言\n2. 禁止广告',
  );
  assert.equal(resolveCommunityRulesMarkdown('', []), DEFAULT_COMMUNITY_RULES_MARKDOWN);

  const rendered = renderMarkdown(
    '### 版规\n1. **禁止刷屏** <script>alert(1)</script>\n2. [规则](https://apks.cc)',
    { preset: 'compact', demoteLevelOneHeadings: true },
  );
  assert.doesNotMatch(rendered.__html, /<script>/i);
  assert.match(rendered.__html, /<strong>禁止刷屏<\/strong>/);
  assert.match(rendered.__html, /href="https:\/\/apks\.cc"/);
});

test('buildCommunityPageMetadata and buildCommunityJsonLdGraph emit complete safe SEO metadata', () => {
  const metaPage1 = buildCommunityPageMetadata({
    siteName: 'APKScc',
    shareImage: '',
    page: 1,
    siteKeywords: '安卓游戏,APK',
  });
  assert.equal(metaPage1.alternates?.canonical, '/community');
  assert.ok(Array.isArray(metaPage1.keywords) && metaPage1.keywords.includes('安卓游戏社区'));
  assert.equal(metaPage1.openGraph?.images?.[0]?.url, 'https://apks.cc/opengraph-image.png');

  const metaSearch = buildCommunityPageMetadata({
    siteName: 'APKScc',
    feedKeyword: '棕色尘埃',
    page: 2,
  });
  assert.equal(metaSearch.alternates?.canonical, '/community');
  assert.deepEqual(metaSearch.robots, { index: false, follow: true });

  const graph = buildCommunityJsonLdGraph({
    siteName: 'APKScc',
    canonicalPath: '/community',
    page: 1,
    posts: [
      {
        id: 'p1',
        user: { name: 'Tester', avatarUrl: '/favicon.ico' },
        timestamp: '11-27 10:00',
        rawTimestamp: '2026-11-27T09:00:00.000Z',
        lastCommentedAt: '2026-11-27T11:00:00.000Z',
        title: '攻略<script>',
        content: '正文',
        commentsCount: 2,
        likesCount: 3,
      },
    ],
    topics: [{ _id: 't1', name: '我要反馈', slug: 'feedback', is_official: true }],
  });

  assert.equal(graph.breadcrumbJsonLd.itemListElement.length, 2);
  assert.equal(graph.collectionJsonLd.mainEntity.numberOfItems, 1);
  assert.equal(graph.collectionJsonLd.dateModified, '2026-11-27T11:00:00.000Z');
  const serialized = serializeJsonLd(graph.collectionJsonLd);
  assert.equal(serialized.includes('<script>'), false);
  assert.equal(serialized.includes('\\u003cscript>'), true);
});
