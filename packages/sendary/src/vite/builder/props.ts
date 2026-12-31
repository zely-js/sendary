import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
} from '~/compiler/constants';
import { SendaryI18nConfig } from '~/config/types';
import { compilePages } from '~/core/routing';
import { randomString16 } from '~/utils/random';
import { Spinner } from '~/utils/spinner';
import { normalizeRouteKey } from '~/utils/url';
import { isSpecialRouteKey } from '~/utils/urlPath';
import { isNotFoundResult, isRedirectResult, RedirectResult } from '../type';

import {
  getDefaultConcurrency,
  getStaticParams,
  replaceParamsInRoute,
  runWithConcurrency,
} from './shared';

/**
 * Runs `getStaticParams` and `getStaticProps` for every page and writes the result to `data/`.
 * https://sendary.vercel.app/docs/static-props
 */
export async function createStaticProps(
  pages: Awaited<ReturnType<typeof compilePages>>,
  outdir: string,
  options?: {
    paramsCache?: Map<string, Record<string, string>[] | null>;
    concurrency?: number;
    notFoundRoutes?: Set<string>;
    redirects?: Map<string, RedirectResult['redirect']>;
    i18n?: SendaryI18nConfig;
  },
) {
  const startTime = performance.now();
  const staticManifest: Record<string, string | null> = {};
  const concurrency = options?.concurrency ?? getDefaultConcurrency();

  const spinner = new Spinner();

  spinner.message = 'Generating static data';
  spinner.start();

  const pageNames = Object.keys(pages);
  const tasks: Array<{
    pageName: string;
    data: Record<string, any>;
    params: Record<string, string> | null;
    locale?: string;
  }> = [];

  const i18n = options?.i18n;
  const i18nLocales = i18n?.locales?.length
    ? Array.from(new Set([i18n.defaultLocale, ...i18n.locales]))
    : undefined;

  for (const pageName of pageNames) {
    if (isSpecialRouteKey(pageName)) {
      staticManifest[pageName] = null;
      continue;
    }
    spinner.message = `Generating static data - collecting pages (${pageName})`;

    const page = pages[pageName];
    if (page.renderMode === 'spa') {
      continue;
    }
    const moduleUrl = pathToFileURL(page.server).href;
    const data = await import(moduleUrl);
    if (data[PAGE_DYNAMIC_EXPORT] === true || data[PAGE_SERVER_SIDE_DATA_FUNCTION]) {
      continue;
    }
    const locale = page.locale ?? i18n?.defaultLocale;
    const paramsCtx = i18n
      ? { locale, defaultLocale: i18n.defaultLocale, locales: i18nLocales }
      : undefined;
    const paramsList = await getStaticParams(
      pageName,
      data,
      'An error occurred while building the page. - Static params function must return array.',
      paramsCtx,
    );
    options?.paramsCache?.set(pageName, paramsList);

    for (const params of paramsList ?? [null]) {
      tasks.push({ pageName, data, params, locale });
    }
  }

  await runWithConcurrency(
    tasks,
    concurrency,
    async ({ pageName, data, params, locale }) => {
      const originalURL = replaceParamsInRoute(pageName, params ?? {});
      const routeKey =
        pageName === '[layout]' || pageName === '[error]'
          ? pageName
          : normalizeRouteKey(originalURL);

      spinner.message = `Generating static data - ${originalURL}`;

      if (!data[PAGE_STATIC_DATA_FUNCTION]) {
        staticManifest[routeKey] = null;
        return;
      }

      const staticProps = await data[PAGE_STATIC_DATA_FUNCTION]({
        params: params ?? {},
        pathname: routeKey,
        mode: 'production',
        ...(i18n
          ? { locale, defaultLocale: i18n.defaultLocale, locales: i18nLocales }
          : {}),
      });

      if (isNotFoundResult(staticProps)) {
        options?.notFoundRoutes?.add(routeKey);
        return;
      }

      if (isRedirectResult(staticProps)) {
        options?.redirects?.set(routeKey, staticProps.redirect);
        return;
      }

      const random = randomString16();
      const outStaticPage = join(outdir, 'data', `${random}.json`);

      await mkdir(dirname(outStaticPage), { recursive: true });

      staticManifest[routeKey] = random;

      await writeFile(outStaticPage, JSON.stringify(staticProps));
    },
  );

  await mkdir(join(outdir, 'data'), { recursive: true });
  await writeFile(join(outdir, 'data', 'manifest.json'), JSON.stringify(staticManifest));

  spinner.stop(
    `Static props generated. (${((performance.now() - startTime) / 1000).toFixed(2)}s)`,
  );

  return staticManifest;
}
