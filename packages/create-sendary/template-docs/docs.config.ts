import { defineConfig } from '@sendary/docs';

export default defineConfig({
  name: 'My Docs',
  badge: 'docs',
  description: 'Fast documentation powered by @sendary/docs.',
  home: {
    heading: 'My Docs',
    description: 'Zero-config documentation built with Sendary.',
    command: 'yarn dev',
    actions: [
      { label: 'Get started', href: '/docs/getting-started' },
      { label: 'Blog', href: '/blog' },
    ],
  },
  sections: [
    {
      title: 'docs',
      label: 'Docs',
      icon: 'book-open-line',
      target: 'getting-started',
      categories: [
        {
          name: 'Overview',
          posts: [{ 'getting-started': 'Getting Started' }],
        },
        {
          name: 'Guide',
          posts: [{ 'writing-docs': 'Writing Docs' }],
        },
      ],
    },
  ],
  blog: {
    enabled: true,
    dir: 'blog',
    title: 'Blog',
    description: 'Updates and release notes.',
  },
});
