# Sendary

Sendary is a SSR/SSG Framework for React

## Features

- **File-based Routing**: Generates routes based on file names.
- **Hybrid SSG + SPA + SSR**: Pages are statically pre-rendered by default, with opt-in static SPA shells (`export const renderMode = 'spa'`) and optional SSR (`getServerSideProps`).
- **Fast Startup & Builds**: Powered by Vite, esbuild, and `oxc-parser`.
- **TypeScript First**: Full `.tsx` / `.jsx` support with typed helpers.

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

- Hybrid SSG + SSR Playground: [`playgrounds/server`](https://github.com/zely-js/sendary/tree/main/playgrounds/server)
- [Development Docs](https://zely.vercel.app) ([Code](https://github.com/do4ng/website))
- [Blog](https://do4ng.vercel.app) ([Code](https://github.com/do4ng/do4ng.github.io))

## LICENSE

MIT
