# AGENTS.md

Sendary is a Vite-plugin SSG framework for React, developed as a Yarn 1 workspaces repo.
There is no runnable app or dev server at the repo root; the framework is consumed by
external Vite apps.

## Philosophy (SSG-First)

- **SSG is the primary model**: Sendary's core purpose is generating fast, optimized static
  websites at build time. Prioritize static generation, build performance, output quality,
  routing, content/data workflows, SEO, asset optimization, and SSG developer experience.
- **SSR is an optional extension**: Server-side utilities (`sendary/server`,
  `getServerSideProps`) are opt-in extensions and must not drive core architecture, add
  unnecessary server complexity, or turn Sendary into a general-purpose full-stack
  framework.
- **Prefer build-time or client solutions**: Before introducing runtime or server-side
  abstractions, evaluate whether a capability can be solved cleanly at build time or on
  the client while keeping dependencies minimal.

## Layout

- `packages/sendary` — published core: Vite plugin, esbuild page compiler, client runtime,
  and the `sendary/components` / `sendary/client` entrypoints.
- `packages/create-sendary` — scaffold CLI plus a partial starter in `template/` (not a
  workspace app).
- `packages/tsconfig/tsconfig.base.json` — shared TS config; defines `~/*` →
  `packages/sendary/src/*`.
- No CI workflows exist; verification is local.

## Commands (from repo root)

- `yarn test --run` — one-shot tests. Plain `yarn test` starts Vitest in **watch mode**.
- `yarn vitest run <test-file> [-t "name"]` — single test file or case.
- `yarn tsc --noEmit -p packages/sendary/tsconfig.json` — typecheck per package.
  Do **not** use root `tsconfig.json`: it does not resolve `~/*` and reports false errors
  (and duplicate Vite types from `vitest.config.ts`).
- `yarn lint-fix` — mutating ESLint/Prettier pass. There is no check-only lint script;
  use `yarn eslint <paths>` to check.
- `yarn build` — runs `scripts/build.ts` via serpack, builds every entry listed in
  `packages/*/build.json` with esbuild, then emits `.d.ts` via Rollup. It deletes and
  recreates `packages/*/dist` first.
- Set `BUILD_SUMMARY=true` when running `vite build` in a consumer app to print Sendary's
  HTML/JS/CSS/data size summary.

## Architecture

- `sendary()` in `src/vite/index.ts` returns two Vite plugins: the dev/HMR plugin and
  `sendary:build` (`src/vite/build.ts`). Pages are always read from `<cwd>/pages` and written
  to `.sendary/` in dev or `build.outDir` in production.
- Page contract: a default export renders the page; named `getStaticProps(ctx)`,
  `getStaticParams()`, `getServerSideProps(ctx)`, `dynamic`, and `renderMode` are
  discovered by parsing source with `oxc-parser`. `_layout.tsx` maps to `[layout]` and
  `_error.tsx` to `[error]` (`src/core/routing.ts`). A dynamic page normally needs
  `getStaticParams` (SSG), `getServerSideProps`/`dynamic` (SSR), or
  `export const renderMode = 'spa'` (emits a static shell at `/_spa/<sanitized>.html`
  without SSR bundling, mounts with `createRoot`, and skips `/_sendary/data` fetches);
  without any of these, the non-params branch writes a route containing the literal
  `[param]` placeholder.
- Each page is built twice by esbuild (`src/compiler/index.ts`): a browser ESM client
  module exporting `_page`, and a Node ESM server module exporting the static functions.
  Intermediates land in `.sendary/intermediate`.
- `$sendary-manifest`, `$sendary-client`, `$sendary-router`, and `$sendary-pages` are Vite virtual
  modules resolved in `src/vite/index.ts`; `$sendary-pages` points at the generated
  `manifest.js`. Update `env.d.ts` when changing their contracts.
- The server implementation of `$sendary-router` is the string in
  `src/compiler/server-router.ts`. Keep it as source text: the compiler ships as one
  bundled file and cannot resolve a sibling module at runtime.
- Build flow: static props → `data/*.json`, SSR → HTML, then `.sendary` intermediates are
  deleted. Production hydration lives in `src/client/client.ts` and `src/client/router.ts`.

## Invariants and gotchas

- Production pages are pre-rendered to static HTML and hydrated in the browser with the
  client runtime and page bundles. Sendary does **not** strip client JavaScript or emit
  zero-JS static pages.
- `<Island>` is an optional deferred-hydration boundary: it renders children with
  `renderToStaticMarkup` on the server, skips hydrating that subtree during initial root
  hydration, and hydrates it in a separate root later (`visible`, `idle`, or `load`). It
  controls *when* a subtree hydrates, not which JavaScript is bundled or loaded.
- `process.cwd()` drives page discovery and output everywhere. Tests create temp dirs,
  `process.chdir()` into them, and must restore the original cwd in `afterEach`.
- Root Vitest uses `projects: ['packages/*/vitest.config.ts']` with `isolate: false` and
  `globals: true`. A new package needs its own `vitest.config.ts` to be picked up.
- Adding a public entrypoint requires updating `packages/<pkg>/build.json` (drives both
  esbuild and Rollup) plus the package's `exports`/`types`.
- The default layout file is literally `src/client/components/_layout..ts` (double dot);
  `_error.ts` is the default error component. Consumer `pages/_layout.tsx` and
  `pages/_error.tsx` override them.
- Build prints `import.meta` CJS warnings for the client/router entries; they are
  expected and do not fail the build.
- ESLint is Prettier-integrated (formatting issues fail lint) and enforces `node:`
  protocol imports. `@typescript-eslint/no-explicit-any` is disabled.

## Communication & Git workflow

- Always respond in English, regardless of the prompt language.
- After completing work such as adding a feature or fixing a bug, commit and push the
  changes to git.
- Write commit messages in concise semantic commit format (e.g., `feat: ...`, `fix: ...`),
  keeping them under 40 characters whenever possible.
- Always write commit messages in English, regardless of the prompt language.
- When a release is created (via `scripts/release.mjs` or a new `v*` tag), add a changelog
  entry summarizing all changes since the previous release tag to the sibling
  `sendary-docs` repo (`../sendary-docs/changelog/changelogs/<version-slug>.mdx` and
  `../sendary-docs/config.ts`), following the `release-changelog` skill
  (`.agents/skills/release-changelog/SKILL.md`).
