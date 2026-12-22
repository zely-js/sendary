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
  /**
   * Default response headers applied to SSR and API responses (can be overridden per-route).
   */
  headers?: HeadersInit;
  /**
   * Optional hook invoked after a `Response` is produced, allowing header mutation or wrapping.
   */
  onResponse?: (response: Response, request: Request) => Response | Promise<Response>;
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

function mergeHeaders(
  base: HeadersInit | undefined,
  ...extras: Array<HeadersInit | undefined>
): Headers {
  const merged = new Headers(base);
  for (const extra of extras) {
    if (!extra) continue;
    const h = new Headers(extra);
    h.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') {
        merged.append(key, value);
      } else {
        merged.set(key, value);
      }
    });
  }
  return merged;
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = mergeHeaders(
    {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
    extraHeaders,
  );
  return new Response(JSON.stringify(payload), {
    status,
    headers,
  });
}

function applyDefaultHeaders(response: Response, defaultHeaders?: HeadersInit): Response {
  if (!defaultHeaders) return response;
  const defaults = new Headers(defaultHeaders);
  const nextHeaders = new Headers(response.headers);
  let changed = false;
  defaults.forEach((value, key) => {
    if (!nextHeaders.has(key)) {
      nextHeaders.set(key, value);
      changed = true;
    }
  });
  if (!changed) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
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

  const finalize = async (response: Response, request: Request): Promise<Response> => {
    const withDefaults = applyDefaultHeaders(response, options.headers);
    return options.onResponse
      ? await options.onResponse(withDefaults, request)
      : withDefaults;
  };

  return async function handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url, 'http://localhost');
    const strippedPathname = stripBasePath(url.pathname, options.base);
    const isDataRequest = normalizeRouteKey(strippedPathname) === '/_sendary/data';

    if (!isDataRequest && apiRoutes.length > 0) {
      const apiPathname = normalizeRouteKey(strippedPathname);
      const apiResponse = await dispatchApiRoute(request, apiPathname, apiRoutes);
      if (apiResponse) {
        return finalize(apiResponse, request);
      }
    }

    const targetUrl = isDataRequest
      ? new URL(url.searchParams.get('path') || '/', url.origin)
      : url;
    const pathname = normalizeRouteKey(stripBasePath(targetUrl.pathname, options.base));
    const matchedManifest = findPage(pathname, manifests);

    if (!matchedManifest) {
      if (isDataRequest) {
        return finalize(jsonResponse({ props: {}, status: 404 }, 404), request);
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
      return finalize(
        new Response(html, {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
        request,
      );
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
    const responseHeaders = new Headers();

    if (entry.getServerSideProps) {
      const result = await entry.getServerSideProps({
        request,
        params,
        pathname,
        query: targetUrl.searchParams,
        headers: request.headers,
        isDataRequest,
        responseHeaders,
      });

      if (isNotFoundResult(result)) {
        if (isDataRequest) {
          return finalize(
            jsonResponse({ props: {}, status: 404 }, 404, responseHeaders),
            request,
          );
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
        return finalize(
          new Response(html, {
            status: 404,
            headers: mergeHeaders(
              { 'content-type': 'text/html; charset=utf-8' },
              responseHeaders,
            ),
          }),
          request,
        );
      }

      if (isRedirectResult(result)) {
        if (isDataRequest) {
          return finalize(
            jsonResponse(
              {
                props: {},
                status: result.redirect.status ?? 307,
                redirect: result.redirect.destination,
              },
              200,
              responseHeaders,
            ),
            request,
          );
        }

        return finalize(
          new Response(null, {
            status: result.redirect.status ?? 307,
            headers: mergeHeaders(
              { location: result.redirect.destination },
              responseHeaders,
            ),
          }),
          request,
        );
      }

      pageProps = result ?? {};
    }

    if (isDataRequest) {
      return finalize(
        jsonResponse({ props: pageProps, status: 200 }, 200, responseHeaders),
        request,
      );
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

    return finalize(
      new Response(html, {
        status: 200,
        headers: mergeHeaders(
          { 'content-type': 'text/html; charset=utf-8' },
          responseHeaders,
        ),
      }),
      request,
    );
  };
}
