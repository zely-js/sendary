import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

import { createServer, Manifest, Plugin, ResolvedConfig, ViteDevServer } from 'vite';

import { initialize } from '~/core';
import { compileApiRoutes, compilePages } from '~/core/routing';
import { BaseConfig, CompileOptions, SendaryI18nConfig } from '~/config/types';
import { scanDirectory } from '~/utils/fs';
import { normalizePath } from '~/utils/path';
import { ansi } from '~/utils/ansi';
import { normalizeViteAliases } from '~/compiler/vite-transform';

import { createStaticHTML } from './builder/ssr';
import { createStaticProps } from './builder/props';
import { createServerBuild } from './builder/server';
import { writeSeoFiles } from './builder/seo';
import {
  createSpaRedirectRules,
  createVercelSpaRewrites,
  findMissingRedirectRules,
  findMissingVercelRewrites,
} from '~/ssr/adapters';

function getFilesizeInBytes(filename: string) {
  return existsSync(filename) ? statSync(filename).size : undefined;
}

function formatFilesize(bytes: number) {
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB'];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unit;

  return ansi.gray(`${value.toFixed(unit === 0 ? 0 : 2)} ${units[unit]}`);
}

function getStaticRoute(staticFile: string) {
  if (staticFile.startsWith('/')) {
    return staticFile;
  }
  const ext = extname(staticFile);
  const route = (ext ? staticFile.slice(0, -ext.length) : staticFile).replace(/_/g, '/');
  return route === '/' ? '/' : route || '/';
}

export function createBuildSummary(
  outDir: string,
  staticManifest: Record<string, string | null>,
  ssrRoutes: string[] = [],
  apiRoutes: string[] = [],
  spaRoutes: string[] = [],
) {
  const sizes = { html: 0, javascript: 0, css: 0, data: 0, other: 0 };
  let files = 0;

  for (const file of scanDirectory(outDir)) {
    const size = getFilesizeInBytes(file) ?? 0;
    const extension = extname(file).toLowerCase();
    files += 1;

    if (extension === '.html') sizes.html += size;
    else if (extension === '.js' || extension === '.mjs') sizes.javascript += size;
    else if (extension === '.css') sizes.css += size;
    else if (file.startsWith(join(outDir, 'data'))) sizes.data += size;
    else sizes.other += size;
  }

  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  const rows = Object.keys(staticManifest)
    .filter((staticFile) => !staticFile.startsWith('[layout]'))
    .filter((staticFile) => !staticFile.startsWith('[error]'))
    .sort()
    .map((staticFile) => {
      const id = staticManifest[staticFile];
      const dataFile = id ? join(outDir, 'data', `${id}.json`) : null;
      const dataSize = dataFile ? (getFilesizeInBytes(dataFile) ?? 0) : 0;
      const label = id ? formatFilesize(dataSize) : '—';

      return `  ${getStaticRoute(staticFile).padEnd(46)}${label}`;
    });

  return [
    '',
    ansi.bold(ansi.bgGreen(ansi.white(' Build Summary '))) +
      `  ${files} files · ${formatFilesize(total)}`,
    '',
    `  ${ansi.red('HTML')}        ${formatFilesize(sizes.html)}`,
    `  ${ansi.yellow('JavaScript')}  ${formatFilesize(sizes.javascript)}`,
    `  ${ansi.blue('CSS')}         ${formatFilesize(sizes.css)}`,
    `  ${ansi.green('Data')}        ${formatFilesize(sizes.data)}`,
    `  ${ansi.gray('Other')}       ${formatFilesize(sizes.other)}`,
    '',
    ansi.bold(ansi.bgGreen(ansi.white(` Static data (${rows.length} routes) `))),
    '',
    ...(rows.length ? rows : ['  No static data']),
    ...(ssrRoutes.length
      ? [
          '',
          ansi.bold(
            ansi.bgGreen(ansi.white(` SSR routes (${ssrRoutes.length} routes) `)),
          ),
          '',
          ...ssrRoutes.sort().map((route) => `  ${route.padEnd(46)}${ansi.cyan('SSR')}`),
        ]
      : []),
    ...(spaRoutes.length
      ? [
          '',
          ansi.bold(
            ansi.bgGreen(ansi.white(` SPA routes (${spaRoutes.length} routes) `)),
          ),
          '',
          ...spaRoutes.sort().map((route) => `  ${route.padEnd(46)}${ansi.blue('SPA')}`),
        ]
      : []),
    ...(apiRoutes.length
      ? [
          '',
          ansi.bold(
            ansi.bgGreen(ansi.white(` API routes (${apiRoutes.length} routes) `)),
          ),
          '',
          ...apiRoutes
            .sort()
            .map((route) => `  ${route.padEnd(46)}${ansi.yellow('API')}`),
        ]
      : []),
  ].join('\n');
}

export interface SharedBuildState {
  pages?: Awaited<ReturnType<typeof compilePages>>;
  isBuildInternalServer?: boolean;
  i18n?: SendaryI18nConfig;
}

export function sendaryBuild(
  compilerOptions: CompileOptions = {},
  sharedState: SharedBuildState = {},
  baseConfig: BaseConfig = {},
): Plugin {
  let viteConfig: ResolvedConfig;

  const pageMap: Record<string, string> = {};
  const paramsCache = new Map<string, Record<string, string>[] | null>();
  const notFoundRoutes = new Set<string>();
  const redirects = new Map<
    string,
    { destination: string; status?: 301 | 302 | 307 | 308 }
  >();

  let pages: Awaited<ReturnType<typeof compilePages>>;
  let vite: ViteDevServer;
  let staticManifest: Record<string, string | null>;

  function generatePageMap(
    bundle: import('rollup').OutputBundle,
  ): Record<string, string> {
    const clientFileToRoutes = new Map<string, string[]>();
    for (const [routeKey, page] of Object.entries(pages || {})) {
      if (page?.client) {
        const normalizedClient = normalizePath(resolve(page.client));
        const list = clientFileToRoutes.get(normalizedClient);
        if (list) {
          list.push(routeKey);
        } else {
          clientFileToRoutes.set(normalizedClient, [routeKey]);
        }
      }
    }

    for (const key in bundle) {
      const item = bundle[key];
      if (item.type === 'asset') continue;
      if (!item.facadeModuleId) continue;
      if (!item.exports.includes('__sendary_page')) continue;

      const normalizedFacade = normalizePath(resolve(item.facadeModuleId));
      const matchedRoutes = clientFileToRoutes.get(normalizedFacade);
      if (matchedRoutes) {
        for (const matchedRoute of matchedRoutes) {
          pageMap[matchedRoute] = key;
        }
      }
    }

    return pageMap;
  }

  function injectPageMap(html: string): string {
    const serialized = JSON.stringify(pageMap).replace(/</g, '\\u003c');
    const scriptTag = `<script id="__PAGE_MAP__" type="text/javascript">window.__SENDARY_PAGEMAP__ = ${serialized}</script>`;

    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head[^>]*>/i, (match) => `${match}\n${scriptTag}`);
    }

    return `${scriptTag}\n${html}`;
  }

  return {
    name: 'sendary:build',
    apply: 'build',

    async config(config) {
      config.build ??= {};
      const compileOutDir = compilerOptions.outdir ?? join(process.cwd(), '.sendary');
      const aliases = [
        ...(compilerOptions.aliases ?? []),
        ...normalizeViteAliases(config.resolve?.alias),
      ];
      const resolvedI18n =
        baseConfig.i18n ??
        sharedState.i18n ??
        (config as { __sendaryI18n?: SendaryI18nConfig }).__sendaryI18n;
      sharedState.i18n = resolvedI18n;
      compilerOptions = {
        ...compilerOptions,
        aliases,
        i18n: resolvedI18n ?? compilerOptions.i18n,
      };

      pages = await compilePages({
        ...compilerOptions,
        sourcemap: compilerOptions.sourcemap ?? false,
        outdir: compileOutDir,
      });
      sharedState.pages = pages;
      initialize(compileOutDir, pages, baseConfig.html);

      config.build.rollupOptions ??= {};
      config.build.rollupOptions.input ??= {};

      config.build.manifest = true;
      config.build.rollupOptions.input['index.html'] = 'index.html';

      sharedState.isBuildInternalServer = true;
      try {
        vite = await createServer({
          ...config,
          resolve: config.resolve
            ? {
                ...config.resolve,
                alias: Array.isArray(config.resolve.alias)
                  ? [...config.resolve.alias]
                  : { ...config.resolve.alias },
              }
            : undefined,
          server: { middlewareMode: true, hmr: false },
        });
      } finally {
        sharedState.isBuildInternalServer = false;
      }
    },

    async configResolved(config) {
      viteConfig = config;
    },

    async generateBundle(options, bundle) {
      const compileOutDir = compilerOptions.outdir ?? join(process.cwd(), '.sendary');
      if (!pages) {
        pages = await compilePages({
          ...compilerOptions,
          sourcemap: compilerOptions.sourcemap ?? false,
          outdir: compileOutDir,
        });
        sharedState.pages = pages;
      }

      staticManifest = await createStaticProps(pages, viteConfig.build.outDir, {
        paramsCache,
        concurrency: compilerOptions.buildConcurrency,
        notFoundRoutes,
        redirects,
        i18n: sharedState.i18n ?? compilerOptions.i18n,
      });
      generatePageMap(bundle);
    },

    async buildEnd(err) {
      if (err && vite) {
        await vite.close();
        vite = undefined as any;
      }
    },

    async writeBundle() {
      const { outDir } = viteConfig.build;
      const compileOutDir = compilerOptions.outdir ?? join(process.cwd(), '.sendary');
      try {
        const indexHTML = injectPageMap(
          readFileSync(join(outDir, 'index.html')).toString(),
        );

        // Recompile client modules with asset imports ignored for Node SSR evaluation
        const ssrPages = await compilePages(
          {
            ...compilerOptions,
            sourcemap: false,
            outdir: compileOutDir,
          },
          true,
          'client',
        );
        for (const key of Object.keys(ssrPages)) {
          if (pages[key]?.server) {
            ssrPages[key].server = pages[key].server;
          }
        }

        const manifestPath = join(outDir, '.vite/manifest.json');
        const manifest: Manifest = JSON.parse(readFileSync(manifestPath).toString());

        const spaRoutes: string[] = [];
        const renderedRoutes = await createStaticHTML(
          ssrPages,
          viteConfig.build.outDir,
          vite,
          indexHTML,
          manifest,
          staticManifest,
          {
            paramsCache,
            concurrency: compilerOptions.buildConcurrency,
            base: viteConfig.base,
            site: baseConfig.site ?? sharedState.i18n?.site,
            i18n: sharedState.i18n ?? compilerOptions.i18n,
            trailingSlash: baseConfig.trailingSlash,
            notFoundRoutes,
            redirects,
            spaRoutes,
            onRoutesResolved: baseConfig.onRoutesResolved,
            onPageRendered: baseConfig.onPageRendered,
          },
        );

        if (
          baseConfig.adapter === 'vercel' &&
          baseConfig.vercel?.checkRewrites !== false &&
          spaRoutes.length > 0
        ) {
          const spaRewrites = createVercelSpaRewrites(spaRoutes);
          const vercelJsonPath = join(process.cwd(), 'vercel.json');
          if (spaRewrites.length > 0 && existsSync(vercelJsonPath)) {
            try {
              const parsed = JSON.parse(readFileSync(vercelJsonPath, 'utf-8'));
              const missing = findMissingVercelRewrites(parsed, spaRewrites);
              if (missing.length > 0) {
                console.warn(
                  `[sendary] vercel.json is missing ${missing.length} static SPA rewrite rule(s):\n` +
                    missing
                      .map(
                        (rule) =>
                          `  { "source": ${JSON.stringify(rule.source)}, "destination": ${JSON.stringify(rule.destination)} }`,
                      )
                      .join('\n'),
                );
              }
            } catch {
              // Ignore invalid JSON; user will see Vercel CLI diagnostics
            }
          }
        }

        if (
          (baseConfig.adapter === 'netlify' &&
            baseConfig.netlify?.checkRedirects !== false) ||
          (baseConfig.adapter === 'cloudflare' &&
            baseConfig.cloudflare?.checkRedirects !== false)
        ) {
          if (spaRoutes.length > 0) {
            const expectedRules = createSpaRedirectRules(spaRoutes);
            if (expectedRules.length > 0) {
              const redirectsPath = join(outDir, '_redirects');
              const content = existsSync(redirectsPath)
                ? readFileSync(redirectsPath, 'utf-8')
                : '';
              const missing = findMissingRedirectRules(content, expectedRules);
              if (missing.length > 0) {
                console.warn(
                  `[sendary] _redirects is missing ${missing.length} static SPA rewrite rule(s) for ${baseConfig.adapter}:\n` +
                    missing
                      .map((r) => `  ${r.source} ${r.destination} ${r.status}`)
                      .join('\n'),
                );
              }
            }
          }
        }

        const apiRoutes = await compileApiRoutes({
          ...compilerOptions,
          sourcemap: false,
          outdir: compileOutDir,
        });

        const serverBuild = await createServerBuild(
          pages,
          outDir,
          indexHTML,
          manifest,
          compilerOptions,
          {
            base: viteConfig.base,
            compileOutDir,
            adapter: baseConfig.adapter,
            serverOutDir: baseConfig.serverOutDir,
            serverHeaders: baseConfig.serverHeaders,
            vercel: baseConfig.vercel,
            netlify: baseConfig.netlify,
            apiRoutes,
          },
        );

        const isRootSsr = serverBuild?.routes.some(
          (route) => route === '/' || /^\/index\.[^/]+$/.test(route),
        );
        if (isRootSsr) {
          rmSync(join(outDir, 'index.html'), { force: true });
        }

        await writeSeoFiles(outDir, renderedRoutes, {
          site: baseConfig.site ?? sharedState.i18n?.site,
          base: viteConfig.base,
          trailingSlash: baseConfig.trailingSlash,
          sitemap: baseConfig.sitemap,
          robots: baseConfig.robots,
          i18n: sharedState.i18n ?? compilerOptions.i18n,
        });

        if (baseConfig.onBuildEnd) {
          await baseConfig.onBuildEnd({
            outDir,
            routes: renderedRoutes,
            ssrRoutes: serverBuild?.routes ?? [],
            spaRoutes,
            apiRoutes: serverBuild?.apiRoutes ?? [],
            serverOutDir: serverBuild?.outDir,
            serverEntry: serverBuild?.entryFile,
            serverFile: serverBuild?.serverFile,
            staticManifest,
          });
        }

        rmSync(join(outDir, 'manifest.js'), { recursive: true, force: true });
        rmSync(join(outDir, 'client.js'), { recursive: true, force: true });
        if (!serverBuild) {
          rmSync(join(outDir, 'server'), { recursive: true, force: true });
        }
        rmSync(join(outDir, 'client'), { recursive: true, force: true });

        if (process.env.BUILD_SUMMARY) {
          console.log(
            createBuildSummary(
              outDir,
              staticManifest,
              serverBuild?.routes ?? [],
              serverBuild?.apiRoutes ?? [],
              spaRoutes,
            ),
          );
        }
        console.log();
      } finally {
        if (vite) {
          await vite.close();
          vite = undefined as any;
        }
      }
    },
  };
}
