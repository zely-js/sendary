import { describe, it, expect } from 'vitest';
import { convertToRegex, resolveLayoutChain } from '../urlPath';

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
});
