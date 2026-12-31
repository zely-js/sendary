import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { sendary } from 'sendary';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

import { sendaryI18n } from '../index';

describe('@sendary/i18n E2E build', () => {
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

  it('builds localized static HTML, hreflang tags, sitemap alternates, and passes locale to getStaticProps', async () => {
    const siteDir = await makeTempDir('.i18n-e2e-site-');
    await mkdir(join(siteDir, 'pages', 'post'), { recursive: true });
    await mkdir(join(siteDir, 'messages'), { recursive: true });

    await writeFile(
      join(siteDir, 'package.json'),
      JSON.stringify({ name: 'i18n-e2e-site', private: true, type: 'module' }),
    );
    await writeFile(
      join(siteDir, 'index.html'),
      `<!doctype html><html lang="en"><head><meta charset="UTF-8" /></head><body>%body%<script type="module" src="/.sendary/client.js"></script></body></html>`,
    );
    await writeFile(
      join(siteDir, 'messages', 'en.json'),
      JSON.stringify({ home: { title: 'Welcome Home', about: 'About' } }),
    );
    await writeFile(
      join(siteDir, 'messages', 'ko.json'),
      JSON.stringify({ home: { title: '환영합니다', about: '소개' } }),
    );

    await writeFile(
      join(siteDir, 'pages', 'index.tsx'),
      `import React from 'react';
import { LocaleLink, useTranslations } from '@sendary/i18n/client';

export async function getStaticProps({ locale }) {
  return { serverLocale: locale || 'unknown' };
}

export default function Home({ props }) {
  const t = useTranslations('home');
  return (
    <div>
      <h1>{t('title')}</h1>
      <span data-testid="locale">{props.serverLocale}</span>
      <LocaleLink href="/about">{t('about')}</LocaleLink>
    </div>
  );
}
`,
    );

    await writeFile(
      join(siteDir, 'pages', 'about.tsx'),
      `import React from 'react';
export async function getStaticProps({ locale }) {
  return { label: locale === 'ko' ? '소개 페이지' : 'About Page' };
}
export default function About({ props }) {
  return <main>{props.label}</main>;
}
`,
    );

    await writeFile(
      join(siteDir, 'pages', 'post', '[slug].tsx'),
      `import React from 'react';
export async function getStaticParams() {
  return [{ slug: 'hello' }];
}
export async function getStaticProps({ params, locale }) {
  return { text: locale + ':' + params.slug };
}
export default function Post({ props }) {
  return <article>{props.text}</article>;
}
`,
    );

    process.chdir(siteDir);

    await build({
      root: siteDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [
        react(),
        sendaryI18n({
          defaultLocale: 'en',
          locales: ['en', 'ko'],
          labels: { en: 'English', ko: '한국어' },
          messagesDir: 'messages',
          site: 'https://i18n.example.com',
        }),
        ...sendary({
          compileOptions: {
            ignoreSideEffects: false,
          },
        }),
      ],
    });

    const outDir = join(siteDir, 'dist');
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'ko', 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'about', 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'ko', 'about', 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'post', 'hello.html'))).toBe(true);
    expect(existsSync(join(outDir, 'ko', 'post', 'hello.html'))).toBe(true);
    expect(existsSync(join(outDir, 'sitemap.xml'))).toBe(true);

    const enHome = readFileSync(join(outDir, 'index.html'), 'utf-8');
    expect(enHome).toContain('<html lang="en"');
    expect(enHome).toContain('Welcome Home');
    expect(enHome).toContain('data-testid="locale">en</span>');
    expect(enHome).toContain('href="/about"');
    expect(enHome).toContain(
      '<link rel="alternate" hreflang="ko" href="https://i18n.example.com/ko" />',
    );
    expect(enHome).toContain('"/ko/index.tsx"');

    const koHome = readFileSync(join(outDir, 'ko', 'index.html'), 'utf-8');
    expect(koHome).toContain('<html lang="ko"');
    expect(koHome).toContain('환영합니다');
    expect(koHome).toContain('data-testid="locale">ko</span>');
    expect(koHome).toContain('href="/ko/about"');
    expect(koHome).toContain(
      '<link rel="alternate" hreflang="x-default" href="https://i18n.example.com/" />',
    );

    const koAbout = readFileSync(join(outDir, 'ko', 'about', 'index.html'), 'utf-8');
    expect(koAbout).toContain('소개 페이지');

    const koPost = readFileSync(join(outDir, 'ko', 'post', 'hello.html'), 'utf-8');
    expect(koPost).toContain('ko:hello');

    const sitemap = readFileSync(join(outDir, 'sitemap.xml'), 'utf-8');
    expect(sitemap).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(sitemap).toContain(
      '<xhtml:link rel="alternate" hreflang="ko" href="https://i18n.example.com/ko/about" />',
    );
  });
});
