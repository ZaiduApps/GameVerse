import type { Metadata } from 'next';

import CommunityTopicsPageView from './CommunityTopicsPageView';
import { getCommunityTopics, type CommunityTopicItem } from '@/lib/community-api';
import { isNoiseCommunityTopic } from '@/lib/community-ranking';
import {
  buildCommunityTopicsJsonLdGraph,
  buildCommunityTopicsMetadata,
  clampTopicPage,
  normalizeTopicSort,
  normalizeTopicTab,
  normalizeTopicTypeFilter,
  resolveCommunityTopicsCanonicalPath,
  serializeTopicsJsonLd,
  TOPICS_LIST_PAGE_SIZE,
  TOPICS_OVERVIEW_HOT_SIZE,
  TOPICS_OVERVIEW_NEW_SIZE,
  type TopicPageResult,
  type TopicSection,
} from '@/lib/community-topics-page';
import { getPublicSiteConfig } from '@/lib/site-config';

type TopicPageSearchParams = {
  q?: string;
  sort?: string;
  tab?: string;
  type?: string;
  page?: string;
  hotPage?: string;
  officialPage?: string;
  newPage?: string;
};

const EMPTY_RESULT: TopicPageResult = {
  list: [],
  total: 0,
  page: 1,
  pageSize: TOPICS_LIST_PAGE_SIZE,
};

function buildCleanQuickLinks(topics: CommunityTopicItem[]): CommunityTopicItem[] {
  const seen = new Set<string>();
  const result: CommunityTopicItem[] = [];
  for (const topic of topics) {
    if (isNoiseCommunityTopic(topic)) continue;
    const id = String(topic._id || topic.slug || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(topic);
    if (result.length >= 5) break;
  }
  return result;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<TopicPageSearchParams>;
}): Promise<Metadata> {
  const [config, params] = await Promise.all([getPublicSiteConfig(300), searchParams]);
  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';
  const shareImage = String(config?.basic?.share_image || '').trim();
  const q = String(params?.q || '').trim();
  const tab = normalizeTopicTab(params?.tab);
  const typeFilter = normalizeTopicTypeFilter(params?.type);
  const page = clampTopicPage(params?.page);
  const hotPage = clampTopicPage(params?.hotPage);
  const officialPage = clampTopicPage(params?.officialPage);
  const newPage = clampTopicPage(params?.newPage);

  const hotSummary = await getCommunityTopics({ page: 1, pageSize: 8, sort: 'hot' });

  return buildCommunityTopicsMetadata({
    siteName,
    shareImage,
    q,
    tab,
    typeFilter,
    page,
    hotPage,
    officialPage,
    newPage,
    hotTopics: hotSummary.list,
  });
}

export default async function CommunityTopicsPage({
  searchParams,
}: {
  searchParams: Promise<TopicPageSearchParams>;
}) {
  const [config, params] = await Promise.all([getPublicSiteConfig(300), searchParams]);
  const siteName = String(config?.basic?.site_name || 'APKScc').trim() || 'APKScc';
  const q = String(params?.q || '').trim();
  const sort = normalizeTopicSort(params?.sort);
  const tab = normalizeTopicTab(params?.tab);
  const typeFilter = normalizeTopicTypeFilter(params?.type);
  const page = clampTopicPage(params?.page);
  const hotPage = clampTopicPage(params?.hotPage);
  const officialPage = clampTopicPage(params?.officialPage);
  const newPage = clampTopicPage(params?.newPage);

  let searchResult: TopicPageResult | null = null;
  let activeTabResult: TopicPageResult | null = null;
  let hotResult: TopicPageResult = EMPTY_RESULT;
  let officialResult: TopicPageResult = EMPTY_RESULT;
  let newResult: TopicPageResult = EMPTY_RESULT;
  let quickLinkSource: CommunityTopicItem[] = [];

  if (q) {
    const [searchData, hotQuickData, officialCountData, newCountData] = await Promise.all([
      getCommunityTopics({
        page,
        pageSize: TOPICS_LIST_PAGE_SIZE,
        sort,
        ...(typeFilter ? { type: typeFilter } : {}),
        q,
      }),
      getCommunityTopics({ page: 1, pageSize: 10, sort: 'hot' }),
      getCommunityTopics({ page: 1, pageSize: 1, sort: 'hot', isOfficial: true }),
      getCommunityTopics({ page: 1, pageSize: 1, sort: 'new' }),
    ]);
    searchResult = searchData;
    hotResult = hotQuickData;
    officialResult = officialCountData;
    newResult = newCountData;
    quickLinkSource = hotQuickData.list;
  } else if (tab !== 'all') {
    const [tabData, hotQuickData, officialCountData, newCountData] = await Promise.all([
      getCommunityTopics({
        page,
        pageSize: TOPICS_LIST_PAGE_SIZE,
        sort: tab === 'new' ? 'new' : 'hot',
        ...(tab === 'official' ? { isOfficial: true } : {}),
        ...(typeFilter ? { type: typeFilter } : {}),
      }),
      tab === 'hot' && !typeFilter
        ? Promise.resolve(null)
        : getCommunityTopics({ page: 1, pageSize: 10, sort: 'hot' }),
      tab === 'official' && !typeFilter
        ? Promise.resolve(null)
        : getCommunityTopics({ page: 1, pageSize: 1, sort: 'hot', isOfficial: true }),
      tab === 'new' && !typeFilter
        ? Promise.resolve(null)
        : getCommunityTopics({ page: 1, pageSize: 1, sort: 'new' }),
    ]);

    activeTabResult = tabData;
    hotResult = hotQuickData || tabData;
    officialResult = officialCountData || tabData;
    newResult = newCountData || tabData;
    quickLinkSource = (hotQuickData || tabData).list;
  } else {
    const [hotData, officialData, newData] = await Promise.all([
      getCommunityTopics({
        page: hotPage,
        pageSize: TOPICS_OVERVIEW_HOT_SIZE,
        sort: 'hot',
        ...(typeFilter ? { type: typeFilter } : {}),
      }),
      getCommunityTopics({
        page: officialPage,
        pageSize: 8,
        sort: 'hot',
        isOfficial: true,
      }),
      getCommunityTopics({
        page: newPage,
        pageSize: TOPICS_OVERVIEW_NEW_SIZE,
        sort: 'new',
        ...(typeFilter ? { type: typeFilter } : {}),
      }),
    ]);

    hotResult = hotData;
    officialResult = officialData;
    newResult = newData;
    quickLinkSource = hotData.list;
  }

  const sections: TopicSection[] = [
    {
      id: 'hot',
      title: '热门话题',
      description: '热度最高的社区专题',
      icon: 'hot',
      result: hotResult,
      pageParam: 'hotPage',
    },
    {
      id: 'official',
      title: '官方版块',
      description: '官方维护的讨论专题',
      icon: 'official',
      result: officialResult,
      pageParam: 'officialPage',
    },
    {
      id: 'new',
      title: '最新话题',
      description: '最近创建的社区专题',
      icon: 'new',
      result: newResult,
      pageParam: 'newPage',
    },
  ];

  const hotQuickLinks = buildCleanQuickLinks(quickLinkSource);

  const structuredTopics =
    q && searchResult
      ? searchResult.list
      : tab !== 'all' && activeTabResult
        ? activeTabResult.list
        : sections.flatMap((section) => section.result.list);

  const canonicalPath = resolveCommunityTopicsCanonicalPath({
    q,
    tab,
    typeFilter,
    page,
    hotPage,
    officialPage,
    newPage,
  });

  const { breadcrumbJsonLd, collectionJsonLd, itemListJsonLd } =
    buildCommunityTopicsJsonLdGraph({
      siteName,
      canonicalPath,
      q,
      tab,
      page:
        tab === 'all'
          ? Math.max(hotPage, officialPage, newPage)
          : page,
      topics: structuredTopics,
    });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeTopicsJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeTopicsJsonLd(collectionJsonLd) }}
      />
      {itemListJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeTopicsJsonLd(itemListJsonLd) }}
        />
      ) : null}
      <CommunityTopicsPageView
        q={q}
        sort={sort}
        tab={tab}
        typeFilter={typeFilter}
        page={page}
        searchResult={searchResult}
        activeTabResult={activeTabResult}
        sections={sections}
        hotQuickLinks={hotQuickLinks}
      />
    </>
  );
}
