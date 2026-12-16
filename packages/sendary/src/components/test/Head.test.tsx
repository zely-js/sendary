import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Head } from '../Head';

describe('<Head /> (IMP-05)', () => {
  it('serializes head tags during SSR without react-dom/server', () => {
    (global as any).__SENDARY_SSR_DATA__ = {
      pathname: '/',
      params: {},
      preload: [],
      head: [],
    };

    try {
      renderToStaticMarkup(
        <Head>
          <title>My Site &amp; Docs</title>
          <meta name="description" content='Hello "World"' />
          <link rel="canonical" href="https://example.com/" />
        </Head>,
      );

      const entries = (global as any).__SENDARY_SSR_DATA__.head;
      expect(entries).toHaveLength(1);
      expect(entries[0].type).toBe('html');
      expect(entries[0].data).toContain(
        '<title data-ssr-head="" data-sendary-head-key="title">My Site &amp; Docs</title>',
      );
      expect(entries[0].data).toContain(
        '<meta data-ssr-head="" data-sendary-head-key="meta:name:description" name="description" content="Hello &quot;World&quot;">',
      );
      expect(entries[0].data).toContain(
        '<link data-ssr-head="" data-sendary-head-key="link:canonical" rel="canonical" href="https://example.com/">',
      );
    } finally {
      delete (global as any).__SENDARY_SSR_DATA__;
    }
  });

  it('does not import react-dom/server in Head.tsx or Island.browser.tsx', () => {
    const headSource = readFileSync(join(__dirname, '..', 'Head.tsx'), 'utf-8');
    const islandBrowserSource = readFileSync(
      join(__dirname, '..', 'Island.browser.tsx'),
      'utf-8',
    );

    expect(headSource).not.toMatch(/from\s+['"]react-dom\/server['"]/);
    expect(islandBrowserSource).not.toMatch(/from\s+['"]react-dom\/server['"]/);
  });
});
