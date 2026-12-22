import { describe, expect, it } from 'vitest';

import * as components from '../../components';
import LinkDefault, { Link } from '../../Link';
import HeadDefault, { Head } from '../../Head';
import ImageDefault, { Image } from '../../Image';
import IslandDefault, { Island } from '../../Island';

describe('Component exports', () => {
  it('maintains backwards compatibility for sendary/components', () => {
    expect(components.Link).toBeDefined();
    expect(components.Head).toBeDefined();
    expect(components.Image).toBeDefined();
    expect(components.Island).toBeDefined();
  });

  it('exports Link separately with named and default export', () => {
    expect(Link).toBeDefined();
    expect(LinkDefault).toBe(Link);
  });

  it('exports Head separately with named and default export', () => {
    expect(Head).toBeDefined();
    expect(HeadDefault).toBe(Head);
  });

  it('exports Image separately with named and default export', () => {
    expect(Image).toBeDefined();
    expect(ImageDefault).toBe(Image);
  });

  it('exports Island separately with named and default export', () => {
    expect(Island).toBeDefined();
    expect(IslandDefault).toBe(Island);
  });

  it('exposes sendary/router in package.json exports and build.json', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf-8'),
    );
    const buildEntries: string[] = JSON.parse(
      readFileSync(join(__dirname, '..', '..', '..', 'build.json'), 'utf-8'),
    );
    expect(pkg.exports['./router']).toEqual({
      types: './dist/router.d.ts',
      require: './dist/router.js',
      import: './dist/router.mjs',
    });
    expect(buildEntries).toContain('src/router.ts');
  });
});
