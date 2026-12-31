import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildSearchIndexPayload,
  defineConfig,
  resolveDocsConfig,
  serializeClientConfig,
} from '../index';
import { getBlogPostDetail, listBlogPosts } from '../server/blog-data';

describe('@sendary/docs config and data', () => {
  const originalCwd = process.cwd();
  const tempDirs: string[] = [];

  afterEach(async () => {
    process.chdir(originalCwd);
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function makeTempDir(prefix: string) {
    const dir = await mkdtemp(join(originalCwd, prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('normalizes legacy and object post entries and strips server-only fields for client', () => {
    const raw = defineConfig({
      name: 'Demo',
      url: 'https://demo.example.com/',
      sections: [
        {
          title: 'docs',
          target: 'intro',
          category: [
            {
              name: 'Guide',
              posts: [
                { intro: 'Introduction' },
                { slug: 'install', title: 'Installation' },
              ],
            },
          ],
        },
        {
          title: 'changelog',
          label: 'Changelog',
          target: 'latest',
          categories: [{ name: 'v1', posts: [{ latest: 'v1.0.0' }] }],
        },
      ],
      blog: {
        enabled: true,
        provider: {
          listPosts: () => [],
          getPost: () => ({
            post: null,
            content: null,
            previousPost: null,
            nextPost: null,
          }),
        },
      },
      mdx: {
        remarkPlugins: [() => {}],
      },
      home: {
        heading: 'Demo',
        readme: './README.md',
      },
    });

    const resolved = resolveDocsConfig(raw, '/tmp/demo');
    expect(resolved.url).toBe('https://demo.example.com');
    expect(resolved.sections[0].category[0].posts).toEqual([
      { slug: 'intro', title: 'Introduction' },
      { slug: 'install', title: 'Installation' },
    ]);
    expect(resolved.sections[0].label).toBe('Docs');
    expect(resolved.sections[1].label).toBe('Changelog');
    expect(resolved.sections[0].showInSwitcher).toBe(true);
    expect(resolved.sections[1].showInSwitcher).toBe(false);
    expect(resolved.nav).toEqual([{ type: 'link', title: 'Docs', href: '/docs/intro' }]);

    const clientCfg = serializeClientConfig(resolved);
    expect((clientCfg.blog as any).provider).toBeUndefined();
    expect((clientCfg.home as any).readme).toBeUndefined();
    expect((clientCfg as any).mdx).toBeUndefined();
    expect(clientCfg.title).toEqual({ default: 'Demo', template: '%s - Demo' });
  });

  it('loads and sorts local markdown blog posts with prev/next links', async () => {
    const dir = await makeTempDir('.docs-blog-test-');
    await mkdir(join(dir, 'blog'), { recursive: true });
    await writeFile(
      join(dir, 'blog', 'first.md'),
      `---
title: First Post
date: 2026-01-01
category: Release
description: Initial post
tags: [release, intro]
---

Hello from first post.
`,
    );
    await writeFile(
      join(dir, 'blog', 'pinned.mdx'),
      `---
title: Pinned Post
date: 2025-12-01
pinned: true
category: Engineering
description: Important announcement
---

Pinned content.
`,
    );

    const cfg = resolveDocsConfig(
      {
        name: 'Demo',
        sections: [],
        blog: true,
      },
      dir,
    );

    const posts = await listBlogPosts(cfg);
    expect(posts.map((p) => p.slug)).toEqual(['pinned', 'first']);
    expect(posts[1].tags).toEqual(['release', 'intro']);

    const detail = await getBlogPostDetail('first', cfg);
    expect(detail.post?.title).toBe('First Post');
    expect(detail.previousPost?.slug).toBe('pinned');
    expect(detail.nextPost).toBeNull();
    expect(detail.content).toContain('Hello from first post.');
  });

  it('builds BM25 search index payload for configured sections', async () => {
    const dir = await makeTempDir('.docs-search-test-');
    await mkdir(join(dir, 'docs', 'overview'), { recursive: true });
    await writeFile(
      join(dir, 'docs', 'overview', 'intro.mdx'),
      `Intro paragraph about static site generation.

## Getting Started

Run sendary-docs dev to start quickly.
`,
    );

    const cfg = resolveDocsConfig(
      {
        name: 'Demo',
        sections: [
          {
            title: 'docs',
            target: 'intro',
            categories: [{ name: 'Overview', posts: [{ intro: 'Introduction' }] }],
          },
        ],
      },
      dir,
    );

    const payload = buildSearchIndexPayload(cfg);
    expect(payload.documents).toHaveLength(1);
    expect(payload.documents[0]).toMatchObject({
      title: 'Introduction',
      href: '/docs/intro',
      category: 'Overview',
    });
    expect(payload.sections.some((s) => s.heading === 'Getting Started')).toBe(true);
    expect(payload.index.static).toBeDefined();
    expect(payload.index.started).toBeDefined();
  });
});
