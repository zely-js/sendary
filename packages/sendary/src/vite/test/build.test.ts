import { describe, it, expect, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import React from 'react';
import { Manifest } from 'vite';

import { collectCssFiles, parsePathname, serverRendering } from '~/vite/builder/ssr';
import { replaceParamsInRoute } from '~/vite/builder/shared';
import { normalizeRouteKey } from '~/utils/url';
import { Island } from '~/components/Island';
import { Link } from '~/components/Link';
import { DefaultError } from '~/client/components/_error';
import { createBuildSummary, sendaryBuild } from '~/vite/build';
import { sendary } from '~/vite';

// React dummy component for page
function DummyPage({ props }: { props?: any }) {
  return React.createElement(
    Island,
    null,
    React.createElement('div', null, `Hello ${props?.msg || 'World'}`),
  );
}

describe('serverRendering', () => {
  it('should inject css, modulepreload, and inline data without unused fetch preload', () => {
    const template = `<!DOCTYPE html><html><head><title>Test</title><script type="module" src="/assets/client.js"></script></head><body><div id="_app"></div></body></html>`;

    const html = serverRendering(DummyPage, {
      Layout: ({ children }: any) =>
        React.createElement('div', { id: 'layout' }, children),
      props: { props: { msg: 'SSR' } },
      template,
      cssFiles: ['style.css'],
      staticManifest: { '/index': 'initial-page-data' },
      path: '/index',
      scripts: ['client.js'],
    });

    expect(html).toContain('<link rel="stylesheet" href="/style.css" />');
    expect(html).toContain('<link rel="modulepreload" href="/client.js">');
    expect(html).toContain('id="__SENDARY_DATA__"');
    expect(html).not.toContain('rel="preload" href="/data/initial-page-data.json"');
  });

  it('should emit crossorigin prefetch link for <Link preload>', () => {
    function PageWithLink() {
      return React.createElement(Link, { href: '/about', preload: true }, 'About');
    }

    const html = serverRendering(PageWithLink, {
      Layout: ({ children }: any) => children,
      props: {},
      template: '<html><head></head><body><div id="_app"></div></body></html>',
      cssFiles: [],
      staticManifest: { '/': 'home-data', '/about': 'about-data' },
      path: '/',
      scripts: [],
    });

    expect(html).toContain(
      '<link rel="prefetch" href="/data/about-data.json" as="fetch" crossorigin="anonymous" />',
    );
  });

  it('does not log while rendering the generated 404 document', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    serverRendering(DefaultError, {
      Layout: ({ children }: any) => children,
      props: {},
      template: '<html><head></head><body><div id="_app"></div></body></html>',
      cssFiles: [],
      staticManifest: {},
      path: '/404',
      scripts: [],
    });

    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('inlines XSS-safe current page props in __SENDARY_DATA__ without embedding __STATIC_MANIFEST__ (PERF-02)', () => {
    const html = serverRendering(DummyPage, {
      Layout: ({ children }: any) => children,
      props: { props: { msg: '</script><script>alert(1)</script>' } },
      template: '<html><head></head><body><div id="_app"></div></body></html>',
      cssFiles: [],
      staticManifest: { '/': 'home', '/other': 'other' },
      path: '/',
      scripts: [],
    });

    expect(html).toContain('id="__SENDARY_DATA__"');
    expect(html).not.toContain('id="__STATIC_MANIFEST__"');
    expect(html).toContain('\\u003c/script\\u003e');
    expect(html).not.toContain('</script><script>alert(1)</script>');
  });

  it("preserves literal $, $&, and $' sequences in SSR-rendered HTML", () => {
    function DollarPage() {
      return React.createElement('p', null, "Price: $$100 $& $' $`");
    }

    const html = serverRendering(DollarPage, {
      Layout: ({ children }: any) => children,
      props: { props: {} },
      template: '<html><head></head><body><div id="_app"></div></body></html>',
      cssFiles: [],
      staticManifest: {},
      path: '/',
      scripts: [],
    });

    expect(html).toContain('Price: $$100 $&amp; $&#x27; $`');
    expect(html.match(/<\/body>/g)).toHaveLength(1);
  });
});

describe('collectCssFiles', () => {
  it('should collect css dependencies recursively', () => {
    const manifest: Manifest = {
      'entry.js': {
        file: 'entry.js',
        css: ['entry.css'],
        imports: ['dep.js'],
      },
      'dep.js': {
        file: 'dep.js',
        css: ['dep.css'],
      },
    } as any;

    const css = collectCssFiles(manifest, 'entry.js');
    expect(css).toContain('entry.css');
    expect(css).toContain('dep.css');
  });
});

describe('parse pathname & route normalization (IMP-04)', () => {
  it('should parse pathname return consistent url', () => {
    expect(parsePathname('/')).toBe('/');
    expect(parsePathname('/a')).toBe('/a');
    expect(parsePathname('/a/')).toBe('/a');
  });

  it('prevents underscore collisions and preserves case in normalizeRouteKey', () => {
    expect(normalizeRouteKey('/foo_bar')).toBe('/foo_bar');
    expect(normalizeRouteKey('/foo/bar')).toBe('/foo/bar');
    expect(normalizeRouteKey('/foo_bar')).not.toBe(normalizeRouteKey('/foo/bar'));
    expect(normalizeRouteKey('/post/HelloWorld/')).toBe('/post/HelloWorld');
    expect(normalizeRouteKey('/')).toBe('/');
  });

  it('preserves dots inside dynamic params in replaceParamsInRoute', () => {
    expect(replaceParamsInRoute('/users/[id].tsx', { id: 'john.doe' })).toBe(
      '/users/john.doe',
    );
    expect(replaceParamsInRoute('/users/[id]/index.tsx', { id: 'v1.2.3' })).toBe(
      '/users/v1.2.3',
    );
  });
});

describe('createBuildSummary', () => {
  it('reports output categories and route data sizes', async () => {
    const outdir = await mkdtemp(join(tmpdir(), 'sendary-summary-'));

    try {
      await mkdir(join(outdir, 'data'));
      await mkdir(join(outdir, 'assets'));
      await writeFile(join(outdir, 'index.html'), '<html></html>');
      await writeFile(join(outdir, 'assets', 'app.js'), 'console.log(1)');
      await writeFile(join(outdir, 'assets', 'app.css'), 'body {}');
      await writeFile(join(outdir, 'data', 'home.json'), '{"title":"Home"}');

      const summary = createBuildSummary(outdir, {
        '/': 'home',
        '[layout]': null,
      });

      expect(summary).toContain('HTML');
      expect(summary).toContain('JavaScript');
      expect(summary).toContain('CSS');
      expect(summary).toContain('Static data (1 routes)');
      expect(summary).toContain('/');
      expect(summary).toContain('16 B');
    } finally {
      await rm(outdir, { recursive: true, force: true });
    }
  });
});

describe('config hooks with omitted config.build (IMP-01)', () => {
  it('does not throw when config.build is undefined during build', async () => {
    const originalCwd = process.cwd();
    const tempDir = await mkdtemp(join(tmpdir(), 'sendary-imp01-'));

    try {
      await mkdir(join(tempDir, 'pages'), { recursive: true });
      await writeFile(
        join(tempDir, 'package.json'),
        JSON.stringify({ name: 'test-app', private: true }),
      );
      await writeFile(
        join(tempDir, 'pages', 'index.tsx'),
        'export default function Home() { return null; }\n',
      );
      await writeFile(
        join(tempDir, 'index.html'),
        '<!DOCTYPE html><html><head></head><body>%body%</body></html>',
      );

      process.chdir(tempDir);

      const [mainPlugin] = sendary();
      const mainConfig: any = {};
      const mainConfigHook =
        typeof mainPlugin.config === 'function'
          ? mainPlugin.config
          : mainPlugin.config?.handler;
      await mainConfigHook?.call({} as any, mainConfig, {
        command: 'build',
        mode: 'production',
      });

      expect(mainConfig.resolve.alias['$sendary-pages']).toBe(
        join(process.cwd(), '.sendary', 'manifest.js'),
      );

      const buildPlugin = sendaryBuild();
      const buildConfig: any = {
        configFile: false,
        root: tempDir,
        server: { watch: null },
        optimizeDeps: { noDiscovery: true },
      };
      const buildConfigHook =
        typeof buildPlugin.config === 'function'
          ? buildPlugin.config
          : buildPlugin.config?.handler;
      await buildConfigHook?.call({} as any, buildConfig, {
        command: 'build',
        mode: 'production',
      });

      expect(buildConfig.build).toBeDefined();
      expect(buildConfig.build.manifest).toBe(true);
      expect(buildConfig.build.rollupOptions.input['index.html']).toBe('index.html');
    } finally {
      process.chdir(originalCwd);
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
