import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import type { FetchHandler } from './handler';

export interface ServerAdapterRuntimeOptions {
  /**
   * Default HTTP headers appended to every response produced by the adapter
   * when not already set by the handler.
   */
  headers?: HeadersInit;
  /**
   * Optional response middleware invoked after the Sendary handler returns.
   */
  onResponse?: (response: Response, request: Request) => Response | Promise<Response>;
}

export interface NodeAdapterOptions extends ServerAdapterRuntimeOptions {
  /**
   * Optional directory containing pre-rendered static HTML and client assets (e.g. `dist`).
   * Matching static files are served directly before falling through to the SSR handler.
   */
  staticDir?: string;
}

function wrapFetchHandler(
  handler: FetchHandler,
  options?: ServerAdapterRuntimeOptions,
): FetchHandler {
  if (!options?.headers && !options?.onResponse) {
    return handler;
  }

  return async (request: Request): Promise<Response> => {
    let response = await handler(request);
    if (options.headers) {
      const defaults = new Headers(options.headers);
      const nextHeaders = new Headers(response.headers);
      let changed = false;
      defaults.forEach((value, key) => {
        if (!nextHeaders.has(key)) {
          nextHeaders.set(key, value);
          changed = true;
        }
      });
      if (changed) {
        response = new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: nextHeaders,
        });
      }
    }
    if (options.onResponse) {
      response = await options.onResponse(response, request);
    }
    return response;
  };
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

function isTextContentType(contentType: string | null): boolean {
  if (!contentType) return true;
  const lower = contentType.toLowerCase();
  return (
    lower.startsWith('text/') ||
    lower.includes('json') ||
    lower.includes('xml') ||
    lower.includes('javascript') ||
    lower.includes('ecmascript') ||
    lower.includes('x-www-form-urlencoded')
  );
}

/**
 * Converts a Node `IncomingMessage` into a Web Fetch `Request`, forwarding headers
 * and request bodies for non-GET/HEAD requests.
 */
export async function nodeRequestToFetchRequest(
  req: IncomingMessage,
  url: URL,
): Promise<Request> {
  const method = (req.method || 'GET').toUpperCase();
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }

  let body: BodyInit | undefined;
  if (
    method !== 'GET' &&
    method !== 'HEAD' &&
    typeof (req as any)[Symbol.asyncIterator] === 'function'
  ) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    if (chunks.length > 0) {
      body = Buffer.concat(chunks);
    }
  }

  return new Request(url.toString(), {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

/**
 * Writes a Web Fetch `Response` to a Node `ServerResponse`, preserving multiple
 * `Set-Cookie` headers and binary payloads.
 */
export async function writeFetchResponseToNode(
  response: Response,
  res: ServerResponse,
  method = 'GET',
): Promise<void> {
  res.statusCode = response.status;

  const setCookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];

  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie' && setCookies.length > 0) {
      return;
    }
    res.setHeader(key, value);
  });

  if (setCookies.length > 0) {
    res.setHeader('set-cookie', setCookies);
  }

  if (method.toUpperCase() === 'HEAD' || response.body === null) {
    res.end();
    return;
  }

  const contentType = response.headers.get('content-type');
  if (isTextContentType(contentType)) {
    const body = await response.text();
    res.end(body);
  } else {
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  }
}

/**
 * Adapts a Fetch-API Sendary handler to Node's `http.createServer` callback.
 * When `options.staticDir` is provided, pre-rendered SSG files and static assets
 * are served first before falling through to the SSR/API handler.
 */
export function createNodeAdapter(handler: FetchHandler, options?: NodeAdapterOptions) {
  const staticRoot = options?.staticDir ? resolve(options.staticDir) : null;
  const wrappedHandler = wrapFetchHandler(handler, options);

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

    const request = await nodeRequestToFetchRequest(req, url);
    const response = await wrappedHandler(request);
    await writeFetchResponseToNode(response, res, method);
  };
}

/**
 * Adapts a Fetch-API Sendary handler for Cloudflare Workers.
 */
export function createCloudflareAdapter(
  handler: FetchHandler,
  options?: ServerAdapterRuntimeOptions,
) {
  const wrapped = wrapFetchHandler(handler, options);
  return {
    async fetch(request: Request): Promise<Response> {
      return wrapped(request);
    },
  };
}

export interface VercelRewriteRule {
  source: string;
  destination: string;
}

export function isDynamicRoute(route: string): boolean {
  return route.includes('[');
}

function stripPageExtension(route: string): string {
  return route.replace(/\.(tsx|jsx|ts|js|mdx|md)$/i, '');
}

/**
 * Computes the static SPA shell HTML path (e.g. `/_spa/__project__/settings.html`)
 * for a dynamic SPA route (`export const renderMode = 'spa'`).
 */
export function getSpaShellPath(route: string): string {
  const withoutExt = stripPageExtension(route);
  const withoutIndex =
    withoutExt === '/index' ? '/index' : withoutExt.replace(/\/index$/, '');
  const sanitized = withoutIndex
    .replace(/\[\[\.\.\.([^\]]+)\]\]/g, '__$1__')
    .replace(/\[\.\.\.([^\]]+)\]/g, '__$1__')
    .replace(/\[([^\]]+)\]/g, '__$1__');
  const normalized = sanitized.startsWith('/') ? sanitized : `/${sanitized}`;
  return `/_spa${normalized === '/' ? '/index' : normalized}.html`;
}

function toVercelRewriteSource(route: string): string {
  const withoutExt = stripPageExtension(route);
  const withoutIndex = withoutExt === '/index' ? '/' : withoutExt.replace(/\/index$/, '');
  return (
    withoutIndex
      .replace(/\/\[\[\.\.\.([^\]]+)\]\]/g, '/:$1*')
      .replace(/\/\[\.\.\.([^\]]+)\]/g, '/:$1*')
      .replace(/\[([^\]]+)\]/g, ':$1') || '/'
  );
}

/**
 * Converts dynamic SPA routes (`renderMode = 'spa'`) into Vercel static CDN
 * rewrite rules pointing to each route's pre-built `/_spa/*.html` shell.
 */
export function createVercelSpaRewrites(spaRoutes: string[]): VercelRewriteRule[] {
  const rules: VercelRewriteRule[] = [];
  const seen = new Set<string>();
  for (const route of spaRoutes) {
    if (!isDynamicRoute(route)) continue;
    const source = toVercelRewriteSource(route);
    if (seen.has(source)) continue;
    seen.add(source);
    rules.push({ source, destination: getSpaShellPath(route) });
  }
  return rules;
}

/**
 * Converts Sendary SSR/API route patterns into Vercel `vercel.json` rewrite rules.
 */
export function createVercelRewrites(
  routes: string[],
  apiRoutes: string[] = [],
  destination = '/api/ssr',
): VercelRewriteRule[] {
  const rules: VercelRewriteRule[] = [];
  const seen = new Set<string>();
  const pushRule = (source: string) => {
    if (seen.has(source)) return;
    seen.add(source);
    rules.push({ source, destination });
  };

  if (routes.length > 0) {
    pushRule('/_sendary/data');
  }
  for (const route of routes) {
    pushRule(toVercelRewriteSource(route));
  }
  for (const apiRoute of apiRoutes) {
    pushRule(toVercelRewriteSource(apiRoute));
  }
  return rules;
}

/**
 * Returns any expected Vercel rewrite rules whose `source` is missing from a parsed `vercel.json` object.
 */
export function findMissingVercelRewrites(
  vercelConfig:
    | { rewrites?: Array<{ source?: string; destination?: string }> }
    | null
    | undefined,
  expectedRewrites: VercelRewriteRule[],
): VercelRewriteRule[] {
  const configuredSources = new Set(
    (vercelConfig?.rewrites ?? [])
      .map((rule) => rule?.source)
      .filter((source): source is string => typeof source === 'string'),
  );
  return expectedRewrites.filter((rule) => !configuredSources.has(rule.source));
}

/**
 * Adapts a Fetch-API Sendary handler for Vercel Edge / Serverless Functions.
 */
export function createVercelAdapter(
  handler: FetchHandler,
  options?: ServerAdapterRuntimeOptions,
) {
  const wrapped = wrapFetchHandler(handler, options);
  return {
    GET: (request: Request) => wrapped(request),
    POST: (request: Request) => wrapped(request),
    PUT: (request: Request) => wrapped(request),
    PATCH: (request: Request) => wrapped(request),
    DELETE: (request: Request) => wrapped(request),
    HEAD: (request: Request) => wrapped(request),
    OPTIONS: (request: Request) => wrapped(request),
    fetch: (request: Request) => wrapped(request),
  };
}

/**
 * Adapts a Fetch-API Sendary handler for Netlify Functions v2.
 */
export function createNetlifyAdapter(
  handler: FetchHandler,
  options?: ServerAdapterRuntimeOptions,
) {
  const wrapped = wrapFetchHandler(handler, options);
  return async function netlifyHandler(request: Request): Promise<Response> {
    return wrapped(request);
  };
}
