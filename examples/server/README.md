# `sendary/server` TSX Example

Minimal hybrid SSG + SSR example using real `.tsx` pages, `vite build`, and `sendary/server`.

- `pages/index.tsx` — Statically generated at build time (`getStaticProps`)
- `pages/users/[id].tsx` — Rendered on demand per request (`getServerSideProps`)
- `pages/_layout.tsx` — Shared TSX layout

## Run

From `examples/server` (make sure `packages/sendary/dist` is built from the repo root with `yarn build` first):

```bash
cd examples/server
../../node_modules/.bin/vite build
node server.mjs
```

Then open:

- `http://localhost:3000/` — Pre-rendered static home page from `dist/index.html`
- `http://localhost:3000/users/alice?tab=posts` — Dynamic TSX page rendered on demand
- `http://localhost:3000/users/legacy` — `302` redirect to `/users/alice`
- `http://localhost:3000/users/missing` — `404` response via `notFound()`
