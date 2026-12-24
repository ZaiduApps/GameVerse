import type { ApiBanner, ApiDynamicPost, ApiGame } from '@/types';

/**
 * 首页客户端区块 props 瘦身（Item 334）。
 *
 * 首页是 Server Component，传给 `'use client'` 区块的每条游戏/动态/轮播都会整条
 * 写进 RSC flight 并随 HTML 下发。接口对象带大量列表渲染用不到的字段
 * （created_at、metadata.regEn/deviceList/android_url、topic_info/topic_infos、
 * link_* 统计等），这里只保留区块真正读取的字段，避免同一份数据在首屏 HTML 里
 * 多出十几 KB 冗余。
 *
 * 规则：只删不添——字段名、取值口径保持不变，子组件缺省回退逻辑继续生效。
 */

type ClientGameMetadata = Pick<NonNullable<ApiGame['metadata']>, 'chs' | 'cht' | 'en' | 'region'>;

export type HomeRecentGame = Pick<
  ApiGame,
  | '_id'
  | 'pkg'
  | 'name'
  | 'icon'
  | 'star'
  | 'summary'
  | 'tags'
  | 'version'
  | 'latest_at'
  | 'file_size'
  | 'file_size_text'
  | 'download_count_show'
> & {
  metadata?: ClientGameMetadata;
};

export type HomeHeroScrollGame = Pick<
  ApiGame,
  '_id' | 'pkg' | 'name' | 'icon' | 'header_image' | 'tags'
> & {
  metadata?: ClientGameMetadata;
};

export type HomeHeroBannerGame = Pick<
  ApiGame,
  '_id' | 'pkg' | 'icon' | 'header_image' | 'tags'
>;

export type HomeHeroBanner = Pick<
  ApiBanner,
  '_id' | 'name' | 'description' | 'url_image' | 'url_link' | 'goto_type'
> & {
  game?: HomeHeroBannerGame;
};

export type HomeDynamicPostCard = Pick<
  ApiDynamicPost,
  | '_id'
  | 'title'
  | 'summary'
  | 'content'
  | 'body'
  | 'cover'
  | 'display_cover'
  | 'image_url'
  | 'imageUrl'
  | 'media_urls'
  | 'preview_images'
  | 'images'
  | 'publish_at'
  | 'last_commented_at'
  | 'like_count'
  | 'comment_count'
  | 'view_count'
  | 'author_name'
  | 'author_avatar'
  | 'app_id'
> & {
  app_info?: {
    name?: string;
    pkg?: string;
    icon?: string;
    metadata?: Pick<NonNullable<NonNullable<ApiDynamicPost['app_info']>['metadata']>, 'chs' | 'cht' | 'en'> | null;
  };
};

function pickMetadata(
  meta: ApiGame['metadata'],
  keys: Array<keyof ClientGameMetadata>,
): ClientGameMetadata | undefined {
  if (!meta) return undefined;
  const out: ClientGameMetadata = {};
  let hasValue = false;
  for (const key of keys) {
    const value = meta[key];
    if (typeof value === 'string' && value.trim()) {
      out[key] = value;
      hasValue = true;
    }
  }
  return hasValue ? out : undefined;
}

function nonEmptyStrings(values: unknown): string[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const list = values.filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  return list.length > 0 ? list : undefined;
}

/** 最近更新列表（RecentUpdatesSection）用到的游戏字段。 */
export function toHomeRecentGame(game: ApiGame): HomeRecentGame {
  const out: HomeRecentGame = {
    _id: game._id,
    pkg: game.pkg,
    name: game.name,
    icon: game.icon,
    star: game.star,
    summary: game.summary,
    tags: Array.isArray(game.tags) && game.tags.length > 0 ? [game.tags[0]] : [],
  };
  const metadata = pickMetadata(game.metadata, ['chs', 'cht', 'en', 'region']);
  if (metadata) out.metadata = metadata;
  if (game.version) out.version = game.version;
  if (game.latest_at) out.latest_at = game.latest_at;
  if (typeof game.file_size === 'number') out.file_size = game.file_size;
  if (game.file_size_text) out.file_size_text = game.file_size_text;
  if (game.download_count_show) out.download_count_show = game.download_count_show;
  return out;
}

/** 首页宽屏三卡横滑（HeroScrollSection）用到的游戏字段。 */
export function toHomeHeroScrollGame(game: ApiGame): HomeHeroScrollGame {
  const out: HomeHeroScrollGame = {
    _id: game._id,
    pkg: game.pkg,
    name: game.name,
    icon: game.icon,
    header_image: game.header_image,
    tags: Array.isArray(game.tags) ? game.tags.slice(0, 3) : [],
  };
  const metadata = pickMetadata(game.metadata, ['chs', 'cht', 'en']);
  if (metadata) out.metadata = metadata;
  return out;
}

/** 首页 hero 轮播（HomeHeroCarousel）用到的 banner 字段。 */
export function toHomeHeroBanner(banner: ApiBanner): HomeHeroBanner {
  const out: HomeHeroBanner = {
    _id: banner._id,
    name: banner.name,
    description: banner.description,
    url_image: banner.url_image,
    url_link: banner.url_link,
    goto_type: banner.goto_type,
  };
  if (banner.game) {
    out.game = {
      _id: banner.game._id || '',
      pkg: banner.game.pkg || '',
      icon: banner.game.icon || '',
      header_image: banner.game.header_image || '',
      tags: Array.isArray(banner.game.tags) ? banner.game.tags.slice(0, 3) : [],
    };
  }
  return out;
}

function toHomeDynamicPostAppInfo(post: ApiDynamicPost): HomeDynamicPostCard['app_info'] {
  const info = post.app_info;
  if (!info) return undefined;
  const out: NonNullable<HomeDynamicPostCard['app_info']> = {};
  if (info.name) out.name = info.name;
  if (info.pkg) out.pkg = info.pkg;
  if (info.icon) out.icon = info.icon;
  if (info.metadata) {
    const metadata: NonNullable<NonNullable<HomeDynamicPostCard['app_info']>['metadata']> = {};
    let hasValue = false;
    for (const key of ['chs', 'cht', 'en'] as const) {
      const value = info.metadata[key];
      if (typeof value === 'string' && value.trim()) {
        metadata[key] = value;
        hasValue = true;
      }
    }
    if (hasValue) out.metadata = metadata;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 社区动态卡片（HomeDynamicPosts）用到的帖子字段。
 * 去掉 topic_info/topic_infos（接口同一份话题数据发两遍）、link_* 统计、
 * view_sources、post_type 等列表卡片不读取的字段。
 */
export function toHomeDynamicPostCard(post: ApiDynamicPost): HomeDynamicPostCard {
  const out: HomeDynamicPostCard = { _id: post._id };
  const stringFields = [
    'title',
    'summary',
    'content',
    'body',
    'cover',
    'display_cover',
    'image_url',
    'imageUrl',
    'publish_at',
    'last_commented_at',
    'author_name',
    'author_avatar',
    'app_id',
  ] as const;
  for (const field of stringFields) {
    const value = post[field];
    if (typeof value === 'string' && value) out[field] = value;
  }
  const numberFields = ['like_count', 'comment_count', 'view_count'] as const;
  for (const field of numberFields) {
    const value = post[field];
    if (typeof value === 'number' && Number.isFinite(value)) out[field] = value;
  }
  const mediaUrls = nonEmptyStrings(post.media_urls);
  if (mediaUrls) out.media_urls = mediaUrls;
  const previewImages = nonEmptyStrings(post.preview_images);
  if (previewImages) out.preview_images = previewImages;
  if (Array.isArray(post.images) && post.images.length > 0) {
    const images: NonNullable<ApiDynamicPost['images']> = [];
    for (const item of post.images) {
      if (typeof item === 'string') {
        if (item.trim()) images.push(item);
      } else if (item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim()) {
        images.push({ url: item.url });
      }
    }
    if (images.length > 0) out.images = images;
  }
  const appInfo = toHomeDynamicPostAppInfo(post);
  if (appInfo) out.app_info = appInfo;
  return out;
}
