# Sendary

SSG & Hybrid SSR Framework for React, built as a Vite plugin.

## Features

- **File-based Routing**: Automatic routes, dynamic `[param]`, catch-all `[...slug]`, route groups, and nested `_layout.tsx` / `_error.tsx`.
- **Hybrid SSG + SSR**: Pages are statically pre-rendered by default (`getStaticProps` or plain components). Export `getServerSideProps` (or `export const dynamic = true`) to render any route on demand.
- **Auto-generated Server & Adapters**: When SSR routes are present, `vite build` automatically emits `dist/server/entry.mjs` and a runtime entrypoint via `adapter` (`'node'`, `'cloudflare'`, `'vercel'`, `'netlify'`, `'none'`, or a custom generator). Pure SSG apps emit zero server files.
- **Fast Startup & Builds**: Powered by Vite, esbuild, and `oxc-parser`.
- **TypeScript First**: Full `.tsx` / `.jsx` support with typed helpers (`defineStaticProps`, `defineServerSideProps`, `InferStaticProps`, `InferServerSideProps`) and generated route types.

## Getting Started

- **Download Template**

Scaffold a new project with `create-sendary`:

```bash
yarn create sendary
```

- **Start Manually**

Sendary is provided as a Vite plugin. Install `sendary` and `@vitejs/plugin-react` to add it to an existing Vite project:

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { sendary } from 'sendary';

export default defineConfig({
  plugins: [
    react(),
    sendary({
      adapter: 'node', // 'node' | 'cloudflare' | 'vercel' | 'netlify' | 'none' | custom
    }),
  ],
});
```

## Playgrounds & Examples

- Hybrid SSG + SSR Playground: [`playgrounds/server`](./playgrounds/server)
- [Development Docs](https://zely.vercel.app) ([Code](https://github.com/do4ng/website))
- [Blog](https://do4ng.vercel.app) ([Code](https://github.com/do4ng/do4ng.github.io))

## LICENSE

MIT
