import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { afterEach, describe, expect, it } from 'vitest';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';

import { compilePageBatch } from '~/compiler';
import { createVercelSpaRewrites, getSpaShellPath } from '~/ssr/adapters';
import { renderSpaShell } from '~/vite/builder/ssr';
import { sendary } from '~/vite';

describe('SPA renderMode', () => {
  const initialCwd = process.cwd();
  let directory: string | undefined;

  afterEach(async () => {
    process.chdir(initialCwd);
    if (directory) {
      await rm(directory, { recursive: true, force: true });
      directory = undefined;
    }
  });

  it('detects export const renderMode = "spa" in compiler and rejects conflicting exports', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-spa-compiler-'));
    const pagesDir = join(directory, 'pages');
    const outdir = join(directory, '.sendary');
    await mkdir(join(pagesDir, '[project]'), { recursive: true });

    const spaPage = join(pagesDir, '[project]', 'settings.tsx');
    const conflictPage = join(pagesDir, 'bad.tsx');

    await writeFile(
      spaPage,
      `export const renderMode = 'spa' as const;
export default function Settings() { return null; }`,
    );
    await writeFile(
      conflictPage,
      `export const renderMode = 'spa';
export function getStaticProps() { return { ok: true }; }
export default function Bad() { return null; }`,
    );

    process.chdir(directory);
    const compiled = await compilePageBatch([spaPage], { outdir });
    expect(compiled[spaPage].renderMode).toBe('spa');
    expect(readFileSync(compiled[spaPage].client, 'utf-8')).not.toContain('renderMode');

    await expect(compilePageBatch([conflictPage], { outdir })).rejects.toThrow(
      /renderMode = 'spa' cannot export/,
    );
  });

  it('computes safe static shell paths and Vercel SPA rewrites for dynamic routes only', () => {
    expect(getSpaShellPath('/[project]/settings')).toBe(
      '/_spa/__project__/settings.html',
    );
    expect(getSpaShellPath('/[project]/index.tsx')).toBe('/_spa/__project__.html');
    expect(getSpaShellPath('/docs/[...slug]')).toBe('/_spa/docs/__slug__.html');

    const rewrites = createVercelSpaRewrites([
      '/dashboard',
      '/[project]/settings',
      '/[project]',
    ]);
    expect(rewrites).toEqual([
      { source: '/:project/settings', destination: '/_spa/__project__/settings.html' },
      { source: '/:project', destination: '/_spa/__project__.html' },
    ]);
  });

  it('renders an empty #_app SPA shell with CSS, modulepreload, and spa marker', () => {
    const html = renderSpaShell({
      template:
        '<!doctype html><html><head><title>App</title></head><body><div id="_app"></div></body></html>',
      cssFiles: ['assets/app.css'],
      scripts: ['assets/settings.js'],
    });

    expect(html).toContain('<link rel="stylesheet" href="/assets/app.css" />');
    expect(html).toContain('<link rel="modulepreload" href="/assets/settings.js">');
    expect(html).toContain('{"spa":true}');
    expect(html).toContain('<div id="_app"></div>');
  });

  it('emits static SPA shell HTML without SSR server bundle in production build', async () => {
    directory = await mkdtemp(join(initialCwd, '.tmp-sendary-spa-build-'));
    const pagesDir = join(directory, 'pages');
    await mkdir(join(pagesDir, '[project]'), { recursive: true });

    await writeFile(
      join(directory, 'index.html'),
      `<!doctype html>
<html>
  <head><title>SPA Test</title></head>
  <body>
    <div id="_app"></div>
    <script type="module" src="$sendary-client"></script>
  </body>
</html>`,
    );
    await writeFile(
      join(pagesDir, 'index.tsx'),
      `export default function Home() { return <h1>Home</h1>; }`,
    );
    await writeFile(
      join(pagesDir, '[project]', 'settings.tsx'),
      `export const renderMode = 'spa';
export default function ProjectSettings() { return <h1>Settings</h1>; }`,
    );

    process.chdir(directory);
    let capturedSpaRoutes: string[] = [];
    let capturedSsrRoutes: string[] = [];

    await viteBuild({
      root: directory,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      plugins: [
        react(),
        ...sendary({
          onBuildEnd(ctx) {
            capturedSpaRoutes = ctx.spaRoutes ?? [];
            capturedSsrRoutes = ctx.ssrRoutes ?? [];
          },
        }),
      ],
    });

    const outDir = join(directory, 'dist');
    const spaShellFile = join(outDir, '_spa', '__project__', 'settings.html');

    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(existsSync(spaShellFile)).toBe(true);
    expect(existsSync(join(outDir, '[project]'))).toBe(false);
    expect(existsSync(join(outDir, 'server', 'entry.mjs'))).toBe(false);

    const spaHtml = readFileSync(spaShellFile, 'utf-8');
    expect(spaHtml).toContain('<div id="_app"></div>');
    expect(spaHtml).toContain('{"spa":true}');
    expect(capturedSpaRoutes).toEqual(['/[project]/settings.tsx']);
    expect(capturedSsrRoutes).toEqual([]);
  });
});
