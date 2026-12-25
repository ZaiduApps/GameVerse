
export interface GameScreenshot {
  url: string;
  dataAiHint?: string;
}

export interface Game {
  id: string; // was _id from api
  title: string; // was name from api
  description: string; // was summary from api
  shortDescription?: string; // was summary from api
  imageUrl: string; // was icon from api
  bannerUrl?: string; // was header_image from api
  category: string; // was tags[0] from api
  rating?: number; // was star from api
  downloads?: string; // not in api for now
  version?: string; // not in api for now
  size?: string; // not in api for now
  /** 安装包原始字节数（file_size），卡片文案由 game-card-meta 统一格式化。 */
  fileSize?: number | null;
  /** 来源渠道（GP/APKPURE/QOO/GITHUB/工口实验室），卡片标注下载来源用。 */
  sourceType?: string;
  tags?: string[]; // was tags from api
  developer?: string; // not in api for now
  releaseDate?: string; // not in api for now
  updateDate?: string; // not in api for now
  dataAiHint?: string;
  screenshots?: GameScreenshot[];
  status?: 'released' | 'pre-registration' | 'coming_soon';
  pkg?: string; // package name
}

export interface NewsArticle {
  id: string; // was _id or gid from api
  gameId?: string; // To associate news with a game, optional
  title: string; // was name from api
  content: string; // was content from api
  excerpt?: string; // was summary from api
  imageUrl: string; // was image_cover from api
  dataAiHint?: string;
  category: string; // was tags[0] from api
  date: string; // was release_at from api
  author: string; // was author from api
  tags?: string[]; // was tags from api
  isTop?: boolean;
  isRecommended?: boolean;
  viewCount?: number;
  likeCount?: number;
  additionLinks?: string[];
}

export interface ForumSection {
  id: string;
  name: string;
  icon?: React.ElementType; // Lucide icon component
  imageUrl?: string; // For game-specific icons
  dataAiHint?: string;
  href: string;
  type: 'link' | 'game' | 'action';
}

export interface CommunityPost {
  id:string;
  authorId?: string;
  authorType?: string;
  authorUsername?: string;
  user: {
    name: string;
    avatarUrl: string;
    dataAiHint?: string;
    level?: number;
    location?: string;
    profileHref?: string;
  };
  timestamp: string;
  rawTimestamp?: string;
  lastCommentedAt?: string;
  updatedAt?: string;
  source?: string; // e.g., "来自web", "来自Android"
  title?: string;
  summary?: string;
  content: string;
  heatScore?: number;
  viewSources?: Record<string, number>;
  linkClickCount?: number;
  linkClicks?: Record<string, number>;
  linkClickStats?: Array<{
    click_key: string;
    count: number;
    host?: string;
    url?: string;
  }>;
  linkPreviews?: Array<{
    url: string;
    title?: string;
    description?: string;
    image?: string;
    icon?: string;
    site_name?: string;
  }>;
  imageUrl?: string; // Primary display image (from display_cover or fallback)
  imageAiHint?: string;
  previewImages?: string[]; // Multi-image preview (max 3 for card, up to 9 for full)
  tags?: string[];
  topicIds?: string[];
  topicNames?: string[];
  topicLinks?: Array<{
    id?: string;
    slug?: string;
    name: string;
  }>;
  category?: string; // e.g., "游戏综合区"
  commentsCount: number;
  likesCount: number;
  dislikesCount?: number;
  viewsCount?: number;
  isTop?: boolean;
  isRecommended?: boolean;
  relatedApp?: {
    id?: string;
    name: string;
    pkg?: string;
    icon?: string;
    summary?: string;
    regionTag?: string;
    tags?: string[];
  };
}

export interface SearchResult {
    id: string;
    title: string;
    type: 'game' | 'article' | 'post' | 'topic';
    category: string;
    imageUrl: string;
    rating?: number;
    pkg?: string;
    region?: string;
    href?: string;
    subtitle?: string;
    /** 游戏条目的卡片直下信息（#125），非游戏条目与缺失时为空，渲染层条件展示。 */
    version?: string;
    fileSize?: number | null;
    latestAt?: string;
    sourceType?: string;
}

// API Types
export interface ApiBanner {
  _id: string;
  name: string;
  description: string;
  url_image: string;
  url_link: string;
  goto_type: 'game' | 'url' | 'article' | 'news';
  game?: ApiGame; // Optional game details
}

export interface ApiGame {
  _id: string;
  pkg: string;
  name: string;
  summary: string;
  star: number;
  icon: string;
  seo_image?: string;
  header_image: string;
  tags: string[];
  version?: string;
  latest_at?: string;
  file_size?: number | null;
  /** 来源渠道（GP/APKPURE/QOO/GITHUB/工口实验室），列表卡片标注下载来源用。 */
  source_type?: string | null;
  file_size_text?: string;
  download_count_show?: string;
  /**
   * 多语言展示名等扩展字段。
   *
   * 社区 app_info 只 select 了 _id/name/pkg/icon/summary/tags，
   * 搜索结果也可能是历史脏数据，所以这里整体按可选处理，
   * 渲染统一走 resolveGameName 的回退链，不要直接读 metadata.xxx。
   */
  metadata?: {
    en?: string;
    chs?: string;
    cht?: string;
    region?: string;
    deviceList?: string[];
    android_url?: string;
  };
}

export interface ApiAlbumMetadata {
  match?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  limit?: number;
  [key: string]: unknown;
}

export interface ApiAlbum {
  _id: string;
  title: string;
  subtitle: string;
  description?: string;
  cover?: string;
  icon?: string;
  style: 'Grid' | 'Box' | 'Pre' | 'List' | 'Hero' | 'Marquee' | 'Shelf' | string; // Grid: NewRelease, Box: Popular, Pre: Prereg, Hero: 大卡, Marquee: 横滑胶囊, Shelf: 8 列 × 2 排全宽紧凑专辑
  mode?: 'manual' | 'auto' | string;
  tags?: string[];
  sort?: number;
  is_home?: boolean;
  is_active?: boolean;
  app_ids?: string[];
  metadata?: ApiAlbumMetadata | null;
  start_at?: string;
  end_at?: string;
  created_at?: string;
  updated_at?: string;
  games: ApiGame[];
}

export interface ApiArticle {
  _id: string;
  gid?: string; // new field for news linking
  name: string;
  summary: string;
  image_cover: string;
  release_at: string;
  source: string;
  author: string;
  tags: string[];
  content?: string;
  is_top?: boolean;
  is_recommended?: boolean;
  view_counts?: number;
  like_counts?: number;
  addition_links?: string[];
  updated_at?: string;
  latest_at?: string;
  status?: number;
  is_deleted?: number | boolean;
}

export interface HomeData {
  banner: ApiBanner[];
  albums: ApiAlbum[];
  articles: ApiArticle[];
  dynamic_posts?: ApiDynamicPost[];
  announcements?: HomeAnnouncements;
}

export interface ApiDynamicPost {
  _id: string;
  post_type?: string;
  title?: string;
  summary?: string;
  content?: string;
  body?: string;
  cover?: string;
  display_cover?: string;
  image_url?: string;
  imageUrl?: string;
  media_urls?: string[];
  preview_images?: string[];
  images?: Array<string | { url: string }>;
  publish_at?: string;
  last_commented_at?: string;
  like_count?: number;
  comment_count?: number;
  view_count?: number;
  heat_score?: number;
  view_sources?: Record<string, number>;
  link_previews?: Array<{
    url?: string;
    title?: string;
    description?: string;
    image?: string;
    icon?: string;
    site_name?: string;
  }>;
  author_name?: string;
  author_avatar?: string;
  app_id?: string;
  app_info?: {
    _id?: string;
    name?: string;
    pkg?: string;
    icon?: string;
    summary?: string;
    tags?: string[];
    metadata?: {
      region?: string;
      chs?: string;
      cht?: string;
      en?: string;
    } | null;
  };
}

export interface HomeAnnouncements {
  popup?: Announcement[];
  normal?: Announcement[];
  marquee?: Announcement[];
  [key: string]: Announcement[] | undefined;
}

// Detail Page API Types
export interface ApiGameDetail {
  _id: string;
  name: string;
  pkg?: string | null;
  /** 0=预约中，1=已上架，2=已下线（详情接口只公开 0/1，2 按 404 处理）。 */
  status?: number;
  type: 'game' | 'app' | 'web' | string;
  original_url?: string | null;
  description: string;
  summary: string;
  download_count_show: string;
  star: number;
  icon: string;
  seo_image?: string;
  detail_images: string[];
  header_image: string;
  developer: string;
  latest_at: string;
  release_at: string | null;
  tags: string[];
  /** 来源渠道（GP/APKPURE/QOO/工口实验室/GITHUB），详情接口原样下发。 */
  source_type?: string | null;
  version: string;
  file_size: number | null;
  /**
   * 系统要求（最低 Android 版本）。各抓取源写法不一（`8.0` / `Android 8.0+` /
   * `5.0 及更高版本`），原样下发；空值或占位符由详情页按缺失处理，不补默认文案。
   */
  limit_android_version?: string;
  latest_content?: string;
  seo?: GameSeoContent;
  /**
   * GP 媒体刷新/运营上传写入的视频源与封面，均可能为空：
   * 有值是自托管 mp4 直链（asset:// 已被接口改写为 cdn.apks.cc）、YouTube 嵌入地址，
   * 也可能残留 GP 抓取的失效 .bin 链接，播放前由详情页统一解析，不直接渲染。
   */
  video_preview?: string | null;
  video_image?: string | null;
  /**
   * 与 ApiGame.metadata 同源：region 只是详情页过去唯一用到的字段，
   * chs/cht/en 同样在库里，漏声明会让详情页拿不到后台维护的中文名。
   */
  metadata?: ApiGame['metadata'];
}

export interface GameSeoContent {
  title?: string;
  description?: string;
  keywords?: string[];
  highlights?: string[];
}

export interface ApiDownloadResource {
  _id: string;
  app_id?: string;
  channel_id?: string;
  /** 资源版本号（详情页展示与校验值同行） */
  version?: string;
  version_code?: number;
  /** 资源文件 SHA-256 校验值；接口未返回或为空时页面显示「暂无校验值」 */
  signature?: string;
  size?: number;
  type?: string;
  status?: number;
  is_latest_version?: boolean;
  /**
   * 资源版本与商店版本（`apps.version`）的关系，由 interface 只读下发。
   * 旧接口未下发该字段时整列不渲染标记——前端不得自行猜新旧。
   */
  version_relation?: 'current' | 'stale' | 'unknown';
  platform_range?: string[] | string;
  platform_ranges?: string[] | string;
  channel: {
    _id: string;
    name: string;
    icon: string;
    code: string;
    description?: string;
    platform_range?: string[] | string;
    platform_ranges?: string[] | string;
  };
}

// New types for Game Detail Page
export interface Announcement {
  _id: string;
  title: string;
  content: string;
  summary?: string;
  type: "popup" | "marquee" | "normal" | "system";
  position: string[];
  style?: {
    theme?: "info" | "warning" | "success" | "error";
    color?: string;
    icon?: string;
  };
  link?: {
    type: "inner" | "outer";
    url: string;
  };
  closeable?: boolean;
  once_per_user?: boolean;
}

export interface CardConfigItem {
  _id: string;
  content: {
    title: string;
    link?: string;
    icon?: string;
    color?: string;
    text?: string;
    html?: string;
  };
}

export interface GameDetailData {
  app: ApiGameDetail;
  resources: ApiDownloadResource[];
  faq?: {
    items: Array<{
      id: string;
      question: string;
      answer_markdown: string;
      source: 'global' | 'game';
    }>;
  };
  Announcements?: {
    popup?: Announcement[];
    normal?: Announcement[];
    marquee?: Announcement[];
    system?: Announcement[];
  };
  announcements?: {
    popup?: Announcement[];
    normal?: Announcement[];
    marquee?: Announcement[];
    system?: Announcement[];
  };
  cardConfig?: {
    contact?: CardConfigItem[];
    download_notice?: CardConfigItem[];
    partner?: CardConfigItem[];
  };
}


export interface ApiRecommendedGame {
  _id: string;
  name: string;
  pkg: string;
  summary: string;
  star: number;
  icon: string;
  match_score: number;
  tags: {
    id: string;
    name: string;
  }[];
}


export interface StaticPageConfig {
  content_markdown?: string;
  seo_description?: string;
  seo_title?: string;
  title?: string;
}

export interface GamePageSnapshot extends GameDetailData {
  quality?: {
    score: number;
    indexable: boolean;
    thin_page: boolean;
    reasons: string[];
  };
  recommendedGames?: ApiRecommendedGame[];
  relatedNews?: CommunityPost[];
  reviewSummary?: {
    displayScore?: number | null;
    userAverage?: number | null;
    ratingCount?: number;
  } | null;
}

export interface SiteNavItem {
  id: string;
  label: string;
  href?: string;
  icon?: string;
  open_in_new_tab?: boolean;
  variant?: 'default' | 'antigravity';
  priority?: 'primary' | 'secondary';
  enabled?: boolean;
  description?: string;
  children?: SiteNavItem[];
}

// New type for Global Site Configuration
export interface SiteConfig {
  key?: string;
  _id?: string;
  basic?: {
    site_name: string;
    site_slogan: string;
    logo_url: string;
    favicon_url: string;
    share_image: string;
  };
  header?: {
    verifications: {
      baidu?: string;
      google?: string;
      q360?: string;
      sogou?: string;
    };
    other?: { [key: string]: string };
    custom_css?: string;
    head_scripts?: string;
  };
  seo?: {
    title_suffix: string;
    keywords: string;
    description: string;
  };
  footer?: {
    copyright: string;
    icp_number?: string;
    footer_text: string;
    footer_scripts?: string;
  };
  friend_links?: {
    name: string;
    url: string;
    sort: number;
  }[];
  quick_links?: {
    group_name: string;
    links: {
      _id?: string | { $oid?: string };
      name: string;
      url: string;
      sort: number;
    }[];
  }[];
  nav_items?: SiteNavItem[];
  app_seo?: {
    app_title_template: string;
    app_description_template: string;
  };
  static_pages?: {
    about?: StaticPageConfig;
    contact?: StaticPageConfig;
    privacy_policy?: StaticPageConfig;
    terms?: StaticPageConfig;
  };
  community?: {
    post_enabled?: boolean;
    auto_publish?: boolean;
    max_images?: number;
    max_image_bytes?: number;
    max_content_chars?: number;
    rules?: string[];
    rules_markdown?: string;
  };
  is_active?: boolean;
  is_maintenance?: boolean;
}

// User & Auth Types
export interface User {
  _id: string;
  username: string;
  email: string;
  name?: string;
  avatar?: string;
  isActive: boolean;
  roles: (string | { name: string; code?: string; [key: string]: any })[];
  loginCount?: number;
  lastLoginTime?: string;
  lastLoginIp?: string;
  lastLoginCity?: string;
  lastLoginDeviceId?: string;
  lastLoginDeviceName?: string;
  lastLoginUserAgent?: string;
  loginIpHistory?: string[];
  loginDeviceIds?: string[];
  created_at?: string;
  updated_at?: string;
  gender?: string;
  signature?: string;
  birthday?: string;
  country?: string;
  province?: string;
  city?: string;
  isVerified?: boolean;
}

export interface AuthData {
  user: User;
  token: string;
}

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}
