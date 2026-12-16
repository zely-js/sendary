import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FetchHandler } from './handler';

/**
 * Adapts a Fetch-API Sendary handler to Node's `http.createServer` callback.
 */
export function createNodeAdapter(handler: FetchHandler) {
  return async function nodeListener(req: IncomingMessage, res: ServerResponse) {
    const protocol = (req.socket as any)?.encrypted ? 'https' : 'http';
    const host = req.headers.host || 'localhost';
    const url = new URL(req.url || '/', `${protocol}://${host}`);

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }

    const request = new Request(url.toString(), {
      method: req.method || 'GET',
      headers,
    });

    const response = await handler(request);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const body = await response.text();
    res.end(body);
  };
}

/**
 * Adapts a Fetch-API Sendary handler for Cloudflare Workers.
 */
export function createCloudflareAdapter(handler: FetchHandler) {
  return {
    async fetch(request: Request): Promise<Response> {
      return handler(request);
    },
  };
}

/**
 * Adapts a Fetch-API Sendary handler for Vercel Edge / Serverless Functions.
 */
export function createVercelAdapter(handler: FetchHandler) {
  return {
    GET: (request: Request) => handler(request),
    HEAD: (request: Request) => handler(request),
    fetch: (request: Request) => handler(request),
  };
}

/**
 * Adapts a Fetch-API Sendary handler for Netlify Functions v2.
 */
export function createNetlifyAdapter(handler: FetchHandler) {
  return async function netlifyHandler(request: Request): Promise<Response> {
    return handler(request);
  };
}
