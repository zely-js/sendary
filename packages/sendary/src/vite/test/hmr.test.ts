import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getIndexHtml, invalidateIndexHtmlCache } from '~/core/index.html';
import { sendary } from '../index';

describe('sendary dev HMR', () => {
  const initialCwd = process.cwd();
  let directory: string;

  afterEach(async () => {
    process.chdir(initialCwd);
    if (directory) {
      await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    }
  });

  it('triggers HMR update for pages importing a changed component', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-hmr-'));
    const pagesDirectory = join(directory, 'pages');
    const componentsDirectory = join(directory, 'components');
    const outdir = join(directory, '.sendary');

    await mkdir(pagesDirectory, { recursive: true });
    await mkdir(componentsDirectory, { recursive: true });

    const buttonFile = join(componentsDirectory, 'Button.tsx');
    const indexFile = join(pagesDirectory, 'index.tsx');

    await writeFile(buttonFile, 'export const Button = () => <div>Button V1</div>;');
    await writeFile(
      indexFile,
      "import { Button } from '../components/Button'; export default () => <Button />;",
    );

    process.chdir(directory);

    const [sendaryPlugin] = sendary({ compileOptions: { outdir } });

    const wsSend = vi.fn();
    const invalidateModule = vi.fn();

    const compiledIndexJs = join(outdir, 'client', 'index.js').replace(/\\/g, '/');

    const mockModule = {
      id: compiledIndexJs,
      file: compiledIndexJs,
      url: '/.sendary/client/index.js',
    };

    const server: any = {
      ws: { send: wsSend },
      moduleGraph: {
        getModuleById: vi.fn((id) => (id === mockModule.id ? mockModule : null)),
        getModuleByUrl: vi.fn(async () => null),
        getModulesByFile: vi.fn((file) =>
          file.replace(/\\/g, '/') === compiledIndexJs ? new Set([mockModule]) : null,
        ),
        invalidateModule,
        urlToModuleMap: new Map([[mockModule.url, mockModule]]),
        idToModuleMap: new Map([[mockModule.id, mockModule]]),
      },
    };

    const plugin = sendaryPlugin as any;
    if (plugin.configResolved) {
      plugin.configResolved({ logger: { info: vi.fn() } });
    }
    if (plugin.buildStart) {
      await plugin.buildStart();
    }
    if (plugin.load) {
      await plugin.load('\0$sendary-manifest');
    }

    // Update the dependency file (components/Button.tsx)
    await writeFile(buttonFile, 'export const Button = () => <div>Button V2</div>;');

    const result = await (sendaryPlugin.handleHotUpdate as any).call({} as any, {
      server,
      file: buttonFile,
    });

    expect(result).toEqual([]);
    expect(invalidateModule).toHaveBeenCalledWith(mockModule);
    expect(wsSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'update',
        updates: expect.arrayContaining([
          expect.objectContaining({
            type: 'js-update',
            path: mockModule.url,
            acceptedPath: mockModule.url,
          }),
        ]),
      }),
    );
  });

  it('triggers HMR update when a main page file is modified', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-hmr-page-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, '.sendary');

    await mkdir(pagesDirectory, { recursive: true });

    const indexFile = join(pagesDirectory, 'index.tsx');
    await writeFile(indexFile, 'export default () => <div>Page V1</div>;');

    process.chdir(directory);

    const [sendaryPlugin] = sendary({ compileOptions: { outdir } });

    const wsSend = vi.fn();
    const invalidateModule = vi.fn();

    const compiledIndexJs = join(outdir, 'client', 'index.js').replace(/\\/g, '/');

    const mockModule = {
      id: compiledIndexJs,
      file: compiledIndexJs,
      url: '/.sendary/client/index.js',
    };

    const server: any = {
      ws: { send: wsSend },
      moduleGraph: {
        getModuleById: vi.fn((id) => (id === mockModule.id ? mockModule : null)),
        getModuleByUrl: vi.fn(async () => null),
        getModulesByFile: vi.fn((file) =>
          file.replace(/\\/g, '/') === compiledIndexJs ? new Set([mockModule]) : null,
        ),
        invalidateModule,
        urlToModuleMap: new Map([[mockModule.url, mockModule]]),
        idToModuleMap: new Map([[mockModule.id, mockModule]]),
      },
    };

    const plugin = sendaryPlugin as any;
    if (plugin.configResolved) {
      plugin.configResolved({ logger: { info: vi.fn() } });
    }
    if (plugin.buildStart) {
      await plugin.buildStart();
    }
    if (plugin.load) {
      await plugin.load('\0$sendary-manifest');
    }

    await writeFile(indexFile, 'export default () => <div>Page V2</div>;');

    const result = await (sendaryPlugin.handleHotUpdate as any).call({} as any, {
      server,
      file: indexFile,
    });

    expect(result).toEqual([]);
    expect(invalidateModule).toHaveBeenCalledWith(mockModule);
  });

  it('does not trigger HMR update for pages when an unrelated file is modified', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-hmr-unrelated-'));
    const pagesDirectory = join(directory, 'pages');
    const componentsDirectory = join(directory, 'components');
    const outdir = join(directory, '.sendary');

    await mkdir(pagesDirectory, { recursive: true });
    await mkdir(componentsDirectory, { recursive: true });

    const unrelatedFile = join(componentsDirectory, 'Unrelated.tsx');
    const indexFile = join(pagesDirectory, 'index.tsx');

    await writeFile(
      unrelatedFile,
      'export const Unrelated = () => <div>Unrelated</div>;',
    );
    await writeFile(indexFile, 'export default () => <div>Page</div>;');

    process.chdir(directory);

    const [sendaryPlugin] = sendary({ compileOptions: { outdir } });

    const wsSend = vi.fn();
    const invalidateModule = vi.fn();

    const compiledIndexJs = join(outdir, 'client', 'index.js').replace(/\\/g, '/');

    const mockModule = {
      id: compiledIndexJs,
      file: compiledIndexJs,
      url: '/.sendary/client/index.js',
    };

    const server: any = {
      ws: { send: wsSend },
      moduleGraph: {
        getModuleById: vi.fn((id) => (id === mockModule.id ? mockModule : null)),
        getModuleByUrl: vi.fn(async () => null),
        getModulesByFile: vi.fn((file) =>
          file.replace(/\\/g, '/') === compiledIndexJs ? new Set([mockModule]) : null,
        ),
        invalidateModule,
        urlToModuleMap: new Map([[mockModule.url, mockModule]]),
        idToModuleMap: new Map([[mockModule.id, mockModule]]),
      },
    };

    const plugin = sendaryPlugin as any;
    if (plugin.configResolved) {
      plugin.configResolved({ logger: { info: vi.fn() } });
    }
    if (plugin.buildStart) {
      await plugin.buildStart();
    }
    if (plugin.load) {
      await plugin.load('\0$sendary-manifest');
    }

    // Modify unrelated file
    await writeFile(unrelatedFile, 'export const Unrelated = () => <div>Changed</div>;');

    const result = await (sendaryPlugin.handleHotUpdate as any).call({} as any, {
      server,
      file: unrelatedFile,
    });

    // Should return undefined to let Vite handle it or no affected pages
    expect(result).toBeUndefined();
    expect(invalidateModule).not.toHaveBeenCalledWith(mockModule);
  });

  it('mounts /.sendary/__page_data middleware in serve mode regardless of NODE_ENV (IMP-03)', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;

    try {
      directory = await mkdtemp(join(tmpdir(), 'sendary-imp03-'));
      const pagesDirectory = join(directory, 'pages');
      const outdir = join(directory, '.sendary');

      await mkdir(pagesDirectory, { recursive: true });
      await writeFile(
        join(pagesDirectory, 'index.tsx'),
        'export default () => <div>Home</div>;',
      );

      process.chdir(directory);

      const [sendaryPlugin] = sendary({ compileOptions: { outdir } });
      const plugin = sendaryPlugin as any;
      plugin.config({}, { command: 'serve', mode: 'development' });

      const use = vi.fn();
      const unwatch = vi.fn();
      await plugin.configureServer({
        watcher: { unwatch },
        middlewares: { use },
        config: { command: 'serve' },
      });

      expect(use).toHaveBeenCalledWith('/.sendary/__page_data', expect.any(Function));
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it('invalidates index.html cache on file edit (PERF-04)', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-perf04-html-'));
    const htmlPath = join(directory, 'index.html');
    await writeFile(
      htmlPath,
      '<html><head><title>V1</title></head><body>%body%</body></html>',
    );

    process.chdir(directory);
    invalidateIndexHtmlCache();
    expect(getIndexHtml()).toContain('<title>V1</title>');

    await new Promise((r) => setTimeout(r, 20));
    await writeFile(
      htmlPath,
      '<html><head><title>V2</title></head><body>%body%</body></html>',
    );

    expect(getIndexHtml()).toContain('<title>V2</title>');
  });

  it('writes manifest.js and invalidates manifest modules when handleHotUpdate detects a new route', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-hmr-new-route-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, '.sendary');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(
      join(pagesDirectory, 'index.tsx'),
      'export default () => <div>Home</div>;',
    );

    process.chdir(directory);

    const [sendaryPlugin] = sendary({ compileOptions: { outdir } });
    const wsSend = vi.fn();
    const invalidateModule = vi.fn();

    const manifestJsPath = join(outdir, 'manifest.js').replace(/\\/g, '/');
    const mockVirtualManifest = {
      id: '\0$sendary-manifest',
      file: null,
      url: '/@id/__x00__$sendary-manifest',
    };
    const mockPagesManifest = {
      id: manifestJsPath,
      file: manifestJsPath,
      url: '/.sendary/manifest.js',
    };

    const server: any = {
      ws: { send: wsSend },
      moduleGraph: {
        getModuleById: vi.fn((id) =>
          id === mockVirtualManifest.id ? mockVirtualManifest : null,
        ),
        getModuleByUrl: vi.fn(async () => null),
        getModulesByFile: vi.fn((file) =>
          file.replace(/\\/g, '/') === manifestJsPath
            ? new Set([mockPagesManifest])
            : null,
        ),
        invalidateModule,
        urlToModuleMap: new Map([[mockPagesManifest.url, mockPagesManifest]]),
        idToModuleMap: new Map([[mockPagesManifest.id, mockPagesManifest]]),
      },
    };

    const plugin = sendaryPlugin as any;
    plugin.configResolved?.({ logger: { info: vi.fn(), error: vi.fn() } });
    await plugin.buildStart?.();
    await plugin.load?.('\0$sendary-manifest');

    const aboutFile = join(pagesDirectory, 'about.tsx');
    await writeFile(aboutFile, 'export default () => <div>About</div>;');

    const result = await plugin.handleHotUpdate.call({} as any, {
      server,
      file: aboutFile,
    });

    expect(result).toEqual([]);
    expect(invalidateModule).toHaveBeenCalledWith(mockVirtualManifest);
    expect(invalidateModule).toHaveBeenCalledWith(mockPagesManifest);
    expect(wsSend).toHaveBeenCalledWith({ type: 'full-reload' });

    const manifestJs = await readFile(join(outdir, 'manifest.js'), 'utf-8');
    expect(manifestJs).toContain('"/about.tsx"');
  });

  it('immediately reflects added and removed page routes in a Vite dev server', async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'sendary-dev-add-route-')));
    const pagesDirectory = join(directory, 'pages');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(
      join(pagesDirectory, 'index.tsx'),
      'export default function Home() { return null; }',
    );

    process.chdir(directory);

    const server = await createServer({
      configFile: false,
      root: directory,
      logLevel: 'silent',
      server: { middlewareMode: true, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [...sendary()],
    });

    const wsSendSpy = vi.spyOn(server.ws, 'send');

    const invokePageData = (page: string) =>
      new Promise<any>((resolve) => {
        const url = `/.sendary/__page_data?page=${encodeURIComponent(page)}`;
        const req: any = {
          url,
          originalUrl: url,
          method: 'GET',
          headers: { host: 'localhost' },
        };
        const res: any = {
          statusCode: 200,
          setHeader: () => {},
          getHeader: () => undefined,
          end: (body?: string) => resolve(JSON.parse(body ?? '{}')),
        };
        server.middlewares(req, res, () => resolve({}));
      });

    const waitFor = async (predicate: () => Promise<boolean>, timeoutMs = 5000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (await predicate()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('Timed out waiting for dev server route update');
    };

    try {
      // Prime Vite moduleGraph cache for both $sendary-manifest and $sendary-pages
      const initialManifest = await server.transformRequest('$sendary-manifest');
      const initialPages = await server.transformRequest('/.sendary/manifest.js');
      expect(initialManifest?.code).not.toContain('"/about.tsx"');
      expect(initialPages?.code).not.toContain('"/about.tsx"');
      expect((await invokePageData('/about')).status).toBe(404);

      // Add a new route file and emit watcher 'add' event
      const aboutFile = join(pagesDirectory, 'about.tsx');
      await writeFile(
        aboutFile,
        [
          'export async function getStaticProps() {',
          '  return { title: "About Us" };',
          '}',
          'export default function About() { return null; }',
        ].join('\n'),
      );
      server.watcher.emit('add', aboutFile);

      await waitFor(async () => {
        const res = await invokePageData('/about');
        return res.status === 200 && res.props?.title === 'About Us';
      });

      const updatedManifest = await server.transformRequest('$sendary-manifest');
      const updatedPages = await server.transformRequest('/.sendary/manifest.js');
      expect(updatedManifest?.code).toContain('"/about.tsx"');
      expect(updatedPages?.code).toContain('"/about.tsx"');
      expect(wsSendSpy).toHaveBeenCalledWith({ type: 'full-reload' });

      // Remove the route file and emit watcher 'unlink' event
      wsSendSpy.mockClear();
      await unlink(aboutFile);
      server.watcher.emit('unlink', aboutFile);

      await waitFor(async () => (await invokePageData('/about')).status === 404);

      const removedManifest = await server.transformRequest('$sendary-manifest');
      const removedPages = await server.transformRequest('/.sendary/manifest.js');
      expect(removedManifest?.code).not.toContain('"/about.tsx"');
      expect(removedPages?.code).not.toContain('"/about.tsx"');
      expect(wsSendSpy).toHaveBeenCalledWith({ type: 'full-reload' });
    } finally {
      await server.close();
    }
  }, 30000);

  it('emits SSR_CACHE_CONFIG in $sendary-manifest from plugin options', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-ssr-cache-manifest-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, '.sendary');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(join(pagesDirectory, 'index.tsx'), 'export default () => <div />;');

    process.chdir(directory);

    const [sendaryPlugin] = sendary({
      compileOptions: { outdir },
      ssrCache: {
        enabled: true,
        ttl: Infinity,
        maxEntries: 25,
        staleWhileRevalidate: true,
        prefetch: true,
      },
    });

    const plugin = sendaryPlugin as any;
    await plugin.buildStart();
    const loaded = await plugin.load('\0$sendary-manifest');

    expect(loaded?.code).toContain(
      'export const SSR_CACHE_CONFIG = {enabled: true, ttl: Infinity, maxEntries: 25, staleWhileRevalidate: true, prefetch: true};',
    );
  });

  it('resolves sendary/router to the same virtual module as $sendary-router before Vite exports resolver', async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'sendary-router-alias-')));
    const pagesDirectory = join(directory, 'pages');
    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(join(pagesDirectory, 'index.tsx'), 'export default () => null;');

    process.chdir(directory);

    const server = await createServer({
      configFile: false,
      root: directory,
      logLevel: 'silent',
      server: { middlewareMode: true, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [...sendary()],
    });

    try {
      const clientFromSubpath = await server.pluginContainer.resolveId('sendary/router');
      const clientFromVirtual = await server.pluginContainer.resolveId('$sendary-router');
      const ssrFromSubpath = await server.pluginContainer.resolveId(
        'sendary/router',
        undefined,
        { ssr: true },
      );

      expect(clientFromSubpath?.id).toBe('\0$sendary-router');
      expect(clientFromVirtual?.id).toBe('\0$sendary-router');
      expect(ssrFromSubpath?.id).toBe('\0$sendary-router');
      expect(server.config.optimizeDeps.exclude).toContain('sendary/router');
      expect(server.config.ssr.noExternal).toContain('sendary');
    } finally {
      await server.close();
    }
  });
});
