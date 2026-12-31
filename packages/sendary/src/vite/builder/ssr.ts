import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { renderToString } from 'react-dom/server';
import React from 'react';
import { ViteDevServer, Manifest } from 'vite';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
} from '~/compiler/constants';
import { DefaultError } from '~/client/components/_error';
import { DefaultLayout } from '~/client/components/_layout';
import { compilePages } from '~/core/routing';
import { changeExtension } from '~/utils/path';
import { Spinner } from '~/utils/spinner';
import { getUniqueArray } from '~/utils/array';
import { escapeJsonForHtml, normalizeRouteKey } from '~/utils/url';
import { isSpecialRouteKey, resolveLayoutChain } from '~/utils/urlPath';
import { resetIslandCounter } from '~/components/island-counter';
import { runWithSSRContext, SSRRenderContext } from '~/ssr/context';
import { getSpaShellPath, isDynamicRoute } from '~/ssr/adapters';
import { SendaryI18nConfig, TrailingSlashPolicy } from '~/config/types';
import {
  RedirectResult,
  SendaryErrorComponent,
  SendaryLayout,
  SendaryPage,
} from '../type';
import {
  generateHreflangLinks,
  rewriteHtmlLangAndDir,
  stripLocalePrefix,
  withBase,
} from './seo';

import {
  getDefaultConcurrency,
  getStaticParams,
  replaceParamsInRoute,
  runWithConcurrency,
} from './shared';

interface SSRProps {
  Layout?: any;
  Layouts?: any[];
  props: object;
  template: string;
  cssFiles: string[];
  staticManifest: Record<string, string | null>;
  path: string;
  scripts: string[];
  base?: string;
  status?: number;
  locale?: string;
}

export function parsePathname(url: string) {
  return normalizeRouteKey(url);
}

function collectChunkFiles(
  manifest: Manifest,
  entry: string,
  select: (chunk: any) => string | string[] | undefined,
  importsFirst = false,
): string[] {
  const result = new Set<string>();
  const visited = new Set<string>();

  function recurse(key: string) {
    if (visited.has(key)) return;
    visited.add(key);

    const chunk = manifest[key];
    if (!chunk) return;

    const add = () => {
      const selected = select(chunk);
      if (!selected) return;
      for (const file of Array.isArray(selected) ? selected : [selected]) {
        result.add(file);
      }
    };

    if (!importsFirst) add();
    for (const imported of chunk.imports ?? []) recurse(imported);
    if (importsFirst) add();
  }

  recurse(entry);
  return [...result];
}

export function collectCssFiles(manifest: Manifest, entry: string): string[] {
  return collectChunkFiles(manifest, entry, (chunk) => chunk.css);
}

export function collectJavaScriptFiles(manifest: Manifest, entry: string): string[] {
  return collectChunkFiles(manifest, entry, (chunk) => chunk.file, true);
}

function readStaticProps(
  outdir: string,
  staticManifest: Record<string, string | null>,
  route: string,
) {
  const key = normalizeRouteKey(route);
  const file = changeExtension(
    join(outdir, 'data', staticManifest[key] || '_empty'),
    '.json',
  );

  return JSON.parse(readFileSync(file, 'utf-8'));
}

function getHtmlOutput(
  outdir: string,
  route: string,
  params: boolean,
  trailingSlash: TrailingSlashPolicy = 'preserve',
) {
  if (route === '/' || route === '') {
    return join(outdir, 'index.html');
  }
  if (trailingSlash === 'always') {
    return join(outdir, route, 'index.html');
  }
  if (trailingSlash === 'never') {
    return changeExtension(join(outdir, route), '.html');
  }
  return params
    ? changeExtension(join(outdir, route), '.html')
    : join(outdir, route, 'index.html');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HEAD_ELEMENT_RE =
  /<(title|script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>|<(meta|link|base|area|br|col|embed|hr|img|input|param|source|track|wbr)\b[^>]*\/?>|<([a-zA-Z][\w:-]*)\b[^>]*>[\s\S]*?<\/\3>/gi;

function extractHeadDedupKeyFromHtml(tagHtml: string): string | null {
  const keyMatch = tagHtml.match(/\bdata-sendary-head-key=(?:"([^"]+)"|'([^']+)')/i);
  if (keyMatch) {
    return keyMatch[1] ?? keyMatch[2] ?? null;
  }
  if (/^<title\b/i.test(tagHtml)) {
    return 'title';
  }
  return null;
}

function stripMatchingTemplateHeadTags(inner: string, dedupKeys: Set<string>): string {
  let result = inner;
  for (const key of dedupKeys) {
    if (key === 'title') {
      result = result.replace(/<title\b[^>]*>[\s\S]*?<\/title>\s*/gi, '');
    } else if (key === 'base') {
      result = result.replace(/<base\b[^>]*\/?>\s*/gi, '');
    } else if (key === 'meta:charset') {
      result = result.replace(/<meta\b[^>]*\bcharset\s*=[^>]*\/?>\s*/gi, '');
    } else if (key.startsWith('meta:name:')) {
      const name = escapeRegExp(key.slice('meta:name:'.length));
      result = result.replace(
        new RegExp(
          `<meta\\b[^>]*\\bname\\s*=\\s*(?:"${name}"|'${name}'|${name})(?=[\\s/>])[^>]*\\/?>\\s*`,
          'gi',
        ),
        '',
      );
    } else if (key.startsWith('meta:property:')) {
      const prop = escapeRegExp(key.slice('meta:property:'.length));
      result = result.replace(
        new RegExp(
          `<meta\\b[^>]*\\bproperty\\s*=\\s*(?:"${prop}"|'${prop}'|${prop})(?=[\\s/>])[^>]*\\/?>\\s*`,
          'gi',
        ),
        '',
      );
    } else if (key.startsWith('meta:http-equiv:')) {
      const equiv = escapeRegExp(key.slice('meta:http-equiv:'.length));
      result = result.replace(
        new RegExp(
          `<meta\\b[^>]*\\bhttp-equiv\\s*=\\s*(?:"${equiv}"|'${equiv}'|${equiv})(?=[\\s/>])[^>]*\\/?>\\s*`,
          'gi',
        ),
        '',
      );
    } else if (key === 'link:canonical') {
      result = result.replace(
        /<link\b[^>]*\brel\s*=\s*(?:"canonical"|'canonical'|canonical)(?=[\s/>])[^>]*\/?>\s*/gi,
        '',
      );
    }
  }
  return result;
}

function deduplicateSSRHeadEntries(chunks: string[]): {
  html: string[];
  dedupKeys: Set<string>;
} {
  const items: Array<{ html: string; key: string | null }> = [];
  const keyToIndex = new Map<string, number>();

  for (const chunk of chunks) {
    let lastIndex = 0;
    HEAD_ELEMENT_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = HEAD_ELEMENT_RE.exec(chunk)) !== null) {
      if (match.index > lastIndex) {
        const leading = chunk.slice(lastIndex, match.index);
        if (leading) items.push({ html: leading, key: null });
      }
      const tagHtml = match[0];
      const key = extractHeadDedupKeyFromHtml(tagHtml);
      if (key) {
        const prevIndex = keyToIndex.get(key);
        if (prevIndex !== undefined) {
          items[prevIndex].html = '';
        }
        keyToIndex.set(key, items.length);
      }
      items.push({ html: tagHtml, key });
      lastIndex = match.index + tagHtml.length;
    }
    if (lastIndex < chunk.length) {
      items.push({ html: chunk.slice(lastIndex), key: null });
    }
  }

  return {
    html: items.map((item) => item.html).filter(Boolean),
    dedupKeys: new Set(keyToIndex.keys()),
  };
}

export const serverRendering = (
  children: any,
  {
    Layout,
    Layouts,
    props,
    template,
    cssFiles,
    staticManifest,
    path,
    scripts,
    base,
    status,
    locale,
  }: SSRProps,
) => {
  resetIslandCounter();
  const ssrCtx: SSRRenderContext = {
    pathname: path,
    params: (props as any).params || {},
    preload: [],
    head: [],
    islandCounter: 0,
    locale,
  };

  const component = React.createElement(children, {
    ...props,
    key: path,
  });
  const layoutChain = Layouts?.length ? Layouts : Layout ? [Layout] : [DefaultLayout];
  const wrapped = layoutChain.reduceRight(
    (acc, LayoutComp) => React.createElement(LayoutComp, null, acc),
    component,
  );
  const string = runWithSSRContext(ssrCtx, () => renderToString(wrapped));
  const insert: string[] = [];

  for (const cssChunk of cssFiles) {
    insert.push(`<link rel="stylesheet" href="${withBase(base, cssChunk)}" />`);
  }

  for (const preloadFile of ssrCtx.preload) {
    insert.push(`<link rel="prefetch" href="${preloadFile}" />`);
  }

  for (const script of scripts) {
    insert.push(`<link rel="modulepreload" href="${withBase(base, script)}"></link>`);
  }

  const resolvedStatus = status ?? (props as any)?.status;
  const inlinePayload: Record<string, any> = {
    path: normalizeRouteKey(path),
    props: (props as any)?.props ?? {},
  };
  if (typeof resolvedStatus === 'number') {
    inlinePayload.status = resolvedStatus;
  }
  insert.push(
    `<script id="__SENDARY_DATA__" type="application/json">${escapeJsonForHtml(inlinePayload)}</script>`,
  );

  const headHtmlChunks: string[] = [];
  for (const head of ssrCtx.head) {
    switch (head.type) {
      case 'html':
        headHtmlChunks.push(head.data);
        break;

      case 'preload-data-link': {
        const pageKey = normalizeRouteKey(head.data);
        if (staticManifest[pageKey]) {
          insert.push(
            `<link rel="prefetch" href="${withBase(base, `data/${staticManifest[pageKey]}.json`)}" as="fetch" crossorigin="anonymous" />`,
          );
        } else {
          insert.push(`<!--${head.data}-->`);
        }
        break;
      }

      default:
        break;
    }
  }

  const { html: dedupedHeadHtml, dedupKeys } = deduplicateSSRHeadEntries(headHtmlChunks);
  insert.push(...dedupedHeadHtml);

  template = template.replace(/<head[^>]*>([\s\S]*?)<\/head>/i, (match, inner) => {
    const attributes = match.match(/<head([^>]*)>/i)?.[1] || '';
    const cleanedInner =
      dedupKeys.size > 0 ? stripMatchingTemplateHeadTags(inner, dedupKeys) : inner;
    return `<head${attributes}>${insert.join('')}\n${cleanedInner}</head>`;
  });

  return template.replace(
    '<div id="_app"></div>',
    () => `<div id="_app">${string}</div>`,
  );
};

/**
 * Renders every compiled page to HTML and writes the static output.
 * https://sendary.vercel.app/docs/build-app
 */
export function renderSpaShell({
  template,
  cssFiles,
  scripts,
  base,
}: {
  template: string;
  cssFiles: string[];
  scripts: string[];
  base?: string;
}): string {
  const insert: string[] = [];

  for (const cssChunk of cssFiles) {
    insert.push(`<link rel="stylesheet" href="${withBase(base, cssChunk)}" />`);
  }

  for (const script of scripts) {
    insert.push(`<link rel="modulepreload" href="${withBase(base, script)}"></link>`);
  }

  insert.push(
    `<script id="__SENDARY_DATA__" type="application/json">${escapeJsonForHtml({ spa: true })}</script>`,
  );

  return template.replace(/<head[^>]*>([\s\S]*?)<\/head>/i, (match, inner) => {
    const attributes = match.match(/<head([^>]*)>/i)?.[1] || '';
    return `<head${attributes}>${insert.join('')}\n${inner}</head>`;
  });
}

function renderRedirectHtml(destination: string): string {
  const escapedAttr = destination
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const escapedJson = escapeJsonForHtml(destination);
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="refresh" content="0;url=${escapedAttr}" />
    <link rel="canonical" href="${escapedAttr}" />
    <title>Redirecting...</title>
  </head>
  <body>
    <p>Redirecting to <a href="${escapedAttr}">${escapedAttr}</a>...</p>
    <script>window.location.replace(${escapedJson});</script>
  </body>
</html>
`;
}

function applyI18nToHtml(
  html: string,
  route: string,
  locale: string | undefined,
  i18n?: SendaryI18nConfig,
  site?: string,
  base?: string,
  trailingSlash?: TrailingSlashPolicy,
): string {
  if (!i18n) return html;
  const resolvedLocale = locale ?? stripLocalePrefix(route, i18n).locale;
  let result = rewriteHtmlLangAndDir(html, resolvedLocale, i18n);

  const hreflangLinks = generateHreflangLinks(
    route,
    i18n,
    site ?? i18n.site,
    base,
    trailingSlash,
  );
  if (hreflangLinks.length > 0) {
    const tagBlock = hreflangLinks.join('\n');
    result = result.replace(/<\/head>/i, (match) => `${tagBlock}\n${match}`);
  }

  return result;
}

export async function createStaticHTML(
  pages: Awaited<ReturnType<typeof compilePages>>,
  outdir: string,
  vite: ViteDevServer,
  template: string,
  manifest: Manifest,
  staticManifest: Record<string, string | null>,
  options?: {
    paramsCache?: Map<string, Record<string, string>[] | null>;
    concurrency?: number;
    base?: string;
    site?: string;
    i18n?: SendaryI18nConfig;
    trailingSlash?: TrailingSlashPolicy;
    notFoundRoutes?: Set<string>;
    redirects?: Map<string, RedirectResult['redirect']>;
    spaRoutes?: string[];
    onRoutesResolved?: (routes: string[]) => void | Promise<void>;
    onPageRendered?: (ctx: {
      route: string;
      html: string;
      filePath: string;
    }) => string | void | Promise<string | void>;
  },
): Promise<string[]> {
  const startTime = performance.now();
  const spinner = new Spinner();
  const concurrency = options?.concurrency ?? getDefaultConcurrency();

  spinner.message = 'Generating html files...';
  spinner.start();

  const loadedLayouts = new Map<
    string,
    { Component: SendaryLayout; css: string[]; script?: string }
  >();

  const loadLayoutByKey = async (layoutKey: string) => {
    if (loadedLayouts.has(layoutKey)) return loadedLayouts.get(layoutKey)!;
    const entry = pages[layoutKey];
    if (!entry) {
      const fallback = { Component: DefaultLayout, css: [], script: undefined };
      loadedLayouts.set(layoutKey, fallback);
      return fallback;
    }
    const Component: SendaryLayout = (await vite.ssrLoadModule(entry.client))._page;
    const compiledFile = relative(process.cwd(), entry.client).replace(/\\/g, '/');
    const css = collectCssFiles(manifest, compiledFile);
    const script = manifest[compiledFile]?.file;
    const info = { Component, css, script };
    loadedLayouts.set(layoutKey, info);
    return info;
  };

  const getError = async (): Promise<SendaryErrorComponent> => {
    if (!pages['[error]']) return DefaultError;
    return (await vite.ssrLoadModule(pages['[error]'].client))._page;
  };

  const getClientComponent = async (path: string): Promise<SendaryPage> => {
    return (await vite.ssrLoadModule(path))._page;
  };

  const [ErrorComponent, rootLayoutInfo] = await Promise.all([
    getError(),
    loadLayoutByKey('[layout]'),
  ]);
  const Layout = rootLayoutInfo.Component;
  const layoutCss = rootLayoutInfo.css;

  await mkdir(join(outdir, 'data'), { recursive: true });
  await writeFile(join(outdir, 'data', '_empty.json'), '{}');

  const allPageKeys = Object.keys(pages);
  const renderTasks: Array<{
    Client: SendaryPage;
    Layouts: SendaryLayout[];
    route: string;
    outStaticPage: string;
    params: Record<string, string>;
    cssFiles: string[];
    scripts: string[];
    locale?: string;
  }> = [];

  for (const pageName in pages) {
    if (isSpecialRouteKey(pageName)) {
      continue;
    }

    const page = pages[pageName];
    const layoutSourceKey = page.baseRoute ?? pageName;
    if (page.renderMode === 'spa') {
      const compiledFile = relative(process.cwd(), page.client).replace(/\\/g, '/');
      const cssFiles = collectCssFiles(manifest, compiledFile);
      const scripts = collectJavaScriptFiles(manifest, compiledFile);
      const layoutKeys = resolveLayoutChain(layoutSourceKey, allPageKeys);
      const pageLayouts = await Promise.all(layoutKeys.map(loadLayoutByKey));
      const chainCss = pageLayouts.flatMap((l) => l.css);
      const chainScripts = pageLayouts.map((l) => l.script).filter(Boolean) as string[];

      const dynamic = isDynamicRoute(pageName);
      const route = dynamic ? getSpaShellPath(pageName) : normalizeRouteKey(pageName);
      const outSpaFile = dynamic
        ? join(outdir, route.replace(/^\/+/, ''))
        : getHtmlOutput(outdir, route, false, options?.trailingSlash);

      const html = renderSpaShell({
        template,
        cssFiles: getUniqueArray([...cssFiles, ...chainCss]),
        scripts: getUniqueArray([...chainScripts, ...scripts].filter(Boolean)),
        base: options?.base,
      });

      await mkdir(dirname(outSpaFile), { recursive: true });
      await writeFile(outSpaFile, html);
      options?.spaRoutes?.push(pageName);
      continue;
    }

    let paramsList: Record<string, string>[] | null;

    if (options?.paramsCache?.has(pageName)) {
      paramsList = options.paramsCache.get(pageName) ?? null;
    } else {
      const data = await import(pathToFileURL(page.server).href);
      if (data[PAGE_DYNAMIC_EXPORT] === true || data[PAGE_SERVER_SIDE_DATA_FUNCTION]) {
        continue;
      }
      const i18n = options?.i18n;
      const paramsCtx = i18n
        ? {
            locale: page.locale ?? i18n.defaultLocale,
            defaultLocale: i18n.defaultLocale,
            locales: Array.from(new Set([i18n.defaultLocale, ...i18n.locales])),
          }
        : undefined;
      paramsList = await getStaticParams(
        pageName,
        data,
        'An error occurred while generating HTML file. - Static params function must return array.',
        paramsCtx,
      );
    }

    const compiledFile = relative(process.cwd(), page.client).replace(/\\/g, '/');
    const cssFiles = collectCssFiles(manifest, compiledFile);
    const scripts = collectJavaScriptFiles(manifest, compiledFile);
    const Client = await getClientComponent(page.client);

    const layoutKeys = resolveLayoutChain(layoutSourceKey, allPageKeys);
    const pageLayouts = await Promise.all(layoutKeys.map(loadLayoutByKey));
    const layoutComponents = pageLayouts.length
      ? pageLayouts.map((l) => l.Component)
      : [DefaultLayout];
    const chainCss = pageLayouts.flatMap((l) => l.css);
    const chainScripts = pageLayouts.map((l) => l.script).filter(Boolean) as string[];

    for (const params of paramsList ?? [null]) {
      const route = replaceParamsInRoute(pageName, params ?? {});
      const routeKey = normalizeRouteKey(route);

      if (options?.notFoundRoutes?.has(routeKey)) {
        continue;
      }

      const outStaticPage = getHtmlOutput(
        outdir,
        route,
        Boolean(paramsList),
        options?.trailingSlash,
      );

      const redirectInfo = options?.redirects?.get(routeKey);
      if (redirectInfo) {
        await mkdir(dirname(outStaticPage), { recursive: true });
        await writeFile(outStaticPage, renderRedirectHtml(redirectInfo.destination));
        continue;
      }

      renderTasks.push({
        Client,
        Layouts: layoutComponents,
        route,
        outStaticPage,
        params: params ?? {},
        cssFiles: getUniqueArray([...cssFiles, ...chainCss]),
        scripts: getUniqueArray([...chainScripts, ...scripts].filter(Boolean)),
        locale: page.locale ?? options?.i18n?.defaultLocale,
      });
    }
  }

  if (options?.onRoutesResolved) {
    await options.onRoutesResolved(renderTasks.map((t) => t.route));
  }

  await runWithConcurrency(renderTasks, concurrency, async (task) => {
    spinner.message = `Generating html files... - ${task.route}`;

    const ssrProps: SSRProps = {
      Layouts: task.Layouts,
      props: {
        props: readStaticProps(outdir, staticManifest, task.route),
        params: task.params,
      },
      template,
      cssFiles: task.cssFiles,
      staticManifest,
      path: task.route,
      scripts: task.scripts,
      base: options?.base,
      locale: task.locale,
    };

    let html = serverRendering(task.Client, ssrProps);
    html = applyI18nToHtml(
      html,
      task.route,
      task.locale,
      options?.i18n,
      options?.site,
      options?.base,
      options?.trailingSlash,
    );
    if (options?.onPageRendered) {
      const transformed = await options.onPageRendered({
        route: task.route,
        html,
        filePath: task.outStaticPage,
      });
      if (typeof transformed === 'string') {
        html = transformed;
      }
    }
    await mkdir(dirname(task.outStaticPage), { recursive: true });
    await writeFile(task.outStaticPage, html);
  });

  const errorProps: SSRProps = {
    Layout,
    props: {},
    template,
    cssFiles: layoutCss,
    staticManifest,
    path: '.sendary/ssr:unknown',
    scripts: [],
    base: options?.base,
  };

  await writeFile(join(outdir, '404.html'), serverRendering(ErrorComponent, errorProps));

  spinner.stop(
    `html files generated. (${((performance.now() - startTime) / 1000).toFixed(2)}s)`,
  );

  return renderTasks.map((t) => t.route);
}
