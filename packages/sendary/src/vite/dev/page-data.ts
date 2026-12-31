import type { IncomingMessage, ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import type { PageManifest } from '$sendary-manifest';

import {
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from '~/compiler/constants';
import type { SendaryI18nConfig } from '~/config/types';
import { debug } from '~/logger';
import { nodeRequestToFetchRequest } from '~/ssr/adapters';
import { matchUrlToRoute } from '~/utils/params';
import { encodeJSON, normalizeRouteKey } from '~/utils/url';
import { isNotFoundResult, isRedirectResult, ServerModule } from '../type';

function sendDataResult(res: ServerResponse, data: unknown): boolean {
  if (isNotFoundResult(data)) {
    res.end(JSON.stringify({ props: {}, status: 404 }));
    return true;
  }

  if (isRedirectResult(data)) {
    res.end(
      JSON.stringify({
        props: {},
        status: data.redirect.status ?? 307,
        redirect: data.redirect.destination,
      }),
    );
    return true;
  }

  return false;
}

/**
 * Creates the Vite dev middleware that serves `/.sendary/__page_data` JSON
 * payloads for both SSG (`getStaticProps`) and SSR (`getServerSideProps`) routes.
 */
export function createPageDataMiddleware(
  findPage: (url: string) => PageManifest | null,
  getI18n?: () => SendaryI18nConfig | undefined,
) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const page = url.searchParams.get('page') || '/';

    debug(`Requested "${page}"`);

    if (page === '$IS_CONNECTED$') {
      return res.end(JSON.stringify({ connected: true }));
    }

    const clientURL = new URL(page, 'http://localhost');
    const pageManifest = findPage(clientURL.pathname);
    const routeKey = normalizeRouteKey(clientURL.pathname);

    res.setHeader('Content-Type', 'application/json');

    if (!pageManifest?.buildServerPath) {
      return res.end(JSON.stringify({ props: {}, status: 404 }));
    }

    if (pageManifest.renderMode === 'spa') {
      return res.end(JSON.stringify({ props: {}, status: 200 }));
    }

    try {
      const moduleUrl = pathToFileURL(pageManifest.buildServerPath).href;
      const serverModule: ServerModule = await import(`${moduleUrl}?v=${Date.now()}`);

      const params = matchUrlToRoute(clientURL.pathname, {
        regex: pageManifest.regexp,
        params: pageManifest.params,
        catchAllParams: pageManifest.catchAllParams,
        optionalCatchAllParams: pageManifest.optionalCatchAllParams,
      });

      let data: any = {};
      const i18n = getI18n?.();
      const i18nCtx = i18n
        ? {
            locale: pageManifest.locale ?? i18n.defaultLocale,
            defaultLocale: i18n.defaultLocale,
            locales: Array.from(new Set([i18n.defaultLocale, ...i18n.locales])),
          }
        : undefined;

      if (serverModule[PAGE_SERVER_SIDE_DATA_FUNCTION]) {
        const protocol = (req.socket as any)?.encrypted ? 'https' : 'http';
        const host = req.headers.host || 'localhost';
        const targetUrl = new URL(
          `${clientURL.pathname}${clientURL.search}`,
          `${protocol}://${host}`,
        );
        const request = await nodeRequestToFetchRequest(req, targetUrl);
        const responseHeaders = new Headers();

        data = await serverModule[PAGE_SERVER_SIDE_DATA_FUNCTION]({
          request,
          params: params ?? {},
          pathname: routeKey,
          query: clientURL.searchParams,
          headers: request.headers,
          isDataRequest: true,
          responseHeaders,
          ...(i18nCtx ?? {}),
        });

        responseHeaders.forEach((value, key) => {
          res.setHeader(key, value);
        });

        if (sendDataResult(res, data)) return;
        return res.end(JSON.stringify({ props: data ?? {}, status: 200 }));
      }

      if (serverModule[PAGE_STATIC_PARAMS_FUNCTION]) {
        const availableParams = await serverModule[PAGE_STATIC_PARAMS_FUNCTION](i18nCtx);
        const valid = availableParams.some((allowedParams) =>
          isDeepStrictEqual(encodeJSON(allowedParams), params),
        );

        if (!valid) {
          return res.end(JSON.stringify({ props: {}, status: 404 }));
        }
      }

      if (serverModule[PAGE_STATIC_DATA_FUNCTION]) {
        data = await serverModule[PAGE_STATIC_DATA_FUNCTION]({
          params: params ?? {},
          pathname: routeKey,
          mode: 'development',
          ...(i18nCtx ?? {}),
        });

        if (sendDataResult(res, data)) return;
      }

      res.end(JSON.stringify({ props: data, status: 200 }));
      debug(`Request ended "${page}"`);
    } catch (e) {
      console.error(e);
      res.end(
        JSON.stringify({
          message: 'Internal Server Error',
          detail: e instanceof Error ? e.message : String(e),
          stack: e instanceof Error ? e.stack : undefined,
          status: 500,
        }),
      );
    }
  };
}
