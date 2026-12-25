import React from 'react';
import { describe, expect, it } from 'vitest';

import { convertToRegex } from '~/utils/urlPath';
import { notFound, redirect } from '~/vite/type';
import { createRequestHandler } from '../handler';
import {
  createCloudflareAdapter,
  createNetlifyAdapter,
  createNetlifyFunctionConfig,
  createNodeAdapter,
  createSpaRedirectRules,
  createVercelAdapter,
  createVercelRewrites,
  findMissingRedirectRules,
  findMissingVercelRewrites,
} from '../adapters';

describe('Hybrid SSR Fetch handler and deployment adapters (FEAT-11)', () => {
  const userRoute = convertToRegex('/users/[id].tsx');
  const handler = createRequestHandler({
    routes: [
      {
        manifest: {
          path: '/users/[id].tsx',
          originalPath: '/users/[id].tsx',
          regexp: userRoute.regex,
          params: userRoute.params,
          buildPath: '',
          buildServerPath: '',
        },
        getServerSideProps: async ({ params, query }) => {
          if (params.id === 'missing') return notFound();
          if (params.id === 'legacy') return redirect('/users/modern', 302);
          return {
            id: params.id,
            tab: query.get('tab') ?? 'overview',
          };
        },
        component: ({ props }: any) => (
          <main>
            User {props.id} ({props.tab})
          </main>
        ),
      },
    ],
  });

  it('renders on-demand SSR routes and handles notFound/redirect', async () => {
    const okRes = await handler(new Request('https://example.com/users/42?tab=posts'));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('text/html');
    const html = await okRes.text();
    expect(html).toContain('User ');
    expect(html).toContain('42');
    expect(html).toContain('posts');

    const notFoundRes = await handler(new Request('https://example.com/users/missing'));
    expect(notFoundRes.status).toBe(404);
    const notFoundHtml = await notFoundRes.text();
    expect(notFoundHtml).toContain('"status":404');

    const redirectRes = await handler(new Request('https://example.com/users/legacy'));
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.headers.get('location')).toBe('/users/modern');

    const unmatchedRes = await handler(new Request('https://example.com/unknown'));
    expect(unmatchedRes.status).toBe(404);
  });

  it('adapts Fetch handler for Node, Cloudflare, Vercel, and Netlify', async () => {
    // Cloudflare
    const cf = createCloudflareAdapter(handler);
    const cfRes = await cf.fetch(new Request('https://example.com/users/cf'));
    expect(cfRes.status).toBe(200);

    // Vercel
    const vercel = createVercelAdapter(handler);
    const vercelRes = await vercel.GET(new Request('https://example.com/users/vc'));
    expect(vercelRes.status).toBe(200);

    // Netlify
    const netlify = createNetlifyAdapter(handler);
    const netlifyRes = await netlify(new Request('https://example.com/users/nf'));
    expect(netlifyRes.status).toBe(200);

    // Node
    const nodeListener = createNodeAdapter(handler);
    const resHeaders: Record<string, string> = {};
    let resBody = '';
    const mockRes: any = {
      statusCode: 0,
      setHeader: (k: string, v: string) => {
        resHeaders[k.toLowerCase()] = v;
      },
      end: (body: string) => {
        resBody = body;
      },
    };
    await nodeListener(
      {
        url: '/users/node?tab=settings',
        method: 'GET',
        headers: { host: 'localhost:3000' },
        socket: {},
      } as any,
      mockRes,
    );
    expect(mockRes.statusCode).toBe(200);
    expect(resHeaders['content-type']).toContain('text/html');
    expect(resBody).toContain('settings');
  });

  it('serves JSON page data for client-side SSR navigation via /_sendary/data', async () => {
    const okData = await handler(
      new Request('https://example.com/_sendary/data?path=%2Fusers%2F42%3Ftab%3Dlikes'),
    );
    expect(okData.status).toBe(200);
    expect(okData.headers.get('content-type')).toContain('application/json');
    expect(okData.headers.get('cache-control')).toBe('no-store');
    expect(await okData.json()).toEqual({
      props: { id: '42', tab: 'likes' },
      status: 200,
    });

    const missingData = await handler(
      new Request('https://example.com/_sendary/data?path=%2Fusers%2Fmissing'),
    );
    expect(missingData.status).toBe(404);
    expect(await missingData.json()).toEqual({ props: {}, status: 404 });

    const redirectData = await handler(
      new Request('https://example.com/_sendary/data?path=%2Fusers%2Flegacy'),
    );
    expect(redirectData.status).toBe(200);
    expect(await redirectData.json()).toEqual({
      props: {},
      status: 302,
      redirect: '/users/modern',
    });

    const unmatchedData = await handler(
      new Request('https://example.com/_sendary/data?path=%2Funknown'),
    );
    expect(unmatchedData.status).toBe(404);
    expect(await unmatchedData.json()).toEqual({ props: {}, status: 404 });
  });

  it('serves static files before SSR fallback when createNodeAdapter receives staticDir', async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const { PassThrough } = await import('node:stream');

    const staticDir = await mkdtemp(join(tmpdir(), 'sendary-static-adapter-'));
    try {
      await mkdir(join(staticDir, 'about'), { recursive: true });
      await writeFile(join(staticDir, 'index.html'), '<h1>Static Home</h1>');
      await writeFile(join(staticDir, 'about', 'index.html'), '<h1>Static About</h1>');

      const listener = createNodeAdapter(handler, { staticDir });

      const runMockRequest = async (reqUrl: string) => {
        const resHeaders: Record<string, string> = {};
        const stream = new PassThrough();
        const chunks: Buffer[] = [];
        stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        const mockRes: any = Object.assign(stream, {
          statusCode: 0,
          setHeader: (k: string, v: string) => {
            resHeaders[k.toLowerCase()] = v;
          },
        });
        await listener(
          {
            url: reqUrl,
            method: 'GET',
            headers: { host: 'localhost:3000' },
            socket: {},
          } as any,
          mockRes,
        );
        return {
          statusCode: mockRes.statusCode,
          headers: resHeaders,
          body: Buffer.concat(chunks).toString('utf-8'),
        };
      };

      const home = await runMockRequest('/');
      expect(home.statusCode).toBe(200);
      expect(home.headers['content-type']).toContain('text/html');
      expect(home.body).toContain('Static Home');

      const about = await runMockRequest('/about');
      expect(about.statusCode).toBe(200);
      expect(about.body).toContain('Static About');

      // Falls through to SSR handler for dynamic route
      const ssr = await runMockRequest('/users/99?tab=bio');
      expect(ssr.statusCode).toBe(200);
      expect(ssr.body).toContain('bio');

      // Rejects path traversal attempts and falls through to 404
      const traversal = await runMockRequest('/../package.json');
      expect(traversal.statusCode).toBe(404);
    } finally {
      await rm(staticDir, { recursive: true, force: true });
    }
  });

  it('passes isDataRequest and responseHeaders, applies default headers/onResponse, and generates Vercel rewrites', async () => {
    const itemRoute = convertToRegex('/c/[id].tsx');
    const seenDataFlags: boolean[] = [];

    const customHandler = createRequestHandler({
      headers: {
        'cache-control': 'private, no-store',
        vary: 'Cookie',
        'x-frame-options': 'DENY',
      },
      onResponse: (res) => {
        const nextHeaders = new Headers(res.headers);
        nextHeaders.set('x-powered-hook', 'sendary');
        return new Response(res.body, {
          status: res.status,
          statusText: res.statusText,
          headers: nextHeaders,
        });
      },
      routes: [
        {
          manifest: {
            path: '/c/[id].tsx',
            originalPath: '/c/[id].tsx',
            regexp: itemRoute.regex,
            params: itemRoute.params,
            buildPath: '',
            buildServerPath: '',
          },
          getServerSideProps: async ({ params, isDataRequest, responseHeaders }) => {
            seenDataFlags.push(isDataRequest);
            responseHeaders.set('x-route-id', String(params.id));
            return { id: params.id, fromData: isDataRequest };
          },
          component: ({ props }: any) => <div>{props.id}</div>,
        },
      ],
    });

    const docRes = await customHandler(new Request('https://example.com/c/abc'));
    expect(docRes.status).toBe(200);
    expect(docRes.headers.get('cache-control')).toBe('private, no-store');
    expect(docRes.headers.get('vary')).toBe('Cookie');
    expect(docRes.headers.get('x-frame-options')).toBe('DENY');
    expect(docRes.headers.get('x-route-id')).toBe('abc');
    expect(docRes.headers.get('x-powered-hook')).toBe('sendary');

    const dataRes = await customHandler(
      new Request('https://example.com/_sendary/data?path=%2Fc%2Fabc'),
    );
    expect(dataRes.status).toBe(200);
    expect(dataRes.headers.get('x-route-id')).toBe('abc');
    expect(dataRes.headers.get('x-frame-options')).toBe('DENY');
    expect(await dataRes.json()).toEqual({
      props: { id: 'abc', fromData: true },
      status: 200,
    });
    expect(seenDataFlags).toEqual([false, true]);

    const vercelAdapter = createVercelAdapter(customHandler, {
      headers: { 'x-adapter-header': 'vercel' },
    });
    const vercelRes = await vercelAdapter.GET(new Request('https://example.com/c/xyz'));
    expect(vercelRes.headers.get('x-adapter-header')).toBe('vercel');

    expect(
      createVercelRewrites(
        ['/index.tsx', '/c/[id].tsx', '/docs/[...slug].tsx'],
        ['/api/health.ts'],
      ),
    ).toEqual([
      { source: '/_sendary/data', destination: '/api/ssr' },
      { source: '/', destination: '/api/ssr' },
      { source: '/c/:id', destination: '/api/ssr' },
      { source: '/docs/:slug*', destination: '/api/ssr' },
      { source: '/api/health', destination: '/api/ssr' },
    ]);

    expect(
      findMissingVercelRewrites(
        {
          rewrites: [
            { source: '/', destination: '/api/ssr' },
            { source: '/_sendary/data', destination: '/api/ssr' },
          ],
        },
        createVercelRewrites(['/index.tsx', '/c/[id].tsx']),
      ),
    ).toEqual([{ source: '/c/:id', destination: '/api/ssr' }]);
  });

  it('delegates static assets to env.ASSETS in createCloudflareAdapter and falls through on 404 or /_sendary/data', async () => {
    const cf = createCloudflareAdapter(handler);
    const assetRequests: string[] = [];
    const env = {
      ASSETS: {
        async fetch(req: Request | string) {
          const url = typeof req === 'string' ? req : req.url;
          assetRequests.push(new URL(url).pathname);
          if (new URL(url).pathname === '/about') {
            return new Response('<h1>Static About</h1>', {
              status: 200,
              headers: { 'content-type': 'text/html' },
            });
          }
          return new Response('Not Found', { status: 404 });
        },
      },
    };

    // Static asset served by env.ASSETS
    const staticRes = await cf.fetch(new Request('https://example.com/about'), env, {});
    expect(staticRes.status).toBe(200);
    expect(await staticRes.text()).toContain('Static About');

    // SSR route falls through when env.ASSETS returns 404
    const ssrRes = await cf.fetch(new Request('https://example.com/users/7'), env, {});
    expect(ssrRes.status).toBe(200);
    expect(await ssrRes.text()).toContain('7');

    // /_sendary/data bypasses env.ASSETS
    const dataRes = await cf.fetch(
      new Request('https://example.com/_sendary/data?path=%2Fusers%2F7'),
      env,
      {},
    );
    expect(dataRes.status).toBe(200);
    expect(assetRequests).toEqual(['/about', '/users/7']);

    // assets: false disables env.ASSETS lookup
    const cfNoAssets = createCloudflareAdapter(handler, { assets: false });
    const skippedRes = await cfNoAssets.fetch(
      new Request('https://example.com/about'),
      env,
      {},
    );
    expect(skippedRes.status).toBe(404);
    expect(assetRequests).toEqual(['/about', '/users/7']);
  });

  it('generates Netlify Function v2 config and platform _redirects rules for SPA routes', async () => {
    const netlify = createNetlifyAdapter(handler);
    const res = await netlify(new Request('https://example.com/users/nf2'), {
      geo: { country: { code: 'KR' } },
    });
    expect(res.status).toBe(200);

    expect(
      createNetlifyFunctionConfig(
        ['/index.tsx', '/users/[id].tsx', '/docs/[...slug].tsx', '/blog/[[...path]].tsx'],
        ['/api/health.ts'],
      ),
    ).toEqual({
      path: [
        '/_sendary/data',
        '/',
        '/users/:id',
        '/docs/*',
        '/blog',
        '/blog/*',
        '/api/health',
      ],
      preferStatic: true,
    });

    const spaRules = createSpaRedirectRules([
      '/static',
      '/[project]/settings.tsx',
      '/docs/[[...slug]].tsx',
    ]);
    expect(spaRules).toEqual([
      {
        source: '/:project/settings',
        destination: '/_spa/__project__/settings.html',
        status: 200,
      },
      { source: '/docs', destination: '/_spa/docs/__slug__.html', status: 200 },
      { source: '/docs/*', destination: '/_spa/docs/__slug__.html', status: 200 },
    ]);

    expect(
      findMissingRedirectRules(
        `# existing rules\n/:project/settings /_spa/__project__/settings.html 200\n`,
        spaRules,
      ),
    ).toEqual([
      { source: '/docs', destination: '/_spa/docs/__slug__.html', status: 200 },
      { source: '/docs/*', destination: '/_spa/docs/__slug__.html', status: 200 },
    ]);
  });
});
