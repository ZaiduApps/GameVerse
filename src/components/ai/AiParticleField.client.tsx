'use client';

import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

const ANTIGRAVITY_COLORS = ['#4285F4', '#EA4335', '#FBBC05', '#34A853'] as const;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  phase: number;
  speedY: number;
}

interface PulseWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

interface AiParticleFieldProps {
  pulseTick?: number;
  paused?: boolean;
  pointer?: { x: number; y: number; active: boolean };
  className?: string;
}

function createParticle(width: number, height: number, isDark: boolean): Particle {
  const isAccent = Math.random() < 0.42;
  const color = isAccent
    ? ANTIGRAVITY_COLORS[Math.floor(Math.random() * ANTIGRAVITY_COLORS.length)]!
    : isDark
      ? 'rgba(226, 232, 240, 0.85)'
      : 'rgba(51, 65, 85, 0.72)';

  return {
    x: Math.random() * Math.max(width, 1),
    y: Math.random() * Math.max(height, 1),
    vx: (Math.random() - 0.5) * 0.25,
    vy: -(0.18 + Math.random() * 0.42),
    radius: isAccent ? 1.8 + Math.random() * 2.1 : 1.1 + Math.random() * 1.4,
    color,
    alpha: isAccent ? 0.55 + Math.random() * 0.35 : 0.25 + Math.random() * 0.3,
    phase: Math.random() * Math.PI * 2,
    speedY: 0.18 + Math.random() * 0.42,
  };
}

export default function AiParticleField({
  pulseTick = 0,
  paused = false,
  pointer,
  className,
}: AiParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const pausedRef = useRef(paused);
  const wavesRef = useRef<PulseWave[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const isDarkRef = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (pointer) {
      pointerRef.current = pointer;
    }
  }, [pointer]);

  useEffect(() => {
    if (!pulseTick) return;
    const { width, height } = sizeRef.current;
    if (!width || !height) return;

    const originX = pointerRef.current.active ? pointerRef.current.x : width / 2;
    const originY = pointerRef.current.active ? pointerRef.current.y : height * 0.42;
    const color = ANTIGRAVITY_COLORS[pulseTick % ANTIGRAVITY_COLORS.length] || '#4285F4';

    wavesRef.current.push({
      x: originX,
      y: originY,
      radius: 12,
      maxRadius: Math.max(width, height) * 0.55,
      alpha: 0.72,
      color,
    });

    for (const p of particlesRef.current) {
      const dx = p.x - originX;
      const dy = p.y - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0 && dist < 280) {
        const impulse = ((280 - dist) / 280) * 1.9;
        p.vx += (dx / dist) * impulse;
        p.vy += (dy / dist) * impulse;
      }
    }
  }, [pulseTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rootEl = document.documentElement;
    isDarkRef.current = rootEl.classList.contains('dark');

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    let rafId = 0;
    let time = 0;

    const syncSizeAndParticles = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(Math.floor(rect.width), 1);
      const height = Math.max(Math.floor(rect.height), 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      sizeRef.current = { width, height };
      const targetCount = width < 768 ? 55 : 95;
      particlesRef.current = Array.from({ length: targetCount }, () =>
        createParticle(width, height, isDarkRef.current),
      );
    };

    const drawFrame = (stepMotion: boolean) => {
      const { width, height } = sizeRef.current;
      if (!width || !height) return;

      ctx.clearRect(0, 0, width, height);
      time += 0.016;

      const particles = particlesRef.current;
      const ptr = pointerRef.current;
      const isDark = isDarkRef.current;
      const lineRgb = isDark ? '148, 163, 184' : '100, 116, 139';

      if (stepMotion) {
        for (const p of particles) {
          const sway = Math.sin(time * 0.9 + p.phase) * 0.14;
          p.x += p.vx + sway;
          p.y += p.vy;

          // 阻尼回归抗重力上浮基线速度
          p.vx *= 0.97;
          p.vy = p.vy * 0.96 - p.speedY * 0.04;

          if (ptr.active) {
            const dx = p.x - ptr.x;
            const dy = p.y - ptr.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 1 && dist < 150) {
              const force = ((150 - dist) / 150) * 0.22;
              p.vx += (dx / dist) * force;
              p.vy += (dy / dist) * force;
            }
          }

          if (p.y < -12) p.y = height + 12;
          if (p.y > height + 12) p.y = -12;
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;
        }
      }

      // 粒子星座连线
      const linkDist = 120;
      ctx.lineWidth = 0.85;
      for (let i = 0; i < particles.length; i += 1) {
        const a = particles[i]!;
        for (let j = i + 1; j < particles.length; j += 1) {
          const b = particles[j]!;
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < linkDist) {
            const alpha = (1 - dist / linkDist) * (isDark ? 0.22 : 0.16);
            ctx.strokeStyle = `rgba(${lineRgb}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // 指针磁吸连线
      if (ptr.active) {
        const pointerDist = 165;
        ctx.lineWidth = 1;
        for (const p of particles) {
          const dist = Math.hypot(p.x - ptr.x, p.y - ptr.y);
          if (dist < pointerDist) {
            const alpha = (1 - dist / pointerDist) * (isDark ? 0.48 : 0.36);
            ctx.strokeStyle = `rgba(66, 133, 244, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(ptr.x, ptr.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
        }
      }

      // 粒子本体
      for (const p of particles) {
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 脉冲波纹
      if (wavesRef.current.length > 0) {
        const nextWaves: PulseWave[] = [];
        for (const wave of wavesRef.current) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, wave.alpha);
          ctx.strokeStyle = wave.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          if (stepMotion) {
            wave.radius += 6.2;
            wave.alpha -= 0.015;
          }
          if (wave.alpha > 0.02 && wave.radius < wave.maxRadius) {
            nextWaves.push(wave);
          }
        }
        wavesRef.current = nextWaves;
      }
    };

    const tick = () => {
      if (
        reducedMotion ||
        pausedRef.current ||
        document.visibilityState === 'hidden'
      ) {
        rafId = 0;
        return;
      }
      drawFrame(true);
      rafId = window.requestAnimationFrame(tick);
    };

    const startOrRenderStatic = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (reducedMotion || pausedRef.current || document.visibilityState === 'hidden') {
        drawFrame(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    syncSizeAndParticles();
    startOrRenderStatic();

    const resizeObserver = new ResizeObserver(() => {
      syncSizeAndParticles();
      drawFrame(false);
    });
    resizeObserver.observe(canvas);

    const themeObserver = new MutationObserver(() => {
      const nextDark = rootEl.classList.contains('dark');
      if (nextDark !== isDarkRef.current) {
        isDarkRef.current = nextDark;
        const { width, height } = sizeRef.current;
        particlesRef.current = particlesRef.current.map((p) => {
          if (ANTIGRAVITY_COLORS.includes(p.color as (typeof ANTIGRAVITY_COLORS)[number])) {
            return p;
          }
          return {
            ...p,
            color: nextDark
              ? 'rgba(226, 232, 240, 0.85)'
              : 'rgba(51, 65, 85, 0.72)',
            x: Math.min(p.x, Math.max(width, 1)),
            y: Math.min(p.y, Math.max(height, 1)),
          };
        });
        drawFrame(false);
      }
    });
    themeObserver.observe(rootEl, { attributes: true, attributeFilter: ['class'] });

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      startOrRenderStatic();
    };
    reducedMotionQuery.addEventListener('change', handleMotionChange);

    const handleVisibilityChange = () => {
      startOrRenderStatic();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      reducedMotionQuery.removeEventListener('change', handleMotionChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 h-full w-full', className)}
    />
  );
}
