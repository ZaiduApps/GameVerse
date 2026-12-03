'use client';

import Link from 'next/link';
import {
  Home,
  Library,
  Orbit,
  Pause,
  Play,
  Radar,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { useRef, useState } from 'react';

import AiParticleField from '@/components/ai/AiParticleField.client';
import { AntigravityIcon } from '@/components/layout/site-nav-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const CAPABILITY_CARDS = [
  {
    title: '智能找游引擎',
    status: '规划中',
    description: '描述玩法偏好、画风或设备配置，快速匹配高口碑安卓游戏与合适版本。',
    icon: Sparkles,
    toneBg: 'bg-tone-blue/10 text-tone-blue',
    badgeClass: 'border-tone-blue/30 text-tone-blue bg-tone-blue/10',
  },
  {
    title: '版本变更雷达',
    status: '研发中',
    description: '自动提炼更新日志、新活动亮点与安装包渠道差异，告别冗长公告。',
    icon: Radar,
    toneBg: 'bg-tone-green/10 text-tone-green',
    badgeClass: 'border-tone-green/30 text-tone-green bg-tone-green/10',
  },
  {
    title: '社区攻略助手',
    status: '待定',
    description: '聚合社区高赞攻略、开荒路线与常见问答，一键定位核心经验。',
    icon: Orbit,
    toneBg: 'bg-tone-violet/10 text-tone-violet',
    badgeClass: 'border-tone-violet/30 text-tone-violet bg-tone-violet/10',
  },
] as const;

const ROADMAP_STAGES = [
  {
    step: '01',
    title: '底层架构与索引',
    status: '进行中',
    progress: 68,
    barClass: 'bg-tone-blue',
  },
  {
    step: '02',
    title: '场景交互打磨',
    status: '筹备中',
    progress: 34,
    barClass: 'bg-tone-amber',
  },
  {
    step: '03',
    title: '公开体验上线',
    status: '待定',
    progress: 12,
    barClass: 'bg-tone-green',
  },
] as const;

export default function AiSpaceView() {
  const stageRef = useRef<HTMLElement | null>(null);
  const [pulseTick, setPulseTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [pointer, setPointer] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPointer({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      active: true,
    });
  };

  const handlePointerLeave = () => {
    setPointer((prev) => ({ ...prev, active: false }));
  };

  const handleStageClick = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('a, button')) return;
    setPulseTick((prev) => prev + 1);
  };

  return (
    <section
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleStageClick}
      className="relative isolate min-h-[calc(100vh-4rem)] overflow-hidden bg-background"
    >
      {/* 科技感点阵底纹 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-45 dark:opacity-35"
        style={{
          backgroundImage:
            'radial-gradient(hsl(var(--muted-foreground) / 0.24) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      {/* 反重力互动粒子场 */}
      <AiParticleField
        key={paused ? 'paused' : 'running'}
        pulseTick={pulseTick}
        paused={paused}
        pointer={pointer}
      />

      <div className="container relative z-10 mx-auto flex min-h-[calc(100vh-4rem)] flex-col justify-between px-4 py-6 sm:py-10">
        {/* 顶部 HUD 状态栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card/75 px-4 py-2.5 shadow-sm backdrop-blur-md">
          <div className="flex items-center gap-2.5 text-xs font-medium tracking-wide text-muted-foreground">
            <span
              className="h-2 w-2 rounded-full bg-tone-green motion-safe:animate-pulse"
              aria-hidden="true"
            />
            <span className="font-mono uppercase">ANTIGRAVITY FIELD · STANDBY</span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPulseTick((prev) => prev + 1)}
              className="h-8 rounded-xl border-border/60 bg-background/80 text-xs"
            >
              <Zap size={14} className="mr-1.5 text-tone-blue" aria-hidden="true" />
              释放脉冲
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setPaused((prev) => !prev)}
              className="h-8 rounded-xl text-xs text-muted-foreground hover:text-foreground"
            >
              {paused ? (
                <>
                  <Play size={14} className="mr-1.5" aria-hidden="true" />
                  继续粒子
                </>
              ) : (
                <>
                  <Pause size={14} className="mr-1.5" aria-hidden="true" />
                  暂停粒子
                </>
              )}
            </Button>
          </div>
        </div>

        {/* 中央 Hero 主视觉 */}
        <div className="mx-auto my-8 max-w-3xl text-center sm:my-12">
          <div className="inline-flex justify-center">
            <span className="nav-antigravity-pill">
              <span className="nav-antigravity-pill__inner px-3.5 py-1.5 text-xs font-semibold">
                <AntigravityIcon size={15} />
                <span>AI 空间 · 探索计划</span>
              </span>
            </span>
          </div>

          <h1 className="mt-6 text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
            下一代游戏 AI 空间，正在构建
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            面向玩家与社区的内容智能中枢正在调试中，目前为待定占位页面。移动指针可牵引反重力粒子场，点击空白处或「释放脉冲」可触发星环波动。
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Button asChild className="rounded-xl">
              <Link href="/app">
                <Library size={16} className="mr-1.5" aria-hidden="true" />
                前往游戏库
              </Link>
            </Button>
            <Button asChild variant="outline" className="rounded-xl bg-background/80">
              <Link href="/community">
                <Users size={16} className="mr-1.5" aria-hidden="true" />
                逛逛社区
              </Link>
            </Button>
            <Button asChild variant="ghost" className="rounded-xl">
              <Link href="/">
                <Home size={16} className="mr-1.5" aria-hidden="true" />
                返回首页
              </Link>
            </Button>
          </div>
        </div>

        {/* 底部待定模块与路线图 */}
        <div className="space-y-4 pb-2">
          <div className="grid gap-4 md:grid-cols-3">
            {CAPABILITY_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  className="rounded-2xl border border-border/60 bg-card/80 p-5 shadow-sm backdrop-blur-md transition-colors hover:border-primary/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${card.toneBg}`}
                    >
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <Badge
                      variant="outline"
                      className={`rounded-full text-xs font-medium ${card.badgeClass}`}
                    >
                      {card.status}
                    </Badge>
                  </div>
                  <h2 className="mt-3.5 text-base font-semibold text-foreground">
                    {card.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {card.description}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl border border-border/60 bg-card/80 p-5 shadow-sm backdrop-blur-md">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                AI 空间构建进度（待定功能预览）
              </div>
              <div className="text-xs text-muted-foreground">
                可在 Admin「站点设置 → 导航菜单」随时切换入口地址
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {ROADMAP_STAGES.map((stage) => (
                <div key={stage.step} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">
                      <span className="mr-1.5 font-mono text-muted-foreground">{stage.step}</span>
                      {stage.title}
                    </span>
                    <span className="text-muted-foreground">{stage.status}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${stage.barClass}`}
                      style={{ width: `${stage.progress}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
