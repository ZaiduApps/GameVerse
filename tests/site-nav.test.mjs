import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_SITE_NAV_ITEMS,
  isNavTreeActive,
  resolveSiteNavItems,
} from '../src/lib/site-nav.ts';

test('resolveSiteNavItems falls back to 7 default items with AI antigravity entry at end', () => {
  const fallback = resolveSiteNavItems([]);
  assert.equal(fallback.length, 7);
  assert.equal(fallback, DEFAULT_SITE_NAV_ITEMS);
  const aiItem = fallback[fallback.length - 1];
  assert.equal(aiItem.id, 'ai');
  assert.equal(aiItem.label, 'AI');
  assert.equal(aiItem.href, '/ai');
  assert.equal(aiItem.icon, 'antigravity');
  assert.equal(aiItem.variant, 'antigravity');
  assert.equal(aiItem.open_in_new_tab, true);
});

test('resolveSiteNavItems supports 4-level nesting, clamps > 5 levels, filters disabled and unsafe urls', () => {
  const resolved = resolveSiteNavItems([
    {
      id: 'hidden',
      label: '已隐藏',
      href: '/hidden',
      enabled: false,
    },
    {
      id: 'unsafe',
      label: '危险项',
      href: 'javascript:alert(1)',
    },
    {
      id: 'tools',
      label: '实用工具',
      children: [
        {
          id: 'l2',
          label: '二级',
          children: [
            {
              id: 'l3',
              label: '三级',
              children: [
                {
                  id: 'l4',
                  label: '四级',
                  href: '/tools/deep',
                  children: [
                    {
                      id: 'l5',
                      label: '五级',
                      href: '/tools/five',
                      children: [
                        {
                          id: 'l6',
                          label: '六级被截断',
                          href: '/tools/six',
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ]);

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].id, 'tools');
  const level4 = resolved[0].children?.[0].children?.[0].children?.[0];
  assert.equal(level4?.id, 'l4');
  assert.equal(level4?.children?.[0].id, 'l5');
  assert.equal(level4?.children?.[0].children, undefined);

  assert.equal(isNavTreeActive(resolved[0], '/tools/deep'), true);
  assert.equal(isNavTreeActive(resolved[0], '/community'), false);
});

test('HeaderNav and globals.css include antigravity glow pill, viewport flip, and noopener noreferrer', () => {
  const headerNavSource = readFileSync(
    new URL('../src/components/layout/HeaderNav.tsx', import.meta.url),
    'utf8',
  );
  const globalsCss = readFileSync(
    new URL('../src/app/globals.css', import.meta.url),
    'utf8',
  );

  assert.equal(headerNavSource.includes('nav-antigravity-pill'), true);
  assert.equal(headerNavSource.includes('getBoundingClientRect'), true);
  assert.equal(headerNavSource.includes('noopener noreferrer'), true);
  assert.equal(globalsCss.includes('.nav-antigravity-pill'), true);
  assert.equal(globalsCss.includes('@keyframes nav-antigravity-flow'), true);
});

test('/ai page renders AiSpaceView and AiParticleField supports canvas, rAF, and reduced-motion', () => {
  const aiPageSource = readFileSync(
    new URL('../src/app/ai/page.tsx', import.meta.url),
    'utf8',
  );
  const particleSource = readFileSync(
    new URL('../src/components/ai/AiParticleField.client.tsx', import.meta.url),
    'utf8',
  );

  assert.equal(aiPageSource.includes('AiSpaceView'), true);
  assert.equal(particleSource.includes('<canvas'), true);
  assert.equal(particleSource.includes('requestAnimationFrame'), true);
  assert.equal(particleSource.includes('prefers-reduced-motion'), true);
});
