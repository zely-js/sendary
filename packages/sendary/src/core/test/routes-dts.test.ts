import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { generateRoutesDts, writeRoutesDts } from '~/core/routes-dts';

describe('auto-generated type-safe routes.d.ts (FEAT-08)', () => {
  it('generates typed route definitions for static, dynamic, catch-all, and grouped routes', () => {
    const dts = generateRoutesDts([
      '[layout]',
      '[layout]:/(marketing)',
      '[error]',
      '/index.tsx',
      '/(marketing)/pricing.tsx',
      '/post/[id].tsx',
      '/docs/[...slug].tsx',
      '/wiki/[[...slug]].tsx',
    ]);

    expect(dts).toContain('"/": Record<string, never>;');
    expect(dts).toContain('"/pricing": Record<string, never>;');
    expect(dts).toContain('"/post/[id]": { "id": string };');
    expect(dts).toContain('"/docs/[...slug]": { "slug": string[] };');
    expect(dts).toContain('"/wiki/[[...slug]]": { "slug"?: string[] };');
    expect(dts).not.toContain('[layout]');
    expect(dts).not.toContain('[error]');
  });

  it('writes routes.d.ts to the target directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sendary-routes-dts-'));
    try {
      const target = writeRoutesDts(dir, ['/index.tsx', '/blog/[slug].tsx']);
      expect(existsSync(target)).toBe(true);
      expect(readFileSync(target, 'utf-8')).toContain(
        '"/blog/[slug]": { "slug": string };',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
