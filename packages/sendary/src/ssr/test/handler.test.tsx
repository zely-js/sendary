import React from 'react';
import { describe, expect, it } from 'vitest';

import { convertToRegex } from '~/utils/urlPath';
import { notFound, redirect } from '~/vite/type';
import { createRequestHandler } from '../handler';
import {
  createCloudflareAdapter,
  createNetlifyAdapter,
  createNodeAdapter,
  createVercelAdapter,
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
});
