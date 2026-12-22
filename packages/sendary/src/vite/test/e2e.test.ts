import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import react from '@vitejs/plugin-react';
import { build, createServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  defineStaticProps,
  InferStaticProps,
  notFound,
  redirect,
  sendary,
} from '~/index';

describe('sendary Vite E2E integration (QUAL-02)', () => {
  const originalCwd = process.cwd();
  let fixtureDir: string;

  afterEach(async () => {
    process.chdir(originalCwd);
    if (fixtureDir) {
      await rm(fixtureDir, { recursive: true, force: true });
    }
  });

  async function createFixture() {
    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-'));
    await mkdir(join(fixtureDir, 'pages', 'post'), { recursive: true });
    await mkdir(join(fixtureDir, 'pages', 'docs'), { recursive: true });
    await mkdir(join(fixtureDir, 'pages', '(marketing)'), { recursive: true });
    await mkdir(join(fixtureDir, 'components'), { recursive: true });

    await writeFile(
      join(fixtureDir, 'components', 'Badge.tsx'),
      `export function Badge({ label }: { label: string }) {
  return <span data-badge="true">{label}</span>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', 'docs', '[...slug].tsx'),
      `export function getStaticParams() {
  return [{ slug: ['guides', 'install'] }];
}

export function getStaticProps({ params }: { params: { slug: string[] } }) {
  return { trail: Array.isArray(params.slug) ? params.slug.join(' > ') : params.slug };
}

export default function Docs({ props }: { props: { trail: string } }) {
  return <article>Docs: {props.trail}</article>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', '_layout.tsx'),
      `export default function RootLayout({ children }: { children: any }) {
  return <div data-layout="root">{children}</div>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', '(marketing)', '_layout.tsx'),
      `export default function MarketingLayout({ children }: { children: any }) {
  return <section data-layout="marketing">{children}</section>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', '(marketing)', 'pricing.tsx'),
      `export default function Pricing() {
  return <p>Pricing Plans</p>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-e2e-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');

    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Fixture</title>
  </head>
  <body>
    %body%
    <script type="module" src="/.sendary/client.js"></script>
  </body>
</html>`,
    );

    await writeFile(
      join(fixtureDir, 'pages', 'index.tsx'),
      `export function getStaticProps() {
  return { greeting: 'Hello Sendary E2E' };
}

export default function Home({ props }: { props: { greeting: string } }) {
  return <main><h1>{props.greeting}</h1></main>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', 'about.tsx'),
      `import { Badge } from '@components/Badge.tsx';

export default function About() {
  return <section>About Page <Badge label="Aliased" /></section>;
}
`,
    );

    await writeFile(
      join(fixtureDir, 'pages', 'post', '[id].tsx'),
      `import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

export function getStaticParams() {
  appendFileSync(join(process.cwd(), 'params-calls.log'), '1\\n');
  return [{ id: 'hello-world' }];
}

export function getStaticProps({ params }: { params: { id: string } }) {
  return { slug: params.id };
}

export default function Post({ props }: { props: { slug: string } }) {
  return <article>Post: {props.slug}</article>;
}
`,
    );

    return fixtureDir;
  }

  it('builds static HTML, 404.html, and data JSON with minimal Vite config', async () => {
    const dir = await createFixture();
    process.chdir(dir);

    await build({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      resolve: {
        alias: {
          '@components': join(dir, 'components'),
        },
      },
      plugins: [react(), ...sendary()],
    });

    const outDir = join(dir, 'dist');
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'about', 'index.html'))).toBe(true);
    expect(existsSync(join(outDir, 'post', 'hello-world.html'))).toBe(true);
    expect(existsSync(join(outDir, '404.html'))).toBe(true);

    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf-8');
    expect(homeHtml).toContain('Hello Sendary E2E');
    expect(homeHtml).toContain('id="__SENDARY_DATA__"');
    expect(homeHtml).not.toContain('id="__STATIC_MANIFEST__"');
    expect(existsSync(join(outDir, 'data', 'manifest.json'))).toBe(true);

    const pageMapMatch = homeHtml.match(/window\.__SENDARY_PAGEMAP__\s*=\s*(\{[^<]*\})/);
    expect(pageMapMatch).not.toBeNull();
    const parsedPageMap = JSON.parse(pageMapMatch![1]);
    expect(Object.keys(parsedPageMap).length).toBeGreaterThanOrEqual(3);
    expect(parsedPageMap['/index.tsx']).toMatch(/\.js$/);
    expect(parsedPageMap['/about.tsx']).toMatch(/\.js$/);

    const aboutHtml = readFileSync(join(outDir, 'about', 'index.html'), 'utf-8');
    expect(aboutHtml).toContain('About Page');
    expect(aboutHtml).toContain('Aliased');
    expect(aboutHtml).toContain('data-layout="root"');

    // FEAT-01: route group (marketing) stripped from URL and nested layout applied
    expect(existsSync(join(outDir, 'pricing', 'index.html'))).toBe(true);
    const pricingHtml = readFileSync(join(outDir, 'pricing', 'index.html'), 'utf-8');
    expect(pricingHtml).toContain('data-layout="root"');
    expect(pricingHtml).toContain('data-layout="marketing"');
    expect(pricingHtml).toContain('Pricing Plans');

    // FEAT-02: catch-all route [...slug]
    expect(existsSync(join(outDir, 'docs', 'guides', 'install.html'))).toBe(true);
    const docsHtml = readFileSync(
      join(outDir, 'docs', 'guides', 'install.html'),
      'utf-8',
    );
    expect(docsHtml).toContain('guides &gt; install');

    const postHtml = readFileSync(join(outDir, 'post', 'hello-world.html'), 'utf-8');
    expect(postHtml).toContain('Post:');
    expect(postHtml).toContain('hello-world');

    // PERF-01: getStaticParams should only be invoked once per dynamic page during build
    const paramsCalls = readFileSync(join(dir, 'params-calls.log'), 'utf-8')
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(paramsCalls).toHaveLength(1);
  }, 30000);

  it('serves static props via /.sendary/__page_data in dev server', async () => {
    const dir = await createFixture();
    process.chdir(dir);

    const server = await createServer({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      resolve: {
        alias: {
          '@components': join(dir, 'components'),
        },
      },
      server: { middlewareMode: true, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [react(), ...sendary()],
    });

    try {
      const invokeMiddleware = (url: string) =>
        new Promise<string>((resolve) => {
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
            end: (body?: string) => resolve(body ?? ''),
          };
          server.middlewares(req, res, () => resolve(''));
        });

      const homeRes = JSON.parse(await invokeMiddleware('/.sendary/__page_data?page=/'));
      expect(homeRes.status).toBe(200);
      expect(homeRes.props).toEqual({ greeting: 'Hello Sendary E2E' });

      const postRes = JSON.parse(
        await invokeMiddleware('/.sendary/__page_data?page=/post/hello-world'),
      );
      expect(postRes.status).toBe(200);
      expect(postRes.props).toEqual({ slug: 'hello-world' });

      const notFoundRes = JSON.parse(
        await invokeMiddleware('/.sendary/__page_data?page=/post/unknown'),
      );
      expect(notFoundRes.status).toBe(404);
    } finally {
      await server.close();
    }
  }, 30000);

  it('re-runs getStaticProps on every dev request without caching', async () => {
    const dir = await createFixture();
    const dataFile = join(dir, 'external-data.txt');
    await writeFile(dataFile, 'version-1');
    await writeFile(
      join(dir, 'pages', 'index.tsx'),
      [
        "import { readFileSync } from 'node:fs';",
        "import { join } from 'node:path';",
        'export async function getStaticProps() {',
        "  const content = readFileSync(join(process.cwd(), 'external-data.txt'), 'utf-8');",
        '  return { content };',
        '}',
        'export default function Home({ props }: any) {',
        '  return <div>{props?.content}</div>;',
        '}',
      ].join('\n'),
    );
    process.chdir(dir);

    const server = await createServer({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      server: { middlewareMode: true, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [react(), ...sendary()],
    });

    try {
      const invokeMiddleware = (url: string) =>
        new Promise<string>((resolve) => {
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
            end: (body?: string) => resolve(body ?? ''),
          };
          server.middlewares(req, res, () => resolve(''));
        });

      const first = JSON.parse(await invokeMiddleware('/.sendary/__page_data?page=/'));
      expect(first.status).toBe(200);
      expect(first.props).toEqual({ content: 'version-1' });
      expect(first.cached).toBeUndefined();

      await writeFile(dataFile, 'version-2');

      const second = JSON.parse(await invokeMiddleware('/.sendary/__page_data?page=/'));
      expect(second.status).toBe(200);
      expect(second.props).toEqual({ content: 'version-2' });
      expect(second.cached).toBeUndefined();
    } finally {
      await server.close();
    }
  }, 30000);

  it('supports custom pagesDir, ignore patterns, and build lifecycle hooks (FEAT-05)', async () => {
    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-feat05-'));
    await mkdir(join(fixtureDir, 'src', 'pages'), { recursive: true });
    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-feat05-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');
    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html><html><head></head><body>%body%<script type="module" src="/.sendary/client.js"></script></body></html>`,
    );
    await writeFile(
      join(fixtureDir, 'src', 'pages', 'index.tsx'),
      `export default function Home() { return <h1>Custom PagesDir</h1>; }`,
    );
    await writeFile(
      join(fixtureDir, 'src', 'pages', 'draft.tsx'),
      `export default function Draft() { return <h1>Should Ignore</h1>; }`,
    );

    process.chdir(fixtureDir);

    const resolvedRoutes: string[] = [];
    let buildEndCalled = false;

    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [
        react(),
        ...sendary({
          pagesDir: 'src/pages',
          ignore: ['draft.tsx'],
          onRoutesResolved(routes) {
            resolvedRoutes.push(...routes);
          },
          onPageRendered({ html }) {
            return html.replace('</body>', '<!--hook-injected--></body>');
          },
          onBuildEnd(ctx) {
            buildEndCalled = ctx.routes.includes('/');
          },
        }),
      ],
    });

    const outDir = join(fixtureDir, 'dist');
    expect(resolvedRoutes).toEqual(['/']);
    expect(buildEndCalled).toBe(true);
    expect(existsSync(join(outDir, 'draft', 'index.html'))).toBe(false);
    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf-8');
    expect(homeHtml).toContain('Custom PagesDir');
    expect(homeHtml).toContain('<!--hook-injected-->');
  }, 30000);

  it('supports getStaticProps context metadata, notFound(), redirect(), and typed helpers (FEAT-06)', async () => {
    const sampleLoader = defineStaticProps(async (ctx) => {
      if (ctx.pathname === '/missing') return notFound();
      if (ctx.pathname === '/old') return redirect('/new', 301);
      return { title: 'Loaded', mode: ctx.mode };
    });
    type SampleProps = InferStaticProps<typeof sampleLoader>;
    const checkType: SampleProps = { title: 'ok', mode: 'production' };
    expect(checkType.title).toBe('ok');
    expect(
      await sampleLoader({ params: {}, pathname: '/missing', mode: 'production' }),
    ).toMatchObject({ notFound: true });
    expect(
      await sampleLoader({ params: {}, pathname: '/old', mode: 'production' }),
    ).toMatchObject({ redirect: { destination: '/new', status: 301 } });

    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-feat06-'));
    await mkdir(join(fixtureDir, 'pages'), { recursive: true });
    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-feat06-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');
    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html><html><head></head><body>%body%<script type="module" src="/.sendary/client.js"></script></body></html>`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'index.tsx'),
      `export function getStaticProps(ctx: any) {
  return { seenPathname: ctx.pathname, seenMode: ctx.mode };
}
export default function Home({ props }: any) {
  return <main>{props.seenPathname}|{props.seenMode}</main>;
}`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'unpublished.tsx'),
      `export function getStaticProps() {
  return { notFound: true };
}
export default function Unpublished() { return <main>Nope</main>; }`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'legacy.tsx'),
      `export function getStaticProps() {
  return { redirect: { destination: '/modern', status: 301 } };
}
export default function Legacy() { return <main>Legacy</main>; }`,
    );

    process.chdir(fixtureDir);

    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [react(), ...sendary()],
    });

    const outDir = join(fixtureDir, 'dist');
    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf-8');
    expect(homeHtml).toContain('"seenPathname":"/"');
    expect(homeHtml).toContain('"seenMode":"production"');
    expect(existsSync(join(outDir, 'unpublished', 'index.html'))).toBe(false);
    expect(existsSync(join(outDir, 'legacy', 'index.html'))).toBe(true);
    const redirectHtml = readFileSync(join(outDir, 'legacy', 'index.html'), 'utf-8');
    expect(redirectHtml).toContain('http-equiv="refresh" content="0;url=/modern"');
    // Pure SSG app should not emit a server bundle
    expect(existsSync(join(outDir, 'server', 'entry.mjs'))).toBe(false);
  }, 30000);

  it('builds hybrid SSG + SSR apps with an auto-generated server entry and dev getServerSideProps support', async () => {
    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-hybrid-'));
    await mkdir(join(fixtureDir, 'pages', 'users'), { recursive: true });
    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-hybrid-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');
    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html><html><head><title>Hybrid</title></head><body>%body%<script type="module" src="/.sendary/client.js"></script></body></html>`,
    );
    await writeFile(
      join(fixtureDir, 'pages', '_layout.tsx'),
      `export default function Layout({ children }: any) {
  return <div data-hybrid-layout="true">{children}</div>;
}`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'index.tsx'),
      `export function getStaticProps() {
  return { mode: 'static-home' };
}
export default function Home({ props }: any) {
  return <main>Home: {props.mode}</main>;
}`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'users', '[id].tsx'),
      `export async function getServerSideProps({ params, query }: any) {
  if (params.id === 'missing') return { notFound: true };
  if (params.id === 'old') return { redirect: { destination: '/users/new', status: 302 } };
  return { id: params.id, tab: query.get('tab') ?? 'overview' };
}
export default function UserPage({ props }: any) {
  return <main data-ssr-user={props.id}>User {props.id} ({props.tab})</main>;
}`,
    );

    process.chdir(fixtureDir);

    let hookSsrRoutes: string[] = [];
    let hookServerEntry: string | undefined;
    let hookServerFile: string | undefined;

    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [
        react(),
        ...sendary({
          onBuildEnd({ ssrRoutes, serverEntry, serverFile }) {
            hookSsrRoutes = ssrRoutes ?? [];
            hookServerEntry = serverEntry;
            hookServerFile = serverFile;
          },
        }),
      ],
    });

    const outDir = join(fixtureDir, 'dist');

    // SSG route is pre-rendered
    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    expect(readFileSync(join(outDir, 'index.html'), 'utf-8')).toContain('static-home');

    // SSR route is NOT pre-rendered statically
    expect(existsSync(join(outDir, 'users'))).toBe(false);

    // Server bundle, runnable launcher, and manifest are auto-emitted
    const entryPath = join(outDir, 'server', 'entry.mjs');
    const serverFilePath = join(outDir, 'server', 'server.mjs');
    const serverManifestPath = join(outDir, 'server', 'manifest.json');
    expect(existsSync(entryPath)).toBe(true);
    expect(existsSync(serverFilePath)).toBe(true);
    expect(existsSync(serverManifestPath)).toBe(true);
    expect(hookSsrRoutes).toEqual(['/users/[id].tsx']);
    expect(hookServerEntry).toBe(entryPath);
    expect(hookServerFile).toBe(serverFilePath);

    const serverManifest = JSON.parse(readFileSync(serverManifestPath, 'utf-8'));
    expect(serverManifest.routes).toEqual(['/users/[id].tsx']);
    expect(serverManifest.server).toBe('server.mjs');

    // Load the generated server entry and render an SSR request + data request
    const { pathToFileURL } = await import('node:url');
    const serverEntry = await import(pathToFileURL(entryPath).href);
    expect(serverEntry.routes).toHaveLength(1);
    expect(serverEntry.routes[0].manifest.renderMode).toBe('ssr');

    const htmlRes = await serverEntry.handler(
      new Request('http://localhost/users/alice?tab=settings'),
    );
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('data-hybrid-layout="true"');
    expect(html).toContain('data-ssr-user="alice"');
    expect(html).toContain('settings');
    expect(html).toContain('window.__SENDARY_PAGEMAP__');

    const dataRes = await serverEntry.handler(
      new Request('http://localhost/_sendary/data?path=%2Fusers%2Fbob%3Ftab%3Dposts'),
    );
    expect(dataRes.status).toBe(200);
    expect(await dataRes.json()).toEqual({
      props: { id: 'bob', tab: 'posts' },
      status: 200,
    });

    // Dev server middleware also executes getServerSideProps
    const devServer = await createServer({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [react(), ...sendary()],
    });
    try {
      const reqUrl = '/.sendary/__page_data?page=%2Fusers%2Fdevuser%3Ftab%3Dprofile';
      const responsePayload = await new Promise<string>((resolve, reject) => {
        const req: any = {
          url: reqUrl,
          originalUrl: reqUrl,
          method: 'GET',
          headers: { host: 'localhost:5173' },
          socket: {},
        };
        let body = '';
        const res: any = {
          statusCode: 200,
          setHeader() {},
          getHeader() {
            return undefined;
          },
          end(chunk?: string) {
            body += chunk ?? '';
            resolve(body);
          },
        };
        devServer.middlewares(req, res, (err: any) => {
          if (err) reject(err);
          else resolve('');
        });
      });

      expect(JSON.parse(responsePayload)).toEqual({
        props: { id: 'devuser', tab: 'profile' },
        status: 200,
      });
    } finally {
      await devServer.close();
    }
  }, 30000);

  it('supports built-in and custom adapter options for generated SSR entrypoints', async () => {
    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-adapters-'));
    await mkdir(join(fixtureDir, 'pages'), { recursive: true });
    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-adapters-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');
    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html><html><head></head><body>%body%<script type="module" src="/.sendary/client.js"></script></body></html>`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'index.tsx'),
      `export function getServerSideProps() {
  return { from: 'ssr' };
}
export default function Home({ props }: any) {
  return <main>Adapter: {props.from}</main>;
}`,
    );

    process.chdir(fixtureDir);
    const outDir = join(fixtureDir, 'dist');
    const { pathToFileURL } = await import('node:url');

    // Cloudflare adapter
    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [react(), ...sendary({ adapter: 'cloudflare' })],
    });
    const workerPath = join(outDir, 'server', 'worker.mjs');
    expect(existsSync(workerPath)).toBe(true);
    expect(
      JSON.parse(readFileSync(join(outDir, 'server', 'manifest.json'), 'utf-8')),
    ).toMatchObject({
      adapter: 'cloudflare',
      server: 'worker.mjs',
    });
    const workerMod = await import(`${pathToFileURL(workerPath).href}?v=cf`);
    const workerRes = await workerMod.default.fetch(new Request('http://localhost/'));
    expect(workerRes.status).toBe(200);
    expect(await workerRes.text()).toContain('Adapter:');

    // Vercel adapter + serverHeaders + auto api/ssr.mjs + vercel.json rewrite check + no conflicting dist/index.html
    await writeFile(
      join(fixtureDir, 'vercel.json'),
      JSON.stringify({ rewrites: [{ source: '/', destination: '/api/ssr' }] }),
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await build({
        configFile: false,
        root: fixtureDir,
        logLevel: 'silent',
        plugins: [
          react(),
          ...sendary({
            adapter: 'vercel',
            serverOutDir: join(outDir, 'server-vercel'),
            serverHeaders: {
              'Cache-Control': 'private, no-store',
              Vary: 'Cookie',
            },
            vercel: { entry: true },
          }),
        ],
      });
      expect(
        warnSpy.mock.calls.some((args) => String(args[0]).includes('/_sendary/data')),
      ).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
    const vercelPath = join(outDir, 'server-vercel', 'vercel.mjs');
    expect(existsSync(vercelPath)).toBe(true);
    expect(readFileSync(vercelPath, 'utf-8')).toContain('createVercelAdapter');
    const apiEntryPath = join(fixtureDir, 'api', 'ssr.mjs');
    expect(existsSync(apiEntryPath)).toBe(true);
    expect(readFileSync(apiEntryPath, 'utf-8')).toContain(
      'export const GET = adapter.GET',
    );
    expect(existsSync(join(outDir, 'index.html'))).toBe(false);
    const vercelManifest = JSON.parse(
      readFileSync(join(outDir, 'server-vercel', 'manifest.json'), 'utf-8'),
    );
    expect(vercelManifest.rewrites).toEqual([
      { source: '/_sendary/data', destination: '/api/ssr' },
      { source: '/', destination: '/api/ssr' },
    ]);
    const vercelMod = await import(`${pathToFileURL(vercelPath).href}?v=vc`);
    const vercelRes = await vercelMod.GET(new Request('http://localhost/'));
    expect(vercelRes.headers.get('cache-control')).toBe('private, no-store');
    expect(vercelRes.headers.get('vary')).toBe('Cookie');

    // Netlify adapter
    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [react(), ...sendary({ adapter: 'netlify' })],
    });
    const netlifyPath = join(outDir, 'server', 'netlify.mjs');
    expect(existsSync(netlifyPath)).toBe(true);
    expect(readFileSync(netlifyPath, 'utf-8')).toContain('createNetlifyAdapter');

    // 'none' adapter
    let noneServerFile: string | undefined = 'unset';
    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [
        react(),
        ...sendary({
          adapter: 'none',
          onBuildEnd({ serverFile }) {
            noneServerFile = serverFile;
          },
        }),
      ],
    });
    expect(noneServerFile).toBeUndefined();
    expect(existsSync(join(outDir, 'server', 'entry.mjs'))).toBe(true);
    expect(existsSync(join(outDir, 'server', 'server.mjs'))).toBe(false);
    expect(
      JSON.parse(readFileSync(join(outDir, 'server', 'manifest.json'), 'utf-8')),
    ).toMatchObject({
      adapter: 'none',
      server: null,
    });

    // Custom adapter
    await build({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      plugins: [
        react(),
        ...sendary({
          adapter: {
            filename: 'custom.mjs',
            generate: ({ entryImport, routes }) =>
              `export { handler } from ${JSON.stringify(entryImport)};\nexport const routeCount = ${routes.length};\n`,
          },
        }),
      ],
    });
    const customPath = join(outDir, 'server', 'custom.mjs');
    expect(existsSync(customPath)).toBe(true);
    expect(readFileSync(customPath, 'utf-8')).toContain('export const routeCount = 1;');
  }, 30000);

  it('injects .env.local variables into process.env during dev getServerSideProps execution', async () => {
    fixtureDir = await mkdtemp(join(originalCwd, '.sendary-e2e-dev-env-'));
    await mkdir(join(fixtureDir, 'pages'), { recursive: true });
    await writeFile(
      join(fixtureDir, 'package.json'),
      JSON.stringify({ name: 'sendary-dev-env-fixture', private: true, type: 'module' }),
    );
    await writeFile(join(fixtureDir, 'yarn.lock'), '');
    await writeFile(
      join(fixtureDir, '.env.local'),
      'SENDARY_TEST_SECRET=from-dotenv-local\n',
    );
    await writeFile(
      join(fixtureDir, 'index.html'),
      `<!DOCTYPE html><html><head></head><body>%body%</body></html>`,
    );
    await writeFile(
      join(fixtureDir, 'pages', 'index.tsx'),
      `export function getServerSideProps({ isDataRequest }: any) {
  return { secret: process.env.SENDARY_TEST_SECRET ?? null, isDataRequest };
}
export default function Home({ props }: any) {
  return <main>{props.secret}</main>;
}`,
    );

    process.chdir(fixtureDir);
    delete process.env.SENDARY_TEST_SECRET;

    const devServer = await createServer({
      configFile: false,
      root: fixtureDir,
      logLevel: 'silent',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [react(), ...sendary()],
    });
    try {
      const reqUrl = '/.sendary/__page_data?page=%2F';
      const responsePayload = await new Promise<string>((resolve, reject) => {
        const req: any = {
          url: reqUrl,
          originalUrl: reqUrl,
          method: 'GET',
          headers: { host: 'localhost:5173' },
          socket: {},
        };
        let body = '';
        const res: any = {
          statusCode: 200,
          setHeader() {},
          getHeader() {
            return undefined;
          },
          end(chunk?: string) {
            body += chunk ?? '';
            resolve(body);
          },
        };
        devServer.middlewares(req, res, (err: any) => {
          if (err) reject(err);
          else resolve('');
        });
      });

      expect(JSON.parse(responsePayload)).toEqual({
        props: { secret: 'from-dotenv-local', isDataRequest: true },
        status: 200,
      });
    } finally {
      await devServer.close();
      delete process.env.SENDARY_TEST_SECRET;
    }
  }, 30000);
});
