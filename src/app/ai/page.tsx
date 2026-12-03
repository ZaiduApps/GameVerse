import type { Metadata } from 'next';

import AiSpaceView from '@/components/ai/AiSpaceView.client';

export const metadata: Metadata = {
  title: 'AI 空间',
  description: 'AI 空间正在建设中，敬请期待智能找游、版本变更雷达与社区攻略助手。',
  robots: {
    index: false,
    follow: true,
  },
};

export default function AiSpacePage() {
  return <AiSpaceView />;
}
