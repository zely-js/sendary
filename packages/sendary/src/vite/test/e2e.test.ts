import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import react from '@vitejs/plugin-react';
import { build, createServer } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';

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
  }, 30000);
});
