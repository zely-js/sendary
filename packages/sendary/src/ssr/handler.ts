import type { PageManifest } from '$sendary-manifest';
import { DefaultError } from '~/client/components/_error';
import { DefaultLayout } from '~/client/components/_layout';
import { findMatchingRoute, findPage } from '~/utils/find';
import { matchUrlToRoute } from '~/utils/params';
import { normalizeRouteKey } from '~/utils/url';
import { serverRendering } from '~/vite/builder/ssr';
import {
  API_HTTP_METHODS,
  ApiHttpMethod,
  ApiRouteContext,
  ApiRouteHandlers,
  isNotFoundResult,
  isRedirectResult,
  SendaryErrorComponent,
  SendaryLayout,
  SendaryPage,
  ServerSidePropsFC,
} from '~/vite/type';

export interface DynamicRouteEntry {
  manifest: PageManifest;
  component: SendaryPage;
  layouts?: SendaryLayout[];
  getServerSideProps?: ServerSidePropsFC;
  cssFiles?: string[];
  scripts?: string[];
}

export interface ApiRouteManifest {
  path: string;
  regexp: RegExp;
  params: string[];
  catchAllParams?: string[];
  optionalCatchAllParams?: string[];
}

export interface ApiRouteEntry {
  manifest: ApiRouteManifest;
  handlers: ApiRouteHandlers;
}

export interface RequestHandlerOptions {
  routes?: DynamicRouteEntry[];
  apiRoutes?: ApiRouteEntry[];
  template?: string;
  ErrorComponent?: SendaryErrorComponent;
  DefaultLayoutComponent?: SendaryLayout;
  base?: string;
}

export type FetchHandler = (request: Request) => Promise<Response>;

/**
 * Extracts supported HTTP method handlers (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`)
 * from an API route module namespace.
 */
export function extractApiHandlers(mod: Record<string, unknown>): ApiRouteHandlers {
  const handlers: ApiRouteHandlers = {};
  for (const method of API_HTTP_METHODS) {
    const fn = mod[method];
    if (typeof fn === 'function') {
      handlers[method] = fn as ApiRouteHandlers[typeof method];
    }
  }
  return handlers;
}

/**
 * Dispatches an incoming Fetch `Request` to a matching API route entry.
 * Returns `null` when no API route matches the given `pathname`.
 */
export async function dispatchApiRoute(
  request: Request,
  pathname: string,
  apiRoutes: ApiRouteEntry[],
): Promise<Response | null> {
  if (apiRoutes.length === 0) return null;

  const matchedManifest = findMatchingRoute(
    pathname,
    apiRoutes.map((entry) => entry.manifest),
  );
  if (!matchedManifest) return null;

  const entry = apiRoutes.find((item) => item.manifest.path === matchedManifest.path);
  if (!entry) return null;

  const method = (request.method || 'GET').toUpperCase() as ApiHttpMethod;
  const definedMethods = API_HTTP_METHODS.filter(
    (m) => typeof entry.handlers[m] === 'function',
  );
  const allowedSet = new Set<string>(definedMethods);
  if (allowedSet.has('GET')) {
    allowedSet.add('HEAD');
  }
  if (definedMethods.length > 0) {
    allowedSet.add('OPTIONS');
  }
  const allowHeader = Array.from(allowedSet).join(', ');

  const url = new URL(request.url, 'http://localhost');
  const params =
    matchUrlToRoute(pathname, {
      regex: matchedManifest.regexp,
      params: matchedManifest.params,
      catchAllParams: matchedManifest.catchAllParams,
      optionalCatchAllParams: matchedManifest.optionalCatchAllParams,
    }) ?? {};

  const ctx: ApiRouteContext = {
    request,
    params,
    pathname,
    query: url.searchParams,
    headers: request.headers,
  };

  const handler = entry.handlers[method];
  if (typeof handler === 'function') {
    return await handler(ctx);
  }

  if (method === 'HEAD' && typeof entry.handlers.GET === 'function') {
    const getResponse = await entry.handlers.GET(ctx);
    return new Response(null, {
      status: getResponse.status,
      statusText: getResponse.statusText,
      headers: getResponse.headers,
    });
  }

  if (method === 'OPTIONS' && definedMethods.length > 0) {
    return new Response(null, {
      status: 204,
      headers: {
        allow: allowHeader,
      },
    });
  }

  return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
    status: 405,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...(allowHeader ? { allow: allowHeader } : {}),
    },
  });
}

const DEFAULT_TEMPLATE =
  '<!doctype html><html><head><meta charset="utf-8" /></head><body><div id="_app"></div></body></html>';

function stripBasePath(pathname: string, base?: string): string {
  if (!base || base === '/' || base === './') return pathname;
  const cleaned = base.replace(/^\/+|\/+$/g, '');
  if (!cleaned) return pathname;
  const prefix = `/${cleaned}`;
  if (pathname === prefix || pathname === `${prefix}/`) return '/';
  if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  return pathname;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/**
 * Creates a standard Fetch-API `(request: Request) => Promise<Response>` handler
 * for hybrid SSR / on-demand routes and client-side SSR data requests.
 */
export function createRequestHandler(options: RequestHandlerOptions): FetchHandler {
  const routes = options.routes ?? [];
  const apiRoutes = options.apiRoutes ?? [];
  const template = options.template ?? DEFAULT_TEMPLATE;
  const ErrorComponent = options.ErrorComponent ?? DefaultError;
  const fallbackLayout = options.DefaultLayoutComponent ?? DefaultLayout;
  const manifests = routes.map((r) => r.manifest);
  const routeByPath = new Map(routes.map((r) => [r.manifest.path, r]));

  return async function handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url, 'http://localhost');
    const strippedPathname = stripBasePath(url.pathname, options.base);
    const isDataRequest = normalizeRouteKey(strippedPathname) === '/_sendary/data';

    if (!isDataRequest && apiRoutes.length > 0) {
      const apiPathname = normalizeRouteKey(strippedPathname);
      const apiResponse = await dispatchApiRoute(request, apiPathname, apiRoutes);
      if (apiResponse) {
        return apiResponse;
      }
    }

    const targetUrl = isDataRequest
      ? new URL(url.searchParams.get('path') || '/', url.origin)
      : url;
    const pathname = normalizeRouteKey(stripBasePath(targetUrl.pathname, options.base));
    const matchedManifest = findPage(pathname, manifests);

    if (!matchedManifest) {
      if (isDataRequest) {
        return jsonResponse({ props: {}, status: 404 }, 404);
      }

      const html = serverRendering(ErrorComponent, {
        Layout: fallbackLayout,
        props: { status: 404, message: 'Page not found' },
        template,
        cssFiles: [],
        staticManifest: {},
        path: pathname,
        scripts: [],
        base: options.base,
        status: 404,
      });
      return new Response(html, {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    const entry = routeByPath.get(matchedManifest.path)!;
    const params =
      matchUrlToRoute(pathname, {
        regex: matchedManifest.regexp,
        params: matchedManifest.params,
        catchAllParams: matchedManifest.catchAllParams,
        optionalCatchAllParams: matchedManifest.optionalCatchAllParams,
      }) ?? {};

    let pageProps: any = {};

    if (entry.getServerSideProps) {
      const result = await entry.getServerSideProps({
        request,
        params,
        pathname,
        query: targetUrl.searchParams,
        headers: request.headers,
      });

      if (isNotFoundResult(result)) {
        if (isDataRequest) {
          return jsonResponse({ props: {}, status: 404 }, 404);
        }

        const html = serverRendering(ErrorComponent, {
          Layout: fallbackLayout,
          props: { status: 404, message: 'Page not found' },
          template,
          cssFiles: [],
          staticManifest: {},
          path: pathname,
          scripts: [],
          base: options.base,
          status: 404,
        });
        return new Response(html, {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      if (isRedirectResult(result)) {
        if (isDataRequest) {
          return jsonResponse(
            {
              props: {},
              status: result.redirect.status ?? 307,
              redirect: result.redirect.destination,
            },
            200,
          );
        }

        return new Response(null, {
          status: result.redirect.status ?? 307,
          headers: { location: result.redirect.destination },
        });
      }

      pageProps = result ?? {};
    }

    if (isDataRequest) {
      return jsonResponse({ props: pageProps, status: 200 }, 200);
    }

    const html = serverRendering(entry.component, {
      Layouts: entry.layouts?.length ? entry.layouts : [fallbackLayout],
      props: { props: pageProps, params },
      template,
      cssFiles: entry.cssFiles ?? [],
      staticManifest: {},
      path: pathname,
      scripts: entry.scripts ?? [],
      base: options.base,
    });

    return new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };
}
