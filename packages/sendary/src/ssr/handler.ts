import type { PageManifest } from '$sendary-manifest';
import { DefaultError } from '~/client/components/_error';
import { DefaultLayout } from '~/client/components/_layout';
import { findPage } from '~/utils/find';
import { matchUrlToRoute } from '~/utils/params';
import { normalizeRouteKey } from '~/utils/url';
import { serverRendering } from '~/vite/builder/ssr';
import {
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

export interface RequestHandlerOptions {
  routes: DynamicRouteEntry[];
  template?: string;
  ErrorComponent?: SendaryErrorComponent;
  DefaultLayoutComponent?: SendaryLayout;
  base?: string;
}

export type FetchHandler = (request: Request) => Promise<Response>;

const DEFAULT_TEMPLATE =
  '<!doctype html><html><head><meta charset="utf-8" /></head><body><div id="_app"></div></body></html>';

/**
 * Creates a standard Fetch-API `(request: Request) => Promise<Response>` handler
 * for hybrid SSR / on-demand routes.
 */
export function createRequestHandler(options: RequestHandlerOptions): FetchHandler {
  const template = options.template ?? DEFAULT_TEMPLATE;
  const ErrorComponent = options.ErrorComponent ?? DefaultError;
  const fallbackLayout = options.DefaultLayoutComponent ?? DefaultLayout;
  const manifests = options.routes.map((r) => r.manifest);
  const routeByPath = new Map(options.routes.map((r) => [r.manifest.path, r]));

  return async function handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url, 'http://localhost');
    const pathname = normalizeRouteKey(url.pathname);
    const matchedManifest = findPage(pathname, manifests);

    if (!matchedManifest) {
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
        query: url.searchParams,
        headers: request.headers,
      });

      if (isNotFoundResult(result)) {
        const html = serverRendering(ErrorComponent, {
          Layout: fallbackLayout,
          props: { status: 404, message: 'Page not found' },
          template,
          cssFiles: [],
          staticManifest: {},
          path: pathname,
          scripts: [],
          base: options.base,
        });
        return new Response(html, {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      if (isRedirectResult(result)) {
        return new Response(null, {
          status: result.redirect.status ?? 307,
          headers: { location: result.redirect.destination },
        });
      }

      pageProps = result ?? {};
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
