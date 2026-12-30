# @sendary/docs

VitePress-like documentation framework powered by [Sendary](https://sendary.vercel.app).

## Quick Start

Create a `docs.config.ts` and your markdown/MDX files:

```ts
import { defineConfig } from '@sendary/docs';

export default defineConfig({
  name: 'My Project',
  description: 'Fast documentation powered by Sendary.',
  sections: [
    {
      title: 'docs',
      icon: 'book-open-line',
      target: 'intro',
      categories: [
        {
          name: 'Overview',
          posts: [{ intro: 'Introduction' }],
        },
      ],
    },
  ],
});
```

Run the CLI without needing `vite.config.ts`, `index.html`, or `pages/`:

```bash
npx sendary-docs dev
npx sendary-docs build
npx sendary-docs preview
```
