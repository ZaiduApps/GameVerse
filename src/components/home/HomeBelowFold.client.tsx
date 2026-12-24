'use client';

import dynamic from 'next/dynamic';

/**
 * 首页首屏以下的客户端区块（Item 334）。
 *
 * 这些区块在页面中段/底部，不需要参与首屏 hydration 之前的解析：
 * 在 `'use client'` 模块里用 next/dynamic（默认 ssr: true）声明，
 * SSR 输出保持不变，脚本拆成独立异步 chunk，首屏初始 chunk 只留
 * HomeHeroCarousel / HomeQuickSearchCard 等首屏必需代码。
 */
export const HeroScrollSection = dynamic(() => import('./HeroScrollSection'));

export const HomeDynamicPosts = dynamic(() => import('./HomeDynamicPosts'));

export const PreregFollowButton = dynamic(() => import('./PreregFollowButton.client'));

export const RecentUpdatesSection = dynamic(() => import('./RecentUpdatesSection'));
