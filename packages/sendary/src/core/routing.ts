import { dirname, isAbsolute, join, parse, relative } from 'node:path';
import {
  CompileTarget,
  RenderMode,
  compileApiRouteBatch,
  compilePageBatch,
} from '~/compiler';
import { CompileOptions, SendaryI18nConfig } from '~/config/types';
import { scanApiFiles, scanPageFiles } from '~/utils/fs';
import { prettyURL } from '~/utils/url';
import { isRouteGroupSegment, isSpecialRouteKey } from '~/utils/urlPath';

export type CompiledRouteEntry = {
  server: string;
  client: string;
  renderMode?: RenderMode;
  source?: string;
  dependencies?: string[];
  locale?: string;
  baseRoute?: string;
};

function normalizeRouteForExclude(routeKey: string): string {
  const withoutExt = routeKey.replace(/\.[^/.]+$/, '');
  const segments = withoutExt
    .split('/')
    .filter((seg) => seg !== '' && !isRouteGroupSegment(seg));
  const joined = `/${segments.join('/')}`.replace(/\/index$/, '');
  return joined || '/';
}

function isRouteExcludedFromI18n(
  routeKey: string,
  exclude?: Array<string | RegExp>,
): boolean {
  if (!exclude || exclude.length === 0) return false;
  const normalized = normalizeRouteForExclude(routeKey);
  return exclude.some((pattern) => {
    if (typeof pattern === 'string') {
      const target = pattern.startsWith('/') ? pattern : `/${pattern}`;
      const cleanTarget = target.length > 1 ? target.replace(/\/+$/, '') : target;
      return normalized === cleanTarget || normalized.startsWith(`${cleanTarget}/`);
    }
    return pattern.test(normalized);
  });
}

/**
 * Expands compiled route entries across configured locales without recompiling
 * the underlying page modules.
 */
export function expandRoutesWithI18n(
  pages: Record<string, CompiledRouteEntry>,
  i18n?: SendaryI18nConfig,
): Record<string, CompiledRouteEntry> {
  if (!i18n || !Array.isArray(i18n.locales) || i18n.locales.length === 0) {
    return pages;
  }

  const defaultLocale = i18n.defaultLocale || i18n.locales[0];
  const uniqueLocales = Array.from(new Set([defaultLocale, ...i18n.locales]));
  const expanded: Record<string, CompiledRouteEntry> = {};

  for (const [routeKey, entry] of Object.entries(pages)) {
    if (isSpecialRouteKey(routeKey) || isRouteExcludedFromI18n(routeKey, i18n.exclude)) {
      expanded[routeKey] = entry;
      continue;
    }

    if (!i18n.prefixDefaultLocale) {
      expanded[routeKey] = {
        ...entry,
        locale: defaultLocale,
        baseRoute: routeKey,
      };
    }

    for (const locale of uniqueLocales) {
      if (locale === defaultLocale && !i18n.prefixDefaultLocale) {
        continue;
      }

      const localizedKey = `/${locale}${routeKey.startsWith('/') ? routeKey : `/${routeKey}`}`;
      if (localizedKey in pages || localizedKey in expanded) {
        continue;
      }

      expanded[localizedKey] = {
        ...entry,
        locale,
        baseRoute: routeKey,
      };
    }
  }

  return expanded;
}

export type CompiledApiRouteEntry = {
  server: string;
  source: string;
  dependencies?: string[];
};

/**
 * Resolves single or layered `pagesDir` options into absolute directory paths.
 * Defaults to `[<cwd>/pages]`.
 */
export function resolvePagesDirs(
  pagesDirOption?: string | string[],
  cwd: string = process.cwd(),
): string[] {
  if (!pagesDirOption) {
    return [join(cwd, 'pages')];
  }
  const list = Array.isArray(pagesDirOption) ? pagesDirOption : [pagesDirOption];
  if (list.length === 0) {
    return [join(cwd, 'pages')];
  }
  return list.map((dir) => (isAbsolute(dir) ? dir : join(cwd, dir)));
}

/**
 * Compiles every page under `<cwd>/pages` (or layered `pagesDir` directories)
 * and maps each route to its client and server modules.
 * Later directories override earlier ones when routes collide.
 * https://sendary.vercel.app/docs/routing
 */
export async function compilePages(
  compileOptions?: CompileOptions,
  ignoreAssets: boolean = false,
  target: CompileTarget = 'all',
): Promise<Record<string, CompiledRouteEntry>> {
  const baseDirs = resolvePagesDirs(compileOptions?.pagesDir);
  const routeMap = new Map<string, { file: string; baseDir: string }>();

  for (const baseDir of baseDirs) {
    const pages = scanPageFiles(baseDir, {
      extensions: compileOptions?.extensions,
      ignore: compileOptions?.ignore,
    });

    for (const page of pages) {
      const rel = relative(baseDir, page).replace(/\\/g, '/');
      const pageName = parse(page).name;
      const relDir = dirname(rel).replace(/\\/g, '/');
      const isRootLevel = relDir === '.';
      let name = prettyURL(rel);

      if (pageName === '_layout') {
        name = isRootLevel ? '[layout]' : `[layout]:/${relDir}`;
      } else if (isRootLevel && pageName === '_error') {
        name = '[error]';
      }

      routeMap.set(name, { file: page, baseDir });
    }
  }

  const winningFiles = Array.from(routeMap.values(), (entry) => entry.file);
  const output: Record<string, CompiledRouteEntry> = {};

  const compiledPages = await compilePageBatch(
    winningFiles,
    compileOptions,
    ignoreAssets,
    target,
  );

  for (const [name, entry] of routeMap) {
    output[name] = { ...compiledPages[entry.file], source: entry.file };
  }

  return expandRoutesWithI18n(output, compileOptions?.i18n);
}

/**
 * Compiles every API route under `<cwd>/pages/api` (or layered `pagesDir` directories)
 * into Node ESM modules. Later directories override earlier ones on route collisions.
 */
export async function compileApiRoutes(
  compileOptions?: CompileOptions,
): Promise<Record<string, CompiledApiRouteEntry>> {
  const baseDirs = resolvePagesDirs(compileOptions?.pagesDir);
  const routeMap = new Map<string, { file: string; baseDir: string }>();

  for (const baseDir of baseDirs) {
    const apiFiles = scanApiFiles(baseDir, {
      extensions: compileOptions?.extensions,
      ignore: compileOptions?.ignore,
    });

    for (const file of apiFiles) {
      const rel = relative(baseDir, file).replace(/\\/g, '/');
      const name = prettyURL(rel);
      routeMap.set(name, { file, baseDir });
    }
  }

  const output: Record<string, CompiledApiRouteEntry> = {};
  if (routeMap.size === 0) {
    return output;
  }

  const winningFiles = Array.from(routeMap.values(), (entry) => entry.file);
  const compiled = await compileApiRouteBatch(winningFiles, compileOptions);

  for (const [name, entry] of routeMap) {
    output[name] = {
      ...compiled[entry.file],
      source: entry.file,
    };
  }

  return output;
}
