import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  generateRobotsTxt,
  generateSitemapXml,
  withBase,
  writeSeoFiles,
} from '~/vite/builder/seo';
import { serverRendering } from '~/vite/builder/ssr';
import { Link } from '~/components/Link';
import React from 'react';

describe('base path, trailingSlash, sitemap.xml, and robots.txt (FEAT-03)', () => {
  it('prefixes assets and data links with Vite base path', () => {
    expect(withBase('/docs/', 'assets/app.js')).toBe('/docs/assets/app.js');
    expect(withBase('/', '/assets/app.js')).toBe('/assets/app.js');

    const html = serverRendering(
      () => React.createElement(Link, { href: '/about', preload: true }, 'About'),
      {
        Layout: ({ children }: any) => children,
        props: { props: {} },
        template: '<html><head></head><body><div id="_app"></div></body></html>',
        cssFiles: ['assets/style.css'],
        staticManifest: { '/': 'home123', '/about': 'about123' },
        path: '/',
        scripts: ['assets/app.js'],
        base: '/my-repo/',
      },
    );

    expect(html).toContain('href="/my-repo/assets/style.css"');
    expect(html).toContain('href="/my-repo/assets/app.js"');
    expect(html).toContain('href="/my-repo/data/about123.json"');
  });

  it('generates sitemap.xml and robots.txt respecting base, trailingSlash, and exclusions', async () => {
    const xml = generateSitemapXml(['/', '/about', '/secret', '/post/hello'], {
      site: 'https://example.com',
      base: '/blog/',
      trailingSlash: 'always',
      sitemap: { changefreq: 'weekly', priority: 0.8, exclude: ['/secret'] },
    });

    expect(xml).toContain('<loc>https://example.com/blog/</loc>');
    expect(xml).toContain('<loc>https://example.com/blog/about/</loc>');
    expect(xml).toContain('<loc>https://example.com/blog/post/hello/</loc>');
    expect(xml).not.toContain('/secret');
    expect(xml).toContain('<changefreq>weekly</changefreq>');
    expect(xml).toContain('<priority>0.8</priority>');

    const robots = generateRobotsTxt({
      site: 'https://example.com',
      base: '/blog/',
      robots: { disallow: ['/admin'] },
      hasSitemap: true,
    });
    expect(robots).toContain('Disallow: /admin');
    expect(robots).toContain('Sitemap: https://example.com/blog/sitemap.xml');

    const dir = await mkdtemp(join(tmpdir(), 'sendary-seo-'));
    try {
      await writeSeoFiles(dir, ['/', '/about'], {
        site: 'https://example.com',
        sitemap: true,
        robots: true,
      });
      expect(existsSync(join(dir, 'sitemap.xml'))).toBe(true);
      expect(existsSync(join(dir, 'robots.txt'))).toBe(true);
      expect(readFileSync(join(dir, 'sitemap.xml'), 'utf-8')).toContain(
        'https://example.com/about',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
