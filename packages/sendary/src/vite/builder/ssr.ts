import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { renderToString } from 'react-dom/server';
import React from 'react';
import { ViteDevServer, Manifest } from 'vite';

import { DefaultError } from '~/client/components/_error';
import { DefaultLayout } from '~/client/components/_layout.';
import { compilePages } from '~/core/routing';
import { changeExtension } from '~/utils/path';
import { Spinner } from '~/utils/spinner';
import { getUniqueArray } from '~/utils/array';
import { escapeJsonForHtml, normalizeRouteKey } from '~/utils/url';
import { resetIslandCounter } from '~/components/Island';
import { SendaryErrorComponent, SendaryLayout, SendaryPage } from '../type';

import {
  getDefaultConcurrency,
  getStaticParams,
  replaceParamsInRoute,
  runWithConcurrency,
} from './shared';

interface SSRProps {
  Layout: any;
  props: object;
  template: string;
  cssFiles: string[];
  staticManifest: Record<string, string | null>;
  path: string;
  scripts: string[];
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

function getHtmlOutput(outdir: string, route: string, params: boolean) {
  return params
    ? changeExtension(join(outdir, route), '.html')
    : join(outdir, route, 'index.html');
}

export const serverRendering = (
  children: any,
  { Layout, props, template, cssFiles, staticManifest, path, scripts }: SSRProps,
) => {
  resetIslandCounter();
  global.__SENDARY_SSR_DATA__ = {
    pathname: path,
    params: (props as any).params || {},
    preload: [],
    head: [],
  };

  const component = React.createElement(children, {
    ...props,
    key: path,
  });
  const string = renderToString(React.createElement(Layout, null, component));
  const insert: string[] = [];

  for (const cssChunk of cssFiles) {
    insert.push(`<link rel="stylesheet" href="/${cssChunk}" />`);
  }

  for (const preloadFile of global.__SENDARY_SSR_DATA__.preload) {
    insert.push(`<link rel="prefetch" href="${preloadFile}" />`);
  }

  for (const script of scripts) {
    insert.push(`<link rel="modulepreload" href="/${script}"></link>`);
  }

  const inlinePayload = {
    path: normalizeRouteKey(path),
    props: (props as any)?.props ?? {},
  };
  insert.push(
    `<script id="__SENDARY_DATA__" type="application/json">${escapeJsonForHtml(inlinePayload)}</script>`,
  );

  const currentPageData = staticManifest[normalizeRouteKey(path)];
  if (currentPageData) {
    insert.push(
      `<link rel="preload" href="/data/${currentPageData}.json" as="fetch"></link>`,
    );
  }

  for (const head of global.__SENDARY_SSR_DATA__.head) {
    switch (head.type) {
      case 'html':
        insert.push(head.data);
        break;

      case 'preload-data-link': {
        const pageKey = normalizeRouteKey(head.data);
        if (staticManifest[pageKey]) {
          insert.push(
            `<link rel="preload" href="/data/${staticManifest[pageKey]}.json" as="fetch"></link>`,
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

  template = template.replace(/<head[^>]*>([\s\S]*?)<\/head>/, (match, inner) => {
    const attributes = match.match(/<head([^>]*)>/)?.[1] || '';
    return `<head${attributes}>${insert.join('')}\n${inner}</head>`;
  });

  return template.replace('<div id="_app"></div>', `<div id="_app">${string}</div>`);
};

/**
 * Renders every compiled page to HTML and writes the static output.
 * https://sendary.vercel.app/docs/build-app
 */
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
  },
) {
  const startTime = performance.now();
  const spinner = new Spinner();
  const concurrency = options?.concurrency ?? getDefaultConcurrency();

  spinner.message = 'Generating html files...';
  spinner.start();

  const getLayout = async (): Promise<SendaryLayout> => {
    if (!pages['[layout]']) return DefaultLayout;
    return (await vite.ssrLoadModule(pages['[layout]'].client))._page;
  };

  const getError = async (): Promise<SendaryErrorComponent> => {
    if (!pages['[error]']) return DefaultError;
    return (await vite.ssrLoadModule(pages['[error]'].client))._page;
  };

  const getClientComponent = async (path: string): Promise<SendaryPage> => {
    return (await vite.ssrLoadModule(path))._page;
  };

  const [ErrorComponent, Layout] = await Promise.all([getError(), getLayout()]);

  const layoutCompiledFile = pages['[layout]']
    ? relative(process.cwd(), pages['[layout]'].client).replace(/\\/g, '/')
    : null;
  const layoutCss = layoutCompiledFile
    ? collectCssFiles(manifest, layoutCompiledFile)
    : [];
  const layoutScript = layoutCompiledFile
    ? manifest[layoutCompiledFile]?.file
    : undefined;

  await mkdir(join(outdir, 'data'), { recursive: true });
  await writeFile(join(outdir, 'data', '_empty.json'), '{}');

  const renderTasks: Array<{
    Client: SendaryPage;
    route: string;
    outStaticPage: string;
    params: Record<string, string>;
    cssFiles: string[];
    scripts: string[];
  }> = [];

  for (const pageName in pages) {
    const page = pages[pageName];
    let paramsList: Record<string, string>[] | null;

    if (options?.paramsCache?.has(pageName)) {
      paramsList = options.paramsCache.get(pageName) ?? null;
    } else {
      const data = await import(pathToFileURL(page.server).href);
      paramsList = await getStaticParams(
        pageName,
        data,
        'An error occurred while generating HTML file. - Static params function must return array.',
      );
    }

    if (!paramsList && pageName.startsWith('[') && pageName.endsWith(']')) {
      continue;
    }

    const compiledFile = relative(process.cwd(), page.client).replace(/\\/g, '/');
    const cssFiles = collectCssFiles(manifest, compiledFile);
    const scripts = collectJavaScriptFiles(manifest, compiledFile);
    const Client = await getClientComponent(page.client);

    for (const params of paramsList ?? [null]) {
      const route = replaceParamsInRoute(pageName, params ?? {});
      const outStaticPage = getHtmlOutput(outdir, route, Boolean(paramsList));

      renderTasks.push({
        Client,
        route,
        outStaticPage,
        params: params ?? {},
        cssFiles: getUniqueArray([...cssFiles, ...layoutCss]),
        scripts: getUniqueArray([layoutScript, ...scripts].filter(Boolean)),
      });
    }
  }

  await runWithConcurrency(renderTasks, concurrency, async (task) => {
    spinner.message = `Generating html files... - ${task.route}`;

    const ssrProps: SSRProps = {
      Layout,
      props: {
        props: readStaticProps(outdir, staticManifest, task.route),
        params: task.params,
      },
      template,
      cssFiles: task.cssFiles,
      staticManifest,
      path: task.route,
      scripts: task.scripts,
    };

    const html = serverRendering(task.Client, ssrProps);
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
  };

  await writeFile(join(outdir, '404.html'), serverRendering(ErrorComponent, errorProps));

  spinner.stop(
    `html files generated. (${((performance.now() - startTime) / 1000).toFixed(2)}s)`,
  );
}
