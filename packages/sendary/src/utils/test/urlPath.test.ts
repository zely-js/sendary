import { describe, it, expect } from 'vitest';
import { convertToRegex, resolveLayoutChain } from '../urlPath';
import { matchUrlToRoute } from '../params';
import { replaceParamsInRoute } from '~/vite/builder/shared';

describe('convertToRegex', () => {
  it('should match static route with or without trailing slash', () => {
    const { regex } = convertToRegex('/about/index.tsx');

    expect(regex.test('/about')).toBe(true);
    expect(regex.test('/about/')).toBe(true);
  });

  it('should match dynamic route with or without trailing slash', () => {
    const { regex, params } = convertToRegex('/blog/[slug]/index.tsx');

    expect(params).toEqual(['slug']);
    expect(regex.test('/blog/hello')).toBe(true);
    expect(regex.test('/blog/hello/')).toBe(true);
  });

  it('should match catch-all route with or without trailing slash', () => {
    const { regex, params } = convertToRegex('/docs/[...path].tsx');

    expect(params).toEqual(['path']);
    expect(regex.test('/docs/a/b/c')).toBe(true);
    expect(regex.test('/docs/a/b/c/')).toBe(true);
  });

  it('should not match unrelated paths', () => {
    const { regex } = convertToRegex('/about/index.tsx');

    expect(regex.test('/contact')).toBe(false);
    expect(regex.test('/blog/hello')).toBe(false);
  });

  it('escapes regex metacharacters in static path segments (IMP-04)', () => {
    const { regex } = convertToRegex('/v1.0/docs+faq.tsx');

    expect(regex.test('/v1.0/docs+faq')).toBe(true);
    expect(regex.test('/v1X0/docs+faq')).toBe(false);
    expect(regex.test('/v1.0/docsfaq')).toBe(false);
  });

  it('strips route group segments and resolves nested layout chains (FEAT-01)', () => {
    const { regex } = convertToRegex('/(marketing)/pricing.tsx');
    expect(regex.test('/pricing')).toBe(true);
    expect(regex.test('/(marketing)/pricing')).toBe(false);

    const allKeys = [
      '[layout]',
      '[layout]:/(marketing)',
      '[layout]:/(marketing)/docs',
      '/(marketing)/docs/intro.tsx',
    ];
    expect(resolveLayoutChain('/(marketing)/docs/intro.tsx', allKeys)).toEqual([
      '[layout]',
      '[layout]:/(marketing)',
      '[layout]:/(marketing)/docs',
    ]);
  });

  it('supports catch-all [...slug] and optional catch-all [[...slug]] routes (FEAT-02)', () => {
    const catchAll = convertToRegex('/docs/[...slug].tsx');
    expect(catchAll.catchAllParams).toEqual(['slug']);
    expect(catchAll.regex.test('/docs')).toBe(false);
    expect(catchAll.regex.test('/docs/guides/install')).toBe(true);
    expect(matchUrlToRoute('/docs/guides/install', catchAll)).toEqual({
      slug: ['guides', 'install'],
    });
    expect(
      replaceParamsInRoute('/docs/[...slug].tsx', { slug: ['guides', 'install'] }),
    ).toBe('/docs/guides/install');

    const optional = convertToRegex('/wiki/[[...slug]].tsx');
    expect(optional.optionalCatchAllParams).toEqual(['slug']);
    expect(optional.regex.test('/wiki')).toBe(true);
    expect(optional.regex.test('/wiki/')).toBe(true);
    expect(optional.regex.test('/wiki/a/b')).toBe(true);
    expect(matchUrlToRoute('/wiki', optional)).toEqual({ slug: [] });
    expect(matchUrlToRoute('/wiki/a/b', optional)).toEqual({ slug: ['a', 'b'] });
    expect(replaceParamsInRoute('/wiki/[[...slug]].tsx', { slug: [] })).toBe('/wiki');
    expect(replaceParamsInRoute('/wiki/[[...slug]].tsx', { slug: ['a', 'b'] })).toBe(
      '/wiki/a/b',
    );
  });
});
