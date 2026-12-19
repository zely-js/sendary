# `@sendary/playground-server`

Hybrid SSG + SSR playground wired to the local `sendary` workspace package.

- `pages/index.tsx` — SSG with `getStaticProps`
- `pages/about.tsx` — Automatic static page (no data loader)
- `pages/users/[id].tsx` — On-demand SSR with `getServerSideProps`, `notFound()`, and `redirect()`
- `pages/live.tsx` — On-demand SSR opt-in via `export const dynamic = true`
- `pages/_layout.tsx` — Shared layout using `sendary/Link` for SPA navigation across SSG and SSR routes

## Run

From the repository root (ensure `packages/sendary/dist` is built first with `yarn build`):

```bash
# Development server (HMR + dev getStaticProps & getServerSideProps)
yarn workspace @sendary/playground-server dev

# Production build (emits static HTML/data + dist/server/entry.mjs + dist/server/server.mjs)
yarn workspace @sendary/playground-server build

# Start auto-generated Node server (static-first + SSR fallback)
yarn workspace @sendary/playground-server start
```

Then open:

- `http://localhost:3000/` — Pre-rendered static home page (`dist/index.html`)
- `http://localhost:3000/about` — Pre-rendered static page (`dist/about/index.html`)
- `http://localhost:3000/users/alice?tab=posts` — Dynamic SSR page rendered on demand
- `http://localhost:3000/live` — Dynamic SSR page via `export const dynamic = true`
- `http://localhost:3000/users/legacy` — `302` redirect to `/users/alice`
- `http://localhost:3000/users/missing` — `404` response via `notFound()`
