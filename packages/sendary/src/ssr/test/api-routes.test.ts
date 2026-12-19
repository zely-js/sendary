import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { compileApiRoutes, compilePages } from '~/core/routing';
import { createNodeAdapter, createVercelAdapter } from '~/ssr/adapters';
import { createRequestHandler, extractApiHandlers } from '~/ssr/handler';
import { isApiFile, isPageFile, scanApiFiles } from '~/utils/fs';
import { convertToRegex } from '~/utils/urlPath';
import { sendary } from '~/vite';
import { createServerBuild } from '~/vite/builder/server';

describe('API routes discovery and file filtering', () => {
  const baseDir = '/project/pages';

  it('identifies files under pages/api/** as API routes and excludes them from pages', () => {
    expect(isApiFile('/project/pages/api/hello.ts', baseDir)).toBe(true);
    expect(isApiFile('/project/pages/api/users/[id].ts', baseDir)).toBe(true);
    expect(isApiFile('/project/pages/api/index.js', baseDir)).toBe(true);
    expect(isApiFile('/project/pages/api/_helper.ts', baseDir)).toBe(false);
    expect(isApiFile('/project/pages/api/_utils/db.ts', baseDir)).toBe(false);
    expect(isApiFile('/project/pages/api/hello.test.ts', baseDir)).toBe(false);
    expect(isApiFile('/project/pages/api/types.d.ts', baseDir)).toBe(false);
    expect(isApiFile('/project/pages/api.tsx', baseDir)).toBe(false);

    expect(isPageFile('/project/pages/api/hello.ts', baseDir)).toBe(false);
    expect(isPageFile('/project/pages/api/users/[id].ts', baseDir)).toBe(false);
    expect(isPageFile('/project/pages/api.tsx', baseDir)).toBe(true);
    expect(isPageFile('/project/pages/index.tsx', baseDir)).toBe(true);
  });
});

describe('API route dispatch in createRequestHandler and adapters', () => {
  const helloRoute = convertToRegex('/api/hello.ts');
  const userRoute = convertToRegex('/api/users/[id].ts');
  const meRoute = convertToRegex('/api/users/me.ts');
  const filesRoute = convertToRegex('/api/files/[...path].ts');

  const handler = createRequestHandler({
    apiRoutes: [
      {
        manifest: {
          path: '/api/hello.ts',
          regexp: helloRoute.regex,
          params: helloRoute.params,
        },
        handlers: extractApiHandlers({
          GET: ({ query }) =>
            Response.json({ message: `Hello ${query.get('name') ?? 'world'}` }),
          POST: async ({ request }) => {
            const body = await request.json();
            return Response.json({ created: body }, { status: 201 });
          },
          helperNotAMethod: () => 'ignored',
        }),
      },
      {
        manifest: {
          path: '/api/users/[id].ts',
          regexp: userRoute.regex,
          params: userRoute.params,
        },
        handlers: {
          GET: ({ params }) => Response.json({ id: params.id }),
          DELETE: ({ params }) => Response.json({ deleted: params.id }),
        },
      },
      {
        manifest: {
          path: '/api/users/me.ts',
          regexp: meRoute.regex,
          params: meRoute.params,
        },
        handlers: {
          GET: () => Response.json({ id: 'current-user' }),
        },
      },
      {
        manifest: {
          path: '/api/files/[...path].ts',
          regexp: filesRoute.regex,
          params: filesRoute.params,
          catchAllParams: filesRoute.catchAllParams,
        },
        handlers: {
          GET: ({ params }) => Response.json({ segments: params.path }),
        },
      },
    ],
  });

  it('handles GET, POST, DELETE, dynamic params, catch-all, and static route precedence', async () => {
    const getRes = await handler(
      new Request('https://example.com/api/hello?name=Sendary'),
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ message: 'Hello Sendary' });

    const postRes = await handler(
      new Request('https://example.com/api/hello', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'API Routes' }),
      }),
    );
    expect(postRes.status).toBe(201);
    expect(await postRes.json()).toEqual({ created: { title: 'API Routes' } });

    const userRes = await handler(new Request('https://example.com/api/users/42'));
    expect(userRes.status).toBe(200);
    expect(await userRes.json()).toEqual({ id: '42' });

    const meRes = await handler(new Request('https://example.com/api/users/me'));
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toEqual({ id: 'current-user' });

    const delRes = await handler(
      new Request('https://example.com/api/users/42', { method: 'DELETE' }),
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: '42' });

    const filesRes = await handler(
      new Request('https://example.com/api/files/docs/guide/intro'),
    );
    expect(filesRes.status).toBe(200);
    expect(await filesRes.json()).toEqual({ segments: ['docs', 'guide', 'intro'] });
  });

  it('supports HEAD fallback to GET, automatic OPTIONS, and 405 Method Not Allowed', async () => {
    const headRes = await handler(
      new Request('https://example.com/api/hello', { method: 'HEAD' }),
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const optionsRes = await handler(
      new Request('https://example.com/api/hello', { method: 'OPTIONS' }),
    );
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get('allow')).toContain('GET');
    expect(optionsRes.headers.get('allow')).toContain('POST');
    expect(optionsRes.headers.get('allow')).toContain('HEAD');

    const putRes = await handler(
      new Request('https://example.com/api/hello', { method: 'PUT' }),
    );
    expect(putRes.status).toBe(405);
    expect(putRes.headers.get('allow')).toContain('GET');
    expect(await putRes.json()).toEqual({ error: 'Method Not Allowed' });
  });

  it('forwards POST bodies, binary payloads, and multiple Set-Cookie headers in createNodeAdapter', async () => {
    const cookieAndBinaryHandler = createRequestHandler({
      apiRoutes: [
        {
          manifest: {
            path: '/api/echo.ts',
            regexp: convertToRegex('/api/echo.ts').regex,
            params: [],
          },
          handlers: {
            POST: async ({ request }) => {
              const payload = await request.json();
              const headers = new Headers({
                'content-type': 'application/json; charset=utf-8',
              });
              headers.append('set-cookie', 'a=1; Path=/');
              headers.append('set-cookie', 'b=2; Path=/');
              return new Response(JSON.stringify({ echoed: payload }), {
                status: 200,
                headers,
              });
            },
          },
        },
        {
          manifest: {
            path: '/api/bin.ts',
            regexp: convertToRegex('/api/bin.ts').regex,
            params: [],
          },
          handlers: {
            GET: () =>
              new Response(new Uint8Array([0, 1, 2, 255]), {
                status: 200,
                headers: { 'content-type': 'application/octet-stream' },
              }),
          },
        },
      ],
    });

    const listener = createNodeAdapter(cookieAndBinaryHandler);

    const postHeaders: Record<string, any> = {};
    let postBody: any = '';
    const mockPostReq = Object.assign(
      Readable.from([Buffer.from(JSON.stringify({ ok: true }))]),
      {
        url: '/api/echo',
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          'content-type': 'application/json',
        },
        socket: {},
      },
    );
    const mockPostRes: any = {
      statusCode: 0,
      setHeader: (k: string, v: any) => {
        postHeaders[k.toLowerCase()] = v;
      },
      end: (b: any) => {
        postBody = b;
      },
    };

    await listener(mockPostReq as any, mockPostRes);
    expect(mockPostRes.statusCode).toBe(200);
    expect(JSON.parse(postBody)).toEqual({ echoed: { ok: true } });
    expect(postHeaders['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/']);

    let binBody: any;
    const mockBinRes: any = {
      statusCode: 0,
      setHeader: () => {},
      end: (b: any) => {
        binBody = b;
      },
    };
    await listener(
      {
        url: '/api/bin',
        method: 'GET',
        headers: { host: 'localhost:3000' },
        socket: {},
      } as any,
      mockBinRes,
    );
    expect(mockBinRes.statusCode).toBe(200);
    expect(Buffer.isBuffer(binBody)).toBe(true);
    expect(Array.from(binBody)).toEqual([0, 1, 2, 255]);
  });

  it('exposes all HTTP methods on createVercelAdapter', async () => {
    const vercel = createVercelAdapter(handler);
    const postRes = await vercel.POST(
      new Request('https://example.com/api/hello', {
        method: 'POST',
        body: JSON.stringify({ via: 'vercel' }),
      }),
    );
    expect(postRes.status).toBe(201);
    expect(await postRes.json()).toEqual({ created: { via: 'vercel' } });

    const delRes = await vercel.DELETE(
      new Request('https://example.com/api/users/99', { method: 'DELETE' }),
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: '99' });
  });
});

describe('API routes compilation, server build, and dev middleware', () => {
  const originalCwd = process.cwd();
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sendary-api-routes-'));
    process.chdir(tempDir);

    await mkdir(join(tempDir, 'pages', 'api', 'users'), { recursive: true });
    await writeFile(
      join(tempDir, 'pages', 'index.tsx'),
      `export default function Home() { return null; }\n`,
      'utf-8',
    );
    await writeFile(
      join(tempDir, 'pages', 'api', 'health.ts'),
      `export function GET() {
  return Response.json({ status: 'ok' });
}
`,
      'utf-8',
    );
    await writeFile(
      join(tempDir, 'pages', 'api', 'users', '[id].ts'),
      `export function GET({ params }: any) {
  return Response.json({ userId: params.id });
}

export async function POST({ params, request }: any) {
  const data = await request.json();
  return Response.json({ userId: params.id, data }, { status: 201 });
}
`,
      'utf-8',
    );
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(tempDir, { recursive: true, force: true });
  });

  it('compiles pages and API routes separately and builds a server bundle for API-only apps', async () => {
    const apiFiles = scanApiFiles(join(tempDir, 'pages'));
    expect(apiFiles).toHaveLength(2);

    const pages = await compilePages();
    expect(Object.keys(pages)).toEqual(['/index.tsx']);

    const apiRoutes = await compileApiRoutes();
    expect(Object.keys(apiRoutes).sort()).toEqual([
      '/api/health.ts',
      '/api/users/[id].ts',
    ]);

    const serverBuild = await createServerBuild(
      pages,
      'dist',
      '<html><body><div id="_app"></div></body></html>',
      {},
      {},
      { adapter: 'vercel', apiRoutes },
    );

    expect(serverBuild).not.toBeNull();
    expect(serverBuild!.routes).toEqual([]);
    expect(serverBuild!.apiRoutes.sort()).toEqual([
      '/api/health.ts',
      '/api/users/[id].ts',
    ]);

    const manifestJson = JSON.parse(await readFile(serverBuild!.manifestFile, 'utf-8'));
    expect(manifestJson.apiRoutes.sort()).toEqual([
      '/api/health.ts',
      '/api/users/[id].ts',
    ]);

    const vercelAdapterSource = await readFile(serverBuild!.serverFile!, 'utf-8');
    expect(vercelAdapterSource).toContain('export const POST = adapter.POST;');
    expect(vercelAdapterSource).toContain('export const DELETE = adapter.DELETE;');

    const entrySource = await readFile(serverBuild!.entryFile, 'utf-8');
    expect(entrySource).toContain('/api/health.ts');
    expect(entrySource).toContain('/api/users/[id].ts');
  });

  it('serves API routes via Vite dev middleware', async () => {
    const [devPlugin] = sendary();
    const middlewares: Array<(req: any, res: any, next: () => void) => any> = [];

    const mockServer: any = {
      config: { command: 'serve', base: '/' },
      watcher: {
        unwatch: () => {},
        on: () => {},
      },
      middlewares: {
        use: (...args: any[]) => {
          const fn = typeof args[0] === 'function' ? args[0] : args[1];
          if (typeof args[0] === 'function') {
            middlewares.push(fn);
          }
        },
      },
    };

    const configureServer = devPlugin.configureServer as (server: any) => Promise<void>;
    await configureServer(mockServer);

    expect(middlewares.length).toBeGreaterThan(0);
    const apiMiddleware = middlewares[0];

    const runMiddleware = async (reqUrl: string, method = 'GET', body?: unknown) => {
      const headers: Record<string, any> = {};
      let resBody = '';
      let nextCalled = false;

      const reqStream = body
        ? Readable.from([Buffer.from(JSON.stringify(body))])
        : Readable.from([]);
      const mockReq = Object.assign(reqStream, {
        url: reqUrl,
        method,
        headers: {
          host: 'localhost:5173',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        socket: {},
      });
      const mockRes: any = {
        statusCode: 200,
        setHeader: (k: string, v: any) => {
          headers[k.toLowerCase()] = v;
        },
        end: (b?: any) => {
          resBody = b ? b.toString() : '';
        },
      };

      await apiMiddleware(mockReq, mockRes, () => {
        nextCalled = true;
      });

      return { statusCode: mockRes.statusCode, headers, body: resBody, nextCalled };
    };

    const health = await runMiddleware('/api/health');
    expect(health.nextCalled).toBe(false);
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ status: 'ok' });

    const created = await runMiddleware('/api/users/7', 'POST', { role: 'admin' });
    expect(created.nextCalled).toBe(false);
    expect(created.statusCode).toBe(201);
    expect(JSON.parse(created.body)).toEqual({
      userId: '7',
      data: { role: 'admin' },
    });

    const nonApi = await runMiddleware('/about');
    expect(nonApi.nextCalled).toBe(true);

    // Ensure compiled module is valid ESM
    const compiledApi = await compileApiRoutes();
    const healthMod = await import(
      `${pathToFileURL(compiledApi['/api/health.ts'].server).href}?v=${Date.now()}`
    );
    expect(typeof healthMod.GET).toBe('function');
  });
});
