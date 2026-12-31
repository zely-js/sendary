import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import react from '@vitejs/plugin-react';
import { build, createServer } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

import { sendary } from '~/index';

describe('sendary framework-mode enhancements', () => {
  const originalCwd = process.cwd();
  const tempDirs: string[] = [];

  afterEach(async () => {
    process.chdir(originalCwd);
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  });

  async function makeTempDir(prefix: string) {
    const dir = await mkdtemp(join(originalCwd, prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('builds with zero-config virtual index.html and custom html template', async () => {
    const appDir = await makeTempDir('.sendary-fw-html-');
    await mkdir(join(appDir, 'pages'), { recursive: true });
    await writeFile(
      join(appDir, 'package.json'),
      JSON.stringify({ name: 'fw-html-test', private: true, type: 'module' }),
    );
    await writeFile(
      join(appDir, 'pages', 'index.tsx'),
      `export default function Home() {
  return <main><h1>Virtual HTML Works</h1></main>;
}
`,
    );

    process.chdir(appDir);

    await build({
      root: appDir,
      logLevel: 'silent',
      plugins: [
        react(),
        sendary({
          html: `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="x-framework" content="custom" />
    %head%
  </head>
  <body>%body%</body>
</html>`,
        }),
      ],
    });

    const htmlPath = join(appDir, 'dist', 'index.html');
    expect(existsSync(htmlPath)).toBe(true);
    const html = readFileSync(htmlPath, 'utf-8');
    expect(html).toContain('Virtual HTML Works');
    expect(html).toContain('lang="ko"');
    expect(html).toContain('name="x-framework" content="custom"');
  });

  it('serves virtual index.html in dev mode when index.html is absent', async () => {
    const appDir = await makeTempDir('.sendary-fw-dev-');
    await mkdir(join(appDir, 'pages'), { recursive: true });
    await writeFile(
      join(appDir, 'package.json'),
      JSON.stringify({ name: 'fw-dev-test', private: true, type: 'module' }),
    );
    await writeFile(
      join(appDir, 'pages', 'index.tsx'),
      `export default function Home() {
  return <main>Dev Virtual HTML</main>;
}
`,
    );

    process.chdir(appDir);

    const server = await createServer({
      root: appDir,
      logLevel: 'silent',
      server: { middlewareMode: true, hmr: false },
      plugins: [
        react(),
        sendary({
          html: `<!doctype html><html><head><meta name="x-dev" content="yes" /></head><body>%body%</body></html>`,
        }),
      ],
    });

    try {
      const response = await new Promise<{
        statusCode: number;
        headers: Record<string, any>;
        body: string;
      }>((resolveRes, rejectRes) => {
        const headers: Record<string, any> = {};
        const req: any = {
          method: 'GET',
          url: '/docs/intro',
          headers: { accept: 'text/html', host: 'localhost' },
          socket: {},
        };
        const res: any = {
          statusCode: 200,
          setHeader(name: string, value: any) {
            headers[name.toLowerCase()] = value;
          },
          getHeader(name: string) {
            return headers[name.toLowerCase()];
          },
          end(chunk?: any) {
            resolveRes({
              statusCode: this.statusCode,
              headers,
              body: chunk ? String(chunk) : '',
            });
          },
        };
        server.middlewares.handle(req, res, (err: any) => {
          if (err) rejectRes(err);
          else resolveRes({ statusCode: 404, headers, body: '' });
        });
      });

      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('name="x-dev" content="yes"');
      expect(response.body).toContain('/.sendary/client.js');
      expect(response.body).toContain('<div id="_app"></div>');
    } finally {
      await server.close();
    }
  });

  it('supports layered external pagesDir overrides and extra esbuild plugins/externals', async () => {
    const basePkgDir = await makeTempDir('.sendary-fw-base-');
    const appDir = await makeTempDir('.sendary-fw-app-');

    await mkdir(join(basePkgDir, 'pages'), { recursive: true });
    await writeFile(
      join(basePkgDir, 'pages', 'index.tsx'),
      `export default function BaseHome() {
  return <main>Base Home</main>;
}
`,
    );
    await writeFile(
      join(basePkgDir, 'pages', 'docs.tsx'),
      `import { magicValue } from 'virtual:fw-magic';
export default function Docs() {
  return <article>Docs:{magicValue}</article>;
}
`,
    );

    await mkdir(join(appDir, 'pages'), { recursive: true });
    await writeFile(
      join(appDir, 'package.json'),
      JSON.stringify({ name: 'fw-layer-test', private: true, type: 'module' }),
    );
    await writeFile(
      join(appDir, 'pages', 'index.tsx'),
      `export default function OverrideHome() {
  return <main>Override Home</main>;
}
`,
    );
    await writeFile(
      join(appDir, 'pages', 'custom.tsx'),
      `export default function Custom() {
  return <main>Custom Route</main>;
}
`,
    );

    process.chdir(appDir);

    const magicEsbuildPlugin = {
      name: 'test-magic-esbuild',
      setup(esbuild: any) {
        esbuild.onResolve({ filter: /^virtual:fw-magic$/ }, () => ({
          path: 'virtual:fw-magic',
          namespace: 'test-magic',
        }));
        esbuild.onLoad({ filter: /.*/, namespace: 'test-magic' }, () => ({
          contents: 'export const magicValue = "OK";',
          loader: 'js',
        }));
      },
    };

    const magicVitePlugin = {
      name: 'test-magic-vite',
      resolveId(id: string) {
        if (id === 'virtual:fw-magic') return '\0virtual:fw-magic';
      },
      load(id: string) {
        if (id === '\0virtual:fw-magic') return 'export const magicValue = "OK";';
      },
    };

    await build({
      root: appDir,
      logLevel: 'silent',
      plugins: [
        magicVitePlugin,
        react(),
        sendary({
          pagesDir: [join(basePkgDir, 'pages'), join(appDir, 'pages')],
          compileOptions: {
            external: ['virtual:fw-magic'],
            esbuildPlugins: [magicEsbuildPlugin],
          },
        }),
      ],
    });

    const homeHtml = readFileSync(join(appDir, 'dist', 'index.html'), 'utf-8');
    const docsHtml = readFileSync(join(appDir, 'dist', 'docs', 'index.html'), 'utf-8');
    const customHtml = readFileSync(
      join(appDir, 'dist', 'custom', 'index.html'),
      'utf-8',
    );

    expect(homeHtml).toContain('Override Home');
    expect(homeHtml).not.toContain('Base Home');
    expect(docsHtml).toMatch(/Docs:(<!--\s*-->)?OK/);
    expect(customHtml).toContain('Custom Route');
  });
});
