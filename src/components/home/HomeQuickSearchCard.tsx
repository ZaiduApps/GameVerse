'use client';

import dynamic from 'next/dynamic';
import { Search } from 'lucide-react';
import { useState } from 'react';

// 搜索弹层只在点开时加载，避免首页初始 chunk 带上整套搜索结果 UI。
const SearchOverlay = dynamic(() => import('@/components/layout/SearchOverlay'), { ssr: false });

export default function HomeQuickSearchCard() {
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(false);

  return (
    <>
      <section className="rounded-2xl bg-[#f5f6f7] p-4 dark:bg-[#111824] sm:p-5">
        <h3 className="text-base font-semibold text-[#2c2f30] dark:text-[#edf2fb]">快速探索</h3>
        <p className="mt-1 text-xs text-[#595c5d] dark:text-[#9ca6b8]">输入关键词，直达你感兴趣的内容</p>
        <button
          type="button"
          onClick={() => setSearchOverlayOpen(true)}
          className="mt-3 flex w-full items-center gap-2 rounded-full bg-[#e6e8ea] px-4 py-2.5 text-left dark:bg-[#223043]"
        >
          <Search className="h-4 w-4 shrink-0 text-[#757778] dark:text-[#9ca6b8]" />
          <span className="w-full bg-transparent text-sm text-[#2c2f30] dark:text-[#edf2fb]">搜索你感兴趣的二次元世界...</span>
        </button>
        <button
          type="button"
          onClick={() => setSearchOverlayOpen(true)}
          className="mt-3 inline-flex w-full items-center justify-center rounded-full bg-[#005e9f] py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#004a7e] dark:bg-[#2d8fd3] dark:hover:bg-[#1f74ac]"
        >
          探索游戏库
        </button>
      </section>

      <SearchOverlay isOpen={searchOverlayOpen} setIsOpen={setSearchOverlayOpen} />
    </>
  );
}
