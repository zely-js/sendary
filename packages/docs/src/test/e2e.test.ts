import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

import { sendaryDocs } from '../index';

describe('@sendary/docs E2E zero-config build', () => {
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

  it('builds home, docs, blog, search index, sitemap, llms.txt, and CSS with no index.html or pages/', async () => {
    const siteDir = await makeTempDir('.docs-e2e-site-');
    await mkdir(join(siteDir, 'docs', 'overview'), { recursive: true });
    await mkdir(join(siteDir, 'blog'), { recursive: true });

    await writeFile(
      join(siteDir, 'package.json'),
      JSON.stringify({ name: 'docs-e2e-site', private: true, type: 'module' }),
    );
    await writeFile(
      join(siteDir, 'docs', 'overview', 'intro.mdx'),
      `Welcome to the **zero-config** docs site.

## Quick Setup

Just create a config file.
`,
    );
    await writeFile(
      join(siteDir, 'blog', 'hello.mdx'),
      `---
title: Hello World
date: 2026-06-01
category: Release
description: First release note
---

Welcome to our blog!
`,
    );

    process.chdir(siteDir);

    const plugins = await sendaryDocs({
      root: siteDir,
      config: {
        name: 'Acme Docs',
        badge: 'beta',
        description: 'Docs built with @sendary/docs',
        url: 'https://acme.example.com',
        home: {
          heading: 'Acme Docs',
          description: 'Zero boilerplate documentation.',
          actions: [{ label: 'Read docs', href: '/docs/intro' }],
        },
        sections: [
          {
            title: 'docs',
            icon: 'book-open-line',
            target: 'intro',
            categories: [{ name: 'Overview', posts: [{ intro: 'Introduction' }] }],
          },
        ],
        blog: {
          enabled: true,
          title: 'Blog',
          description: 'Updates from Acme',
        },
      },
    });

    await build({
      root: siteDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [react(), ...plugins],
    });

    const outDir = join(siteDir, 'dist');
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'docs.html'))).toBe(true);
    expect(readFileSync(join(outDir, 'docs.html'), 'utf-8')).toContain('/docs/intro');
    expect(existsSync(join(outDir, 'docs', 'intro.html'))).toBe(true);
    expect(existsSync(join(outDir, 'blog', 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'blog', 'hello.html'))).toBe(true);
    expect(existsSync(join(outDir, 'search-index.json'))).toBe(true);
    expect(existsSync(join(outDir, 'sitemap.xml'))).toBe(true);
    expect(existsSync(join(outDir, 'llms.txt'))).toBe(true);

    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf-8');
    expect(homeHtml).toContain('Acme Docs');
    expect(homeHtml).toContain('Zero boilerplate documentation.');
    expect(homeHtml).toContain('.css');

    const docHtml = readFileSync(join(outDir, 'docs', 'intro.html'), 'utf-8');
    expect(docHtml).toContain('Introduction');
    expect(docHtml).toContain('Quick Setup');

    const blogHtml = readFileSync(join(outDir, 'blog', 'hello.html'), 'utf-8');
    expect(blogHtml).toContain('Hello World');
    expect(blogHtml).toContain('Welcome to our blog!');

    const searchIndex = JSON.parse(
      readFileSync(join(outDir, 'search-index.json'), 'utf-8'),
    );
    expect(searchIndex.documents).toHaveLength(1);
    expect(searchIndex.documents[0].href).toBe('/docs/intro');

    const sitemap = readFileSync(join(outDir, 'sitemap.xml'), 'utf-8');
    expect(sitemap).toContain('https://acme.example.com/docs/intro');
    expect(sitemap).toContain('https://acme.example.com/blog/hello');

    const llms = readFileSync(join(outDir, 'llms.txt'), 'utf-8');
    expect(llms).toContain('# Acme Docs');
    expect(llms).toContain('https://acme.example.com/docs/intro');

    const assetsDir = join(outDir, 'assets');
    const cssFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.css'));
    expect(cssFiles.length).toBeGreaterThan(0);
  });

  it('omits blog routes when blog is disabled', async () => {
    const siteDir = await makeTempDir('.docs-e2e-noblog-');
    await mkdir(join(siteDir, 'docs', 'overview'), { recursive: true });
    await writeFile(
      join(siteDir, 'package.json'),
      JSON.stringify({ name: 'docs-e2e-noblog', private: true, type: 'module' }),
    );
    await writeFile(join(siteDir, 'docs', 'overview', 'intro.mdx'), 'Hello.');

    process.chdir(siteDir);

    const plugins = await sendaryDocs({
      root: siteDir,
      config: {
        name: 'NoBlog Docs',
        sections: [
          {
            title: 'docs',
            target: 'intro',
            categories: [{ name: 'Overview', posts: [{ intro: 'Intro' }] }],
          },
        ],
      },
    });

    await build({
      root: siteDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [react(), ...plugins],
    });

    const outDir = join(siteDir, 'dist');
    expect(existsSync(join(outDir, 'docs', 'intro.html'))).toBe(true);
    expect(existsSync(join(outDir, 'blog'))).toBe(false);
    expect(existsSync(join(outDir, 'sitemap.xml'))).toBe(false);
    expect(existsSync(join(outDir, 'llms.txt'))).toBe(true);
  });
});
