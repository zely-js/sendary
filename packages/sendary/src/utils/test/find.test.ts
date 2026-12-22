import { describe, it, expect } from 'vitest';
import { PageManifest } from '$sendary-manifest';

import { findPage } from '../find';

describe('findPage', () => {
  const manifest: PageManifest[] = [
    {
      path: '/blog/[slug]/index.tsx',
      regexp: /^\/blog\/([^/]+)$/,
      params: ['slug'],
      originalPath: '/blog/[slug]/index.tsx',
      buildPath: '',
      buildServerPath: '',
    },
    {
      path: '/about/index.tsx',
      regexp: /^\/about$/,
      params: [],
      originalPath: '/about/index.tsx',
      buildPath: '',
      buildServerPath: '',
    },
  ];

  it('should match static route', () => {
    const result = findPage('/about', manifest);
    expect(result?.path).toBe('/about/index.tsx');
  });

  it('should match dynamic route', () => {
    const result = findPage('/blog/hello-world', manifest);
    expect(result?.path).toBe('/blog/[slug]/index.tsx');
  });

  it('should return null for non-existing route', () => {
    const result = findPage('/contact', manifest);
    expect(result).toBeNull();
  });

  it('should prioritize static route over dynamic', () => {
    const customManifest: PageManifest[] = [
      {
        path: '/user/[id]/index.tsx',
        regexp: /^\/user\/([^/]+)$/,
        params: ['id'],
        originalPath: '/user/[id]/index.tsx',
        buildPath: '',
        buildServerPath: '',
      },
      {
        path: '/user/index.tsx',
        regexp: /^\/user$/,
        params: [],
        originalPath: '/user/index.tsx',
        buildPath: '',
        buildServerPath: '',
      },
    ];
    const result = findPage('/user', customManifest);
    expect(result?.path).toBe('/user/index.tsx');
  });

  it('ranks static > dynamic > catch-all > optional catch-all (FEAT-02)', () => {
    const routes: PageManifest[] = [
      {
        path: '/docs/[[...slug]].tsx',
        regexp: /^\/docs(?:\/(.*))?\/?$/,
        params: ['slug'],
        optionalCatchAllParams: ['slug'],
        originalPath: '/docs/[[...slug]].tsx',
        buildPath: '',
        buildServerPath: '',
      },
      {
        path: '/docs/[...slug].tsx',
        regexp: /^\/docs\/(.+)\/?$/,
        params: ['slug'],
        catchAllParams: ['slug'],
        originalPath: '/docs/[...slug].tsx',
        buildPath: '',
        buildServerPath: '',
      },
      {
        path: '/docs/[id].tsx',
        regexp: /^\/docs\/([^/]+)\/?$/,
        params: ['id'],
        originalPath: '/docs/[id].tsx',
        buildPath: '',
        buildServerPath: '',
      },
      {
        path: '/docs/intro.tsx',
        regexp: /^\/docs\/intro\/?$/,
        params: [],
        originalPath: '/docs/intro.tsx',
        buildPath: '',
        buildServerPath: '',
      },
    ];

    expect(findPage('/docs/intro', routes)?.path).toBe('/docs/intro.tsx');
    expect(findPage('/docs/getting-started', routes)?.path).toBe('/docs/[id].tsx');
    expect(findPage('/docs/guides/install', routes)?.path).toBe('/docs/[...slug].tsx');
    expect(findPage('/docs', routes)?.path).toBe('/docs/[[...slug]].tsx');
  });

  it('handles malformed percent-encoding without throwing and skips special layout keys', () => {
    const routes: PageManifest[] = [
      {
        path: '[layout]:/docs',
        regexp: /^\/docs$/,
        params: [],
        originalPath: '[layout]:/docs',
        buildPath: '',
        buildServerPath: '',
      },
      {
        path: '/docs/intro.tsx',
        regexp: /^\/docs\/intro\/?$/,
        params: [],
        originalPath: '/docs/intro.tsx',
        buildPath: '',
        buildServerPath: '',
      },
    ];

    expect(() => findPage('/%E0%A4%A', routes)).not.toThrow();
    expect(findPage('/%E0%A4%A', routes)).toBeNull();
    expect(findPage('/docs', routes)).toBeNull();
    expect(findPage('/docs/intro', routes)?.path).toBe('/docs/intro.tsx');
  });
});
