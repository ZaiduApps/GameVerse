# GameVerse

Next.js 15 client for apks.cc; backend is external.

- Game display names: use `resolveGameName(game, locale?)` from `src/lib/game-display-name.ts`; do not add direct `game.name` reads.
- On-demand domain notes (ports, build artifacts, SEO defaults, visual rules, verification): [docs/agents-domain.md](docs/agents-domain.md).
