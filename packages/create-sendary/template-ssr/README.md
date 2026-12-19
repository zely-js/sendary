# Sendary SSR App

A hybrid SSG + SSR app built with [Sendary](https://sendary.vercel.app) and React.

## Development

```bash
yarn dev
```

## Build & Start

```bash
yarn build
yarn start
```

`yarn build` emits static assets to `dist/` and the SSR server bundle to `dist/server/server.mjs`.

## Project structure

- `pages/index.tsx` — statically generated at build time (`getStaticProps`).
- `pages/live.tsx` — rendered on demand (`export const dynamic = true`).
- `pages/users/[id].tsx` — dynamic SSR route (`getServerSideProps`, `notFound`, `redirect`).
- `pages/_layout.tsx` — shared layout wrapper.
- `vite.config.ts` — registers the React and Sendary plugins.
