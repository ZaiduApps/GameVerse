import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildCommunityPostDiscussionJsonLd,
  buildCommunityPostSeoKeywords,
  getCommunityPostPublishedTimes,
  getCommunityPostShareImage,
  serializeCommunityPostJsonLd,
} from '../src/lib/community-seo.ts';
import { hasSeoMarkupNoise, sanitizeSeoText } from '../src/lib/seo.ts';

test('sanitizeSeoText and hasSeoMarkupNoise preserve single tilde ranges while stripping strikethrough', () => {
  assert.equal(hasSeoMarkupNoise('11.20~11.26 限时活动'), false);
  assert.equal(sanitizeSeoText('11.20~11.26 限时活动'), '11.20~11.26 限时活动');
  assert.equal(hasSeoMarkupNoise('~~已下线~~ 11.20~11.26'), true);
  assert.equal(sanitizeSeoText('~~已下线~~ 11.20~11.26'), '已下线 11.20~11.26');
});

test('buildCommunityPostSeoKeywords generates deduplicated post-specific keywords capped at 12', () => {
  const keywords = buildCommunityPostSeoKeywords(
    {
      id: 'post-kw',
      user: { name: 'Alice', avatarUrl: '/favicon.ico' },
      timestamp: '11-27 12:00',
      title: '原神 5.2 版本更新公告',
      content: '正文',
      topicNames: ['原神', '版本更新', '原神'],
      tags: ['攻略', '活动', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'],
      relatedApp: { name: '原神', pkg: 'com.miHoYo.GenshinImpact' },
      category: '游戏资讯',
      commentsCount: 0,
      likesCount: 0,
    },
    'APKScc',
  );

  assert.ok(keywords.length <= 12);
  assert.equal(new Set(keywords).size, keywords.length);
  assert.ok(keywords.includes('原神 5.2 版本更新公告'));
  assert.ok(keywords.includes('原神'));
  assert.ok(keywords.includes('版本更新'));
  assert.ok(keywords.includes('APKScc社区'));
  assert.equal(keywords.includes('pubgm下载'), false);

  const fallbackKeywords = buildCommunityPostSeoKeywords(
    {
      id: 'post-no-title',
      user: { name: 'Bob', avatarUrl: '/favicon.ico' },
      timestamp: '11-27 12:00',
      summary: '~~旧摘要~~ 11.20~11.26 新卡池上线通知',
      content: '正文',
      commentsCount: 0,
      likesCount: 0,
    },
    'APKScc',
  );
  assert.ok(fallbackKeywords.includes('旧摘要 11.20~11.26 新卡池上线通知'));
  assert.ok(fallbackKeywords.includes('APKScc社区'));
});

test('getCommunityPostShareImage falls back to site default opengraph image', () => {
  const basePost = {
    id: 'post-img',
    user: { name: 'Alice', avatarUrl: '/favicon.ico' },
    timestamp: '11-27 12:00',
    content: '正文',
    commentsCount: 0,
    likesCount: 0,
  };

  assert.equal(
    getCommunityPostShareImage({ ...basePost, imageUrl: 'https://cdn.apks.cc/post.webp' }, '/custom.png'),
    'https://cdn.apks.cc/post.webp',
  );
  assert.equal(
    getCommunityPostShareImage(basePost, '/custom-share.png'),
    'https://apks.cc/custom-share.png',
  );
  assert.equal(
    getCommunityPostShareImage(basePost, ''),
    'https://apks.cc/opengraph-image.png',
  );
  assert.equal(
    getCommunityPostShareImage(basePost, 'https://example.com/fake.png'),
    'https://apks.cc/opengraph-image.png',
  );
});

test('getCommunityPostPublishedTimes picks the latest valid ISO timestamp for modified', () => {
  const withLatestComment = getCommunityPostPublishedTimes({
    id: 'p1',
    user: { name: 'A', avatarUrl: '/favicon.ico' },
    timestamp: '11-27 10:00',
    rawTimestamp: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-21T09:00:00.000Z',
    lastCommentedAt: '2026-11-27T11:30:00.000Z',
    content: '正文',
    commentsCount: 1,
    likesCount: 0,
  });
  assert.equal(withLatestComment.published, '2026-11-20T08:00:00.000Z');
  assert.equal(withLatestComment.modified, '2026-11-27T11:30:00.000Z');

  const withInvalidUpdated = getCommunityPostPublishedTimes({
    id: 'p2',
    user: { name: 'A', avatarUrl: '/favicon.ico' },
    timestamp: '11-27 10:00',
    rawTimestamp: '2026-11-20T08:00:00.000Z',
    updatedAt: 'not-a-valid-date',
    lastCommentedAt: '2026-11-25T10:00:00.000Z',
    content: '正文',
    commentsCount: 0,
    likesCount: 0,
  });
  assert.equal(withInvalidUpdated.modified, '2026-11-25T10:00:00.000Z');

  const fallbackPublished = getCommunityPostPublishedTimes({
    id: 'p3',
    user: { name: 'A', avatarUrl: '/favicon.ico' },
    timestamp: '11-27 10:00',
    rawTimestamp: '2026-11-20T08:00:00.000Z',
    content: '正文',
    commentsCount: 0,
    likesCount: 0,
  });
  assert.equal(fallbackPublished.modified, '2026-11-20T08:00:00.000Z');
});

test('buildCommunityPostDiscussionJsonLd enriches wordCount, about, isPartOf and serializeCommunityPostJsonLd escapes <', () => {
  const jsonLd = buildCommunityPostDiscussionJsonLd({
    post: {
      id: 'post-ld',
      user: { name: 'Alice', avatarUrl: '/favicon.ico' },
      timestamp: '11-27 12:00',
      rawTimestamp: '2026-11-27T12:00:00.000Z',
      title: '攻略<script>',
      content: '测试 正文 内容',
      relatedApp: { name: '崩坏：星穹铁道', pkg: 'com.HoYoverse.hkrpgoversea' },
      topicLinks: [{ id: 'topic-1', slug: 'honkai-star-rail', name: '星穹铁道' }],
      commentsCount: 0,
      likesCount: 0,
    },
    comments: [],
    siteName: 'APKScc',
    canonicalUrl: 'https://apks.cc/community/post/post-ld',
  });

  assert.equal(jsonLd.wordCount, 6);
  assert.deepEqual(jsonLd.about, {
    '@type': 'SoftwareApplication',
    name: '崩坏：星穹铁道',
    applicationCategory: 'GameApplication',
    url: 'https://apks.cc/app/com.HoYoverse.hkrpgoversea',
  });
  assert.deepEqual(jsonLd.isPartOf, {
    '@type': 'WebPage',
    url: 'https://apks.cc/community/topic/honkai-star-rail',
    name: '星穹铁道',
  });

  const serialized = serializeCommunityPostJsonLd({
    ...jsonLd,
    headline: '攻略<script>alert(1)</script>',
  });
  assert.equal(serialized.includes('<script>'), false);
  assert.equal(serialized.includes('\\u003cscript>'), true);

  const fallbackPartOf = buildCommunityPostDiscussionJsonLd({
    post: {
      id: 'post-ld-2',
      user: { name: 'Bob', avatarUrl: '/favicon.ico' },
      timestamp: '11-27 12:00',
      content: '纯文本',
      commentsCount: 0,
      likesCount: 0,
    },
    comments: [],
    siteName: 'APKScc',
    canonicalUrl: 'https://apks.cc/community/post/post-ld-2',
  });
  assert.deepEqual(fallbackPartOf.isPartOf, {
    '@type': 'WebPage',
    url: 'https://apks.cc/community',
    name: 'APKScc 社区',
  });
  assert.equal(fallbackPartOf.about, undefined);
});

test('post detail route and view source enforce single comments DOM, ISR, parallel fetch and SEO links', () => {
  const postDir = path.join(process.cwd(), 'src/app/community/post/[id]');
  assert.equal(fs.existsSync(path.join(postDir, 'loading.tsx')), false);

  const pageSource = fs.readFileSync(path.join(postDir, 'page.tsx'), 'utf8');
  assert.match(pageSource, /export const revalidate = 120;/);
  assert.match(pageSource, /Promise\.all\(\[/);
  assert.match(pageSource, /getCommunityCommentThreads\(/);
  assert.match(pageSource, /getCommunityFeed\(/);
  assert.match(pageSource, /buildRenderedMarkdownDocument\(/);
  assert.match(pageSource, /initialRenderedContent=\{initialRenderedContent\}/);
  assert.match(pageSource, /relatedPosts=\{relatedPosts\}/);
  assert.match(pageSource, /buildCommunityPostSeoKeywords\(/);
  assert.match(pageSource, /serializeCommunityPostJsonLd\(/);

  const viewSource = fs.readFileSync(path.join(postDir, 'CommunityPostDetailView.tsx'), 'utf8');
  const commentsIdMatches = viewSource.match(/id="comments"/g) || [];
  assert.equal(commentsIdMatches.length, 1);
  assert.doesNotMatch(viewSource, /xl:hidden[^>]*>\s*\{commentsCard\}/);
  assert.doesNotMatch(viewSource, /renderCommentsCard/);
  assert.match(viewSource, /dynamic\(\s*\(\)\s*=>\s*import\(['"]@\/components\/app-download-guide-dialog['"]\)/);
  assert.match(viewSource, /hasLeftRail/);
  assert.match(viewSource, /max-w-\[1180px\]/);
  assert.match(viewSource, /max-w-\[1440px\]/);
  assert.match(viewSource, /\/community\/topic\//);
  assert.match(viewSource, /handleMarkdownContainerClick/);
  assert.match(viewSource, /openPreviewImage/);
  assert.match(viewSource, /相关社区讨论/);
  assert.doesNotMatch(viewSource, /链接汇总/);
  assert.doesNotMatch(viewSource, /community_post_link_preview_click/);
  assert.match(viewSource, /<details className="group rounded-xl/);
});
