# GameVerse — agent domain notes

On-demand notes for work that needs them. `AGENTS.md` links here; this file is not auto-loaded.

## Ports and artifacts

- `pnpm dev` reads `.env` (PORT 9002) and writes `.next-dev`.
- `pnpm build`/`pnpm start` write `.next`; `scripts/next-runner.mjs` loads only `.env`, so a bare `pnpm start` listens on 9002 unless `PORT=3002` is exported. `ecosystem.prod.config.js` sets `PORT=3002`.
- `NEXT_PUBLIC_*` is inlined at build time from `.env.production`. Fix it before building; editing the server `.env` afterwards cannot repair a bundle.

## Build, lint, types

- `next.config.ts` sets `typescript.ignoreBuildErrors` and `eslint.ignoreDuringBuilds` to `false`: `pnpm build` fails on type errors and runs ESLint.
- `pnpm lint` (next lint, `.eslintrc.json`) exits 0 with warnings; warnings are the baseline, not a gate.
- `pnpm typecheck` is the fast type check.

## Domain rules

- Game display names: `resolveGameName(game, locale?)` from `src/lib/game-display-name.ts`. `game.name` is the Google Play original; `metadata.chs/cht/en` are operations-set names. Do not add direct `game.name` reads without checking existing exceptions.
- Default game SEO title: `{name}下载_{name}安卓版APK下载-{site_name}`; default description has no version/date. Manual SEO wins. Keep `tests/seo-template.test.mjs` in sync.
- `/app/[id]` desktop header: `sticky` stays on the wrapper (`sticky top-0 z-50 hidden lg:block`), not `<Header>`.
- Visual: `lucide-react` only; icons before text; no emoji/symbol icons. `tone-*` only for small areas; page/card/title neutral; detail page `--primary` exception. Cards `rounded-xl/2xl` + `border-border/60` + `shadow-sm`; no arbitrary radii, large shadows, or hover translate/scale.
- 首页视觉：专辑/信息流用无边框紧凑布局，用页面底色与间距分组，不套白卡边框/阴影/玻璃；桌面 Shelf 8 列×2 排（最多 16 个）、手机 4 列；其它页面卡片规则不变。
- Detail hero (`GameHeroArtwork.client.tsx`): blurred `bg-cover` base + sharp `object-contain`; do not switch the sharp layer to `object-cover`. Screenshot gallery: fixed row heights (160 mobile / 240 desktop), widths from ratio.
- Post detail: body images render in place; the lightbox is the only viewer; do not hide body images or add a duplicate gallery. The first heading matching the title is demoted (`demotedHeading`); keep it visibly weaker than `<h1>`.

## Verification

- `pnpm typecheck`
- `pnpm lint` (warnings only)
- `pnpm test:markdown` for markdown/community helpers
- `pnpm test:game-detail` for detail/download/updates surfaces
- `pnpm test:seo-runner` for SEO write/indexnow/deploy-fast boundaries
- `pnpm assert:build-env` after `pnpm build`
- `.husky/pre-push` runs typecheck, lint, and `test:markdown`. `--no-verify` skips it.
- No aggregate `pnpm test`; use the `test:*` script for the area. Tests importing `@/` or `src/` need the loader flags from that script.
- As of 2026-12-04, five checked-in test files have no `test:*` script: `deploy-fast-prune`, `game-detail-seo-boundary`, `game-detail-video`, `game-web-resource-contract`, `gameverse-revalidation`. Run them directly if you touch those paths; re-check with `jq '.scripts' package.json`.
