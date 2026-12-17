import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import type { FetchHandler } from './handler';

export interface NodeAdapterOptions {
  /**
   * Optional directory containing pre-rendered static HTML and client assets (e.g. `dist`).
   * Matching static files are served directly before falling through to the SSR handler.
   */
  staticDir?: string;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function resolveStaticFile(staticRoot: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const trimmed = decoded.replace(/^\/+/, '');
  const candidates: string[] = [];

  if (!trimmed) {
    candidates.push(resolve(staticRoot, 'index.html'));
  } else {
    candidates.push(resolve(staticRoot, trimmed));
    if (!extname(trimmed)) {
      candidates.push(resolve(staticRoot, trimmed, 'index.html'));
      candidates.push(resolve(staticRoot, `${trimmed.replace(/\/+$/, '')}.html`));
    }
  }

  const rootPrefix = staticRoot.endsWith(sep) ? staticRoot : `${staticRoot}${sep}`;

  for (const candidate of candidates) {
    if (candidate !== staticRoot && !candidate.startsWith(rootPrefix)) {
      continue;
    }
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return null;
}

/**
 * Adapts a Fetch-API Sendary handler to Node's `http.createServer` callback.
 * When `options.staticDir` is provided, pre-rendered SSG files and static assets
 * are served first before falling through to the SSR handler.
 */
export function createNodeAdapter(handler: FetchHandler, options?: NodeAdapterOptions) {
  const staticRoot = options?.staticDir ? resolve(options.staticDir) : null;

  return async function nodeListener(req: IncomingMessage, res: ServerResponse) {
    const protocol = (req.socket as any)?.encrypted ? 'https' : 'http';
    const host = req.headers.host || 'localhost';
    const url = new URL(req.url || '/', `${protocol}://${host}`);
    const method = (req.method || 'GET').toUpperCase();

    if (staticRoot && (method === 'GET' || method === 'HEAD')) {
      const staticFile = resolveStaticFile(staticRoot, url.pathname);
      if (staticFile) {
        const mime = MIME_TYPES[extname(staticFile).toLowerCase()];
        res.statusCode = 200;
        if (mime) {
          res.setHeader('content-type', mime);
        }
        if (method === 'HEAD') {
          res.end();
          return;
        }
        await new Promise<void>((resolveStream, rejectStream) => {
          const stream = createReadStream(staticFile);
          stream.on('error', rejectStream);
          stream.on('end', resolveStream);
          stream.pipe(res);
        });
        return;
      }
    }

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }

    const request = new Request(url.toString(), {
      method,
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
