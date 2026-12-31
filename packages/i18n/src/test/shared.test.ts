import { describe, expect, it } from 'vitest';

import {
  createTranslator,
  detectLocaleFromPath,
  formatMessage,
  getAlternateLinks,
  getSwitchLocalePath,
  localizePath,
  lookupMessage,
  resolveI18nConfig,
  stripLocaleFromPath,
} from '../shared';

describe('@sendary/i18n shared helpers', () => {
  const defaultConfig = resolveI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'ko', 'ja'],
    prefixDefaultLocale: false,
    exclude: ['/admin', /^\/api/],
    htmlLangs: { en: 'en', ko: 'ko-KR' },
    site: 'https://example.com',
  });

  const prefixedConfig = resolveI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'ko'],
    prefixDefaultLocale: true,
    site: 'https://example.com',
  });

  it('detects and strips locales from paths', () => {
    expect(detectLocaleFromPath('/', defaultConfig)).toBe('en');
    expect(detectLocaleFromPath('/about', defaultConfig)).toBe('en');
    expect(detectLocaleFromPath('/ko', defaultConfig)).toBe('ko');
    expect(detectLocaleFromPath('/ko/about?foo=1#top', defaultConfig)).toBe('ko');
    expect(detectLocaleFromPath('/ja/docs/intro', defaultConfig)).toBe('ja');

    expect(stripLocaleFromPath('/ko', defaultConfig)).toBe('/');
    expect(stripLocaleFromPath('/ko/', defaultConfig)).toBe('/');
    expect(stripLocaleFromPath('/ko/about?foo=1#top', defaultConfig)).toBe(
      '/about?foo=1#top',
    );
    expect(stripLocaleFromPath('/about', defaultConfig)).toBe('/about');
  });

  it('localizes paths with prefixDefaultLocale false and true', () => {
    expect(localizePath('/', 'en', defaultConfig)).toBe('/');
    expect(localizePath('/about', 'en', defaultConfig)).toBe('/about');
    expect(localizePath('/', 'ko', defaultConfig)).toBe('/ko');
    expect(localizePath('/about?a=1#sec', 'ko', defaultConfig)).toBe('/ko/about?a=1#sec');
    expect(localizePath('/ko/about', 'en', defaultConfig)).toBe('/about');
    expect(localizePath('/ko/about', 'ja', defaultConfig)).toBe('/ja/about');

    expect(localizePath('/', 'en', prefixedConfig)).toBe('/en');
    expect(localizePath('/about', 'en', prefixedConfig)).toBe('/en/about');
    expect(localizePath('/en/about', 'ko', prefixedConfig)).toBe('/ko/about');

    // External, hash, excluded, and static asset URLs stay unchanged
    expect(localizePath('https://google.com', 'ko', defaultConfig)).toBe(
      'https://google.com',
    );
    expect(localizePath('#section', 'ko', defaultConfig)).toBe('#section');
    expect(localizePath('/admin/settings', 'ko', defaultConfig)).toBe('/admin/settings');
    expect(localizePath('/api/health', 'ko', defaultConfig)).toBe('/api/health');
    expect(localizePath('/llms.txt', 'ko', defaultConfig)).toBe('/llms.txt');
    expect(localizePath('/sitemap.xml', 'ko', defaultConfig)).toBe('/sitemap.xml');
  });

  it('computes switch locale paths and alternate links', () => {
    expect(getSwitchLocalePath('/ko/post/hello?tab=1#top', 'en', defaultConfig)).toBe(
      '/post/hello?tab=1#top',
    );
    expect(getSwitchLocalePath('/post/hello', 'ko', defaultConfig)).toBe(
      '/ko/post/hello',
    );

    const alternates = getAlternateLinks('/ko/docs/intro', defaultConfig);
    expect(alternates).toEqual([
      { locale: 'en', hreflang: 'en', href: 'https://example.com/docs/intro' },
      { locale: 'ko', hreflang: 'ko-KR', href: 'https://example.com/ko/docs/intro' },
      { locale: 'ja', hreflang: 'ja', href: 'https://example.com/ja/docs/intro' },
      { locale: 'en', hreflang: 'x-default', href: 'https://example.com/docs/intro' },
    ]);
    expect(getAlternateLinks('/admin', defaultConfig)).toEqual([]);
  });

  it('looks up nested and flat messages, interpolates params, and falls back to defaultLocale', () => {
    const messages = {
      en: {
        home: { greeting: 'Hello, {name}!', onlyEn: 'English fallback' },
        'flat.key': 'Flat English',
      },
      ko: {
        home: { greeting: '안녕하세요, {name}!' },
      },
    };

    expect(lookupMessage(messages.en, 'home.greeting')).toBe('Hello, {name}!');
    expect(lookupMessage(messages.en, 'flat.key')).toBe('Flat English');
    expect(formatMessage('Hi {name} ({count})', { name: 'Sendary', count: 2 })).toBe(
      'Hi Sendary (2)',
    );

    const tKo = createTranslator(messages, 'ko', 'en', 'home');
    expect(tKo('greeting', { name: '센다리' })).toBe('안녕하세요, 센다리!');
    expect(tKo('onlyEn')).toBe('English fallback');
    expect(tKo('missing')).toBe('home.missing');
  });
});
