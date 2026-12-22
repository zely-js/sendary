import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';

import { ConfigEnv, loadEnv, Plugin } from 'vite';

import type { PageManifest } from '$sendary-manifest';

import { BaseConfig, SSRCacheConfig } from '~/config/types';
import { initialize, writePagesModule } from '~/core';
import { invalidateIndexHtmlCache } from '~/core/index.html';
import { writeRoutesDts } from '~/core/routes-dts';
import {
  compileApiRoutes,
  CompiledApiRouteEntry,
  compilePages,
  CompiledRouteEntry,
} from '~/core/routing';
import { compileApiRouteBatch, compilePageBatch } from '~/compiler';
import { matchUrlToRoute } from '~/utils/params';
import {
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from '~/compiler/constants';
import { isApiFile, isPageFile, scanDirectory } from '~/utils/fs';
import { encodeJSON, normalizeRouteKey } from '~/utils/url';
import { convertToRegex, isSpecialRouteKey, resolveLayoutChain } from '~/utils/urlPath';
import { findMatchingRoute, findPage as findPageDev } from '~/utils/find';
import { ApiRouteManifest, dispatchApiRoute, extractApiHandlers } from '~/ssr/handler';
import { nodeRequestToFetchRequest, writeFetchResponseToNode } from '~/ssr/adapters';

import { sendaryBuild, SharedBuildState } from './build';
import { sendaryImagePlugin } from './image-plugin';
import { isNotFoundResult, isRedirectResult, ServerModule } from './type';
import { changeExtension, isSamePath, normalizePath } from '~/utils/path';
import { ansi } from '~/utils/ansi';
import {
  normalizeViteAliases,
  NormalizedAlias,
  stripServerExports,
} from '~/compiler/vite-transform';
import { debug } from '~/logger';

const manifestModuleId = '$sendary-manifest';
const resolvedManifestModuleId = '\0' + manifestModuleId;
const clientModuleId = '$sendary-client';
const resolvedClientModuleId = '\0' + clientModuleId;
const routerModuleId = '$sendary-router';
const resolvedRouterModuleId = '\0' + routerModuleId;

function serializeSSRCacheConfig(config?: SSRCacheConfig): string {
  if (!config) return 'false';
  if (config === true) return 'true';

  const entries: string[] = [];
  if (typeof config.enabled === 'boolean') {
    entries.push(`enabled: ${config.enabled}`);
  }
  if (typeof config.ttl === 'number') {
    entries.push(
      `ttl: ${config.ttl === Infinity ? 'Infinity' : JSON.stringify(config.ttl)}`,
    );
  }
  if (typeof config.maxEntries === 'number') {
    entries.push(
      `maxEntries: ${config.maxEntries === Infinity ? 'Infinity' : JSON.stringify(config.maxEntries)}`,
    );
  }
  if (typeof config.staleWhileRevalidate === 'boolean') {
    entries.push(`staleWhileRevalidate: ${config.staleWhileRevalidate}`);
  }
  if (typeof config.prefetch === 'boolean') {
    entries.push(`prefetch: ${config.prefetch}`);
  }
  if (
    config.clientNavigation === 'fetch' ||
    config.clientNavigation === 'skip' ||
    config.clientNavigation === 'background'
  ) {
    entries.push(`clientNavigation: ${JSON.stringify(config.clientNavigation)}`);
  }
  return `{${entries.join(', ')}}`;
}

function getModuleDir(): string {
  if (typeof __dirname !== 'undefined') return __dirname;
  return dirname(fileURLToPath(import.meta.url));
}

function resolveRuntimeFile(filename: string): string {
  const baseDir = getModuleDir();
  const localPath = join(baseDir, filename);
  if (existsSync(localPath)) return localPath;
  const distPath = join(baseDir, '..', '..', 'dist', filename);
  if (existsSync(distPath)) return distPath;
  return localPath;
}

/**
 * Creates the Vite plugins that compile pages, serve dev data, and build the static site.
 * https://sendary.vercel.app/docs/installation
 */
export function sendary(options?: BaseConfig): Plugin[] {
  const dist = options?.compileOptions?.outdir ?? join(process.cwd(), '.sendary');
  const sharedState: SharedBuildState = {};
  const _manifest_object: PageManifest[] = [];

  let _pages: Record<string, CompiledRouteEntry>;
  let _apiRoutes: Record<string, CompiledApiRouteEntry> = {};
  let _apiManifest: Array<ApiRouteManifest & { buildServerPath: string }> = [];
  const depToRouteKeys = new Map<string, Set<string>>();
  const apiDepToRouteKeys = new Map<string, Set<string>>();

  function rebuildDepIndex(pagesMap: Record<string, CompiledRouteEntry>) {
    depToRouteKeys.clear();
    for (const [routeKey, page] of Object.entries(pagesMap || {})) {
      if (!page) continue;
      const deps = new Set<string>(page.dependencies ?? []);
      if (page.source) deps.add(page.source);
      for (const dep of deps) {
        const key = normalizePath(dep);
        let set = depToRouteKeys.get(key);
        if (!set) {
          set = new Set();
          depToRouteKeys.set(key, set);
        }
        set.add(routeKey);
      }
    }
  }

  function rebuildApiIndex(apiMap: Record<string, CompiledApiRouteEntry>) {
    apiDepToRouteKeys.clear();
    _apiManifest = [];
    for (const [routeKey, apiRoute] of Object.entries(apiMap || {})) {
      if (!apiRoute) continue;
      const converted = convertToRegex(routeKey);
      _apiManifest.push({
        path: routeKey,
        regexp: converted.regex,
        params: converted.params,
        catchAllParams: converted.catchAllParams ?? [],
        optionalCatchAllParams: converted.optionalCatchAllParams ?? [],
        buildServerPath: apiRoute.server,
      });

      const deps = new Set<string>(apiRoute.dependencies ?? []);
      if (apiRoute.source) deps.add(apiRoute.source);
      for (const dep of deps) {
        const key = normalizePath(dep);
        let set = apiDepToRouteKeys.get(key);
        if (!set) {
          set = new Set();
          apiDepToRouteKeys.set(key, set);
        }
        set.add(routeKey);
      }
    }
  }

  function stripDevBase(pathname: string, base?: string): string {
    if (!base || base === '/' || base === './') return pathname;
    const cleaned = base.replace(/^\/+|\/+$/g, '');
    if (!cleaned) return pathname;
    const prefix = `/${cleaned}`;
    if (pathname === prefix || pathname === `${prefix}/`) return '/';
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
    return pathname;
  }
  let _manifest: string | null = null;
  let logger: import('vite').Logger;
  let env: ConfigEnv;
  let resolvedMode = 'development';
  let resolvedEnvDir = process.cwd();
  const injectedEnvKeys = new Set<string>();
  let distInitialized = false;

  const syncDevEnv = (mode: string, envDir: string) => {
    const loaded = loadEnv(mode, envDir, '');
    for (const key of Array.from(injectedEnvKeys)) {
      if (!(key in loaded)) {
        delete process.env[key];
        injectedEnvKeys.delete(key);
      }
    }
    for (const [key, value] of Object.entries(loaded)) {
      if (!(key in process.env) || injectedEnvKeys.has(key)) {
        process.env[key] = value;
        injectedEnvKeys.add(key);
      }
    }
  };
  let resolvedAliases: NormalizedAlias[] = [];
  let pageRefreshChain: Promise<void> = Promise.resolve();

  const findModulesByFile = (
    server: import('vite').ViteDevServer,
    targetCompiledFile: string,
  ) => {
    const matched = new Set<import('vite').ModuleNode>();
    const target = normalizePath(targetCompiledFile);

    for (const mod of server.moduleGraph?.urlToModuleMap?.values?.() ?? []) {
      if (mod.file && normalizePath(mod.file) === target) {
        matched.add(mod);
      }
    }

    for (const mod of server.moduleGraph?.idToModuleMap?.values?.() ?? []) {
      if (mod.file && normalizePath(mod.file) === target) {
        matched.add(mod);
      }
    }

    const byFile = server.moduleGraph?.getModulesByFile?.(targetCompiledFile);
    if (byFile) {
      for (const mod of byFile) {
        matched.add(mod);
      }
    }

    return Array.from(matched);
  };

  const invalidateManifestModules = async (server: import('vite').ViteDevServer) => {
    const manifestMod = server.moduleGraph?.getModuleById?.(resolvedManifestModuleId);
    if (manifestMod) {
      server.moduleGraph?.invalidateModule?.(manifestMod);
    }

    const pagesModules = new Set<import('vite').ModuleNode>(
      findModulesByFile(server, join(dist, 'manifest.js')),
    );
    const pagesModByUrl = await server.moduleGraph?.getModuleByUrl?.('$sendary-pages');
    if (pagesModByUrl) {
      pagesModules.add(pagesModByUrl);
    }
    for (const mod of pagesModules) {
      server.moduleGraph?.invalidateModule?.(mod);
    }
  };

  const getPagesDirPath = () => {
    const dir = options?.pagesDir ?? options?.compileOptions?.pagesDir ?? 'pages';
    return isAbsolute(dir) ? dir : join(process.cwd(), dir);
  };

  const getCompileOptions = () => ({
    ...options?.compileOptions,
    pagesDir: options?.pagesDir ?? options?.compileOptions?.pagesDir,
    extensions: options?.extensions ?? options?.compileOptions?.extensions,
    ignore: options?.ignore ?? options?.compileOptions?.ignore,
    aliases: [...(options?.compileOptions?.aliases ?? []), ...resolvedAliases],
  });

  function ensureDist(clean = false) {
    if (clean && existsSync(dist)) {
      rmSync(dist, { recursive: true, force: true });
    }
    mkdirSync(dist, { recursive: true });
    distInitialized = true;
  }

  function generateManifest(
    rawManif: Awaited<ReturnType<typeof compilePages>>,
    force: boolean = false,
  ): string {
    if (_manifest && !force) return _manifest;

    _manifest_object.length = 0;

    const manifest: string[] = [];
    const allKeys = Object.keys(rawManif);

    for (const pagePath in rawManif) {
      const converted = convertToRegex(pagePath);
      const relativePath = relative(dist, rawManif[pagePath].client).replace(/\\/g, '/');
      const layouts = isSpecialRouteKey(pagePath)
        ? []
        : resolveLayoutChain(pagePath, allKeys);
      const renderMode = rawManif[pagePath].renderMode ?? 'ssg';
      const code = `{path: ${JSON.stringify(pagePath)}, regexp: ${converted.regex.toString()}, params: ${JSON.stringify(converted.params)}, catchAllParams: ${JSON.stringify(converted.catchAllParams ?? [])}, optionalCatchAllParams: ${JSON.stringify(converted.optionalCatchAllParams ?? [])}, buildPath: ${JSON.stringify(relativePath)}, originalPath: ${JSON.stringify(pagePath)}, renderMode: ${JSON.stringify(renderMode)}, layouts: ${JSON.stringify(layouts)}}`;

      manifest.push(code);
      _manifest_object.push({
        path: pagePath,
        originalPath: pagePath,
        regexp: converted.regex,
        params: converted.params,
        catchAllParams: converted.catchAllParams ?? [],
        optionalCatchAllParams: converted.optionalCatchAllParams ?? [],
        buildPath: relativePath,
        buildServerPath: rawManif[pagePath].server,
        renderMode,
        layouts,
      });
    }

    _manifest = `export const PAGES_MANIFEST = [\n  ${manifest.join(',\n  ')}\n];\nexport const SSR_CACHE_CONFIG = ${serializeSSRCacheConfig(options?.ssrCache)};\nexport const PRELOAD_STRATEGY = ${JSON.stringify(options?.preload ?? false)};`;

    try {
      writeRoutesDts(dist, allKeys);
    } catch {
      // Non-fatal if dist is read-only or unavailable
    }

    return _manifest;
  }

  const findPage = (url: string) => findPageDev(url, _manifest_object);

  return [
    {
      name: 'sendary',

      config(config, _env) {
        env = _env;

        config.server ??= {};
        config.server.watch ??= {};
        config.server.watch.ignored = [
          dist,
          join(dist, '**'),
          ...(Array.isArray(config.server.watch.ignored)
            ? config.server.watch.ignored
            : config.server.watch.ignored
              ? [config.server.watch.ignored]
              : []),
        ];

        config.resolve ??= {};
        config.resolve.alias ??= {};
        resolvedAliases = normalizeViteAliases(config.resolve.alias);
        if (Array.isArray(config.resolve.alias)) {
          config.resolve.alias.push(
            { find: '$sendary-pages', replacement: join(dist, 'manifest.js') },
            { find: 'sendary/router', replacement: routerModuleId },
          );
        } else {
          config.resolve.alias['$sendary-pages'] = join(dist, 'manifest.js');
          config.resolve.alias['sendary/router'] = routerModuleId;
        }

        config.optimizeDeps ??= {};
        config.optimizeDeps.exclude = [
          ...(config.optimizeDeps.exclude ?? []),
          'sendary/router',
        ];

        config.ssr ??= {};
        if (config.ssr.noExternal !== true) {
          const currentNoExternal = config.ssr.noExternal;
          if (Array.isArray(currentNoExternal)) {
            if (!currentNoExternal.includes('sendary')) {
              config.ssr.noExternal = [...currentNoExternal, 'sendary'];
            }
          } else if (currentNoExternal) {
            config.ssr.noExternal = [currentNoExternal, 'sendary'];
          } else {
            config.ssr.noExternal = ['sendary'];
          }
        }
      },

      configResolved(config) {
        logger = config.logger;
        resolvedAliases = normalizeViteAliases(config.resolve?.alias);
        resolvedMode = config.mode || 'development';
        resolvedEnvDir = config.envDir || config.root || process.cwd();
        if (config.command === 'serve') {
          syncDevEnv(resolvedMode, resolvedEnvDir);
        }
      },

      async transform(code, id, transformOptions) {
        if (transformOptions?.ssr) return null;
        const cleanId = id.split('?')[0];
        const pagesDir = normalizePath(getPagesDirPath());
        if (!normalizePath(cleanId).startsWith(pagesDir + '/')) return null;
        if (!/\.(tsx|jsx|ts|js)$/.test(cleanId)) return null;

        const result = await stripServerExports(code, cleanId);
        if (!result.stripped) return null;
        return { code: result.code, map: null };
      },

      async handleHotUpdate({ server, file }) {
        if (file.includes('.sendary')) return [];

        await pageRefreshChain;

        const targetNormalized = normalizePath(file);
        const indexHtmlPath = normalizePath(join(process.cwd(), 'index.html'));
        if (targetNormalized === indexHtmlPath) {
          invalidateIndexHtmlCache();
          if (_pages) initialize(dist, _pages);
          server.ws.send({ type: 'full-reload' });
          return [];
        }

        const pagesDirectory = getPagesDirPath();
        const normalizedPagesDir = normalizePath(pagesDirectory);
        const isInsidePages = targetNormalized.startsWith(`${normalizedPagesDir}/`);
        const isInsideApi = targetNormalized.startsWith(`${normalizedPagesDir}/api/`);

        const affectedApiRouteKeys = apiDepToRouteKeys.get(targetNormalized);
        if (isInsideApi || (affectedApiRouteKeys && affectedApiRouteKeys.size > 0)) {
          try {
            if (
              isInsideApi &&
              (!affectedApiRouteKeys || affectedApiRouteKeys.size === 0)
            ) {
              _apiRoutes = await compileApiRoutes(getCompileOptions());
              rebuildApiIndex(_apiRoutes);
            } else if (affectedApiRouteKeys && affectedApiRouteKeys.size > 0) {
              const apiFilesToRecompile: Array<{ routeKey: string; source: string }> = [];
              for (const routeKey of affectedApiRouteKeys) {
                const apiRoute = _apiRoutes[routeKey];
                if (apiRoute?.source) {
                  apiFilesToRecompile.push({ routeKey, source: apiRoute.source });
                }
              }
              if (apiFilesToRecompile.length > 0) {
                const recompiledApi = await compileApiRouteBatch(
                  apiFilesToRecompile.map((f) => f.source),
                  getCompileOptions(),
                );
                for (const { routeKey, source } of apiFilesToRecompile) {
                  if (recompiledApi[source]) {
                    _apiRoutes[routeKey] = { ...recompiledApi[source], source };
                  }
                }
                rebuildApiIndex(_apiRoutes);
              }
            }
          } catch (err: any) {
            const errMessage = err instanceof Error ? err.message : String(err);
            logger?.error?.(`${ansi.red('[sendary]')} ${errMessage}`);
            return [];
          }

          if (isInsideApi) {
            logger?.info?.(
              `${ansi.gray('[sendary]')} ${ansi.bold(ansi.cyan(relative(process.cwd(), file)))} updated`,
              {},
            );
            return [];
          }
        }

        const affectedRouteKeys = depToRouteKeys.get(targetNormalized);

        try {
          if (
            !_pages ||
            (isInsidePages && (!affectedRouteKeys || !affectedRouteKeys.size))
          ) {
            // New/untracked page file or cold state -> full recompile
            _pages = await compilePages(getCompileOptions());
            rebuildDepIndex(_pages);
          } else if (affectedRouteKeys && affectedRouteKeys.size > 0) {
            // Incremental recompile: only affected pages!
            const filesToRecompile: Array<{ routeKey: string; source: string }> = [];
            for (const routeKey of affectedRouteKeys) {
              const page = _pages[routeKey];
              if (page?.source) {
                filesToRecompile.push({ routeKey, source: page.source });
              }
            }

            if (filesToRecompile.length > 0) {
              const recompiled = await compilePageBatch(
                filesToRecompile.map((f) => f.source),
                getCompileOptions(),
              );
              for (const { routeKey, source } of filesToRecompile) {
                if (recompiled[source]) {
                  _pages[routeKey] = { ...recompiled[source], source };
                }
              }
              rebuildDepIndex(_pages);
            }
          } else {
            // Unrelated file: skip recompilation completely
            return undefined;
          }
        } catch (err: any) {
          const errMessage = err instanceof Error ? err.message : String(err);
          logger?.error?.(`${ansi.red('[sendary]')} ${errMessage}`);
          server.ws.send({
            type: 'error',
            err: {
              message: errMessage,
              stack: err instanceof Error ? (err.stack ?? '') : '',
              id: file,
              plugin: 'sendary',
            },
          });
          return [];
        }

        const beforeManifest = `${_manifest}`;
        const afterManifest = generateManifest(_pages, true);

        writePagesModule(dist, _pages);

        if (beforeManifest !== afterManifest) {
          await invalidateManifestModules(server);
          server.ws.send({ type: 'full-reload' });
          return [];
        }

        const invalidateAndUpdate = (modid: any, isVirtual = true) => {
          if (!modid) return;

          const mod = server.moduleGraph.getModuleById(modid);

          if (!mod) return;

          server.moduleGraph.invalidateModule(mod);

          server.ws.send({
            type: 'update',
            updates: [
              {
                type: 'js-update',
                path: isVirtual ? '/@id/' + mod.id : mod.url,
                acceptedPath: isVirtual ? '/@id/' + mod.id : mod.url,
                timestamp: Date.now(),
              },
            ],
          });
        };

        invalidateAndUpdate(resolvedManifestModuleId);
        invalidateAndUpdate(
          (await server.moduleGraph.getModuleByUrl('$sendary-pages'))?.id ?? null,
        );

        const pagesFiles = existsSync(pagesDirectory)
          ? scanDirectory(pagesDirectory).map((p) => normalizePath(p))
          : [];

        // Find all pages affected by the changed file (either directly or via dependencies)
        const affectedPages: Array<{
          server: string;
          client: string;
          dependencies?: string[];
        }> = [];

        for (const page of Object.values(_pages)) {
          if (!page) continue;
          const isDep = page.dependencies?.some((dep) => isSamePath(dep, file));
          const isClientOrServer =
            isSamePath(page.client, file) || isSamePath(page.server, file);
          if (isDep || isClientOrServer) {
            affectedPages.push(page);
          }
        }

        if (pagesFiles.includes(targetNormalized)) {
          const compiledFile = changeExtension(
            join(process.cwd(), '.sendary', 'client', relative(pagesDirectory, file)),
            '.js',
          );
          for (const page of Object.values(_pages)) {
            if (page && isSamePath(page.client, compiledFile)) {
              if (!affectedPages.includes(page)) {
                affectedPages.push(page);
              }
            }
          }
        }

        for (const page of affectedPages) {
          const modules = findModulesByFile(server, page.client);
          for (const mod of modules) {
            invalidateAndUpdate(mod.id, false); // HMR update
          }
        }

        logger.info(
          `${ansi.gray('[sendary]')} ${ansi.bold(ansi.cyan(relative(process.cwd(), file)))} updated`,
          {},
        );

        if (affectedPages.length > 0) {
          return [];
        }
      },

      async buildStart() {
        if (!distInitialized) ensureDist(false);
        if (sharedState.pages) {
          _pages = sharedState.pages;
          rebuildDepIndex(_pages);
          return;
        }
        _pages = await compilePages(getCompileOptions());
        rebuildDepIndex(_pages);
      },

      async configureServer(server) {
        if (!distInitialized) ensureDist(false);
        server.watcher.unwatch(dist);

        if (sharedState.isBuildInternalServer && sharedState.pages) {
          _pages = sharedState.pages;
          rebuildDepIndex(_pages);
          initialize(options?.compileOptions?.outdir, _pages);
          return;
        }

        _pages = await compilePages(getCompileOptions());
        rebuildDepIndex(_pages);
        generateManifest(_pages, true);

        _apiRoutes = await compileApiRoutes(getCompileOptions());
        rebuildApiIndex(_apiRoutes);

        initialize(options?.compileOptions?.outdir, _pages);

        const command = env?.command ?? server.config?.command;
        if (command === 'serve') {
          resolvedMode = server.config?.mode || resolvedMode;
          resolvedEnvDir = server.config?.envDir || server.config?.root || resolvedEnvDir;
          syncDevEnv(resolvedMode, resolvedEnvDir);
          const refreshApiRoutesIfNeeded = async (changedFile: string) => {
            const pagesDir = getPagesDirPath();
            const normalizedChanged = normalizePath(changedFile);
            const normalizedApiDir = `${normalizePath(pagesDir)}/api/`;
            if (
              normalizedChanged.startsWith(normalizedApiDir) ||
              isApiFile(changedFile, pagesDir, getCompileOptions())
            ) {
              try {
                _apiRoutes = await compileApiRoutes(getCompileOptions());
                rebuildApiIndex(_apiRoutes);
              } catch (err: any) {
                const errMessage = err instanceof Error ? err.message : String(err);
                logger?.error?.(`${ansi.red('[sendary]')} ${errMessage}`);
              }
            }
          };

          const refreshPageRoutesIfNeeded = (
            changedFile: string,
            event: 'add' | 'unlink' | 'unlinkDir',
          ) => {
            const pagesDir = getPagesDirPath();
            const normalizedChanged = normalizePath(changedFile);
            const normalizedPagesDir = normalizePath(pagesDir);

            if (
              !normalizedChanged.startsWith(`${normalizedPagesDir}/`) ||
              normalizedChanged.startsWith(`${normalizedPagesDir}/api/`)
            ) {
              return;
            }

            const shouldRefresh =
              event === 'unlinkDir'
                ? Object.values(_pages || {}).some(
                    (page) =>
                      page?.source &&
                      normalizePath(page.source).startsWith(`${normalizedChanged}/`),
                  )
                : isPageFile(changedFile, pagesDir, getCompileOptions()) ||
                  (event === 'unlink' &&
                    Object.values(_pages || {}).some(
                      (page) => page?.source && isSamePath(page.source, changedFile),
                    ));

            if (!shouldRefresh) return;

            pageRefreshChain = pageRefreshChain
              .then(async () => {
                const beforeManifest = `${_manifest}`;
                _pages = await compilePages(getCompileOptions());
                rebuildDepIndex(_pages);
                const afterManifest = generateManifest(_pages, true);
                writePagesModule(dist, _pages);
                await invalidateManifestModules(server);

                const action = event === 'add' ? 'added' : 'removed';
                logger?.info?.(
                  `${ansi.gray('[sendary]')} ${ansi.bold(ansi.cyan(relative(process.cwd(), changedFile)))} ${action}`,
                  {},
                );

                if (beforeManifest !== afterManifest) {
                  server.ws?.send?.({ type: 'full-reload' });
                }
              })
              .catch((err: any) => {
                const errMessage = err instanceof Error ? err.message : String(err);
                logger?.error?.(`${ansi.red('[sendary]')} ${errMessage}`);
                server.ws?.send?.({
                  type: 'error',
                  err: {
                    message: errMessage,
                    stack: err instanceof Error ? (err.stack ?? '') : '',
                    id: changedFile,
                    plugin: 'sendary',
                  },
                });
              });
          };

          const syncEnvIfDotenv = (changedFile: string) => {
            if (
              isSamePath(dirname(changedFile), resolvedEnvDir) &&
              basename(changedFile).startsWith('.env')
            ) {
              syncDevEnv(resolvedMode, resolvedEnvDir);
            }
          };

          server.watcher?.on?.('add', (file: string) => {
            syncEnvIfDotenv(file);
            void refreshApiRoutesIfNeeded(file);
            refreshPageRoutesIfNeeded(file, 'add');
          });
          server.watcher?.on?.('change', (file: string) => {
            syncEnvIfDotenv(file);
          });
          server.watcher?.on?.('unlink', (file: string) => {
            syncEnvIfDotenv(file);
            void refreshApiRoutesIfNeeded(file);
            refreshPageRoutesIfNeeded(file, 'unlink');
          });
          server.watcher?.on?.('unlinkDir', (dir: string) => {
            refreshPageRoutesIfNeeded(dir, 'unlinkDir');
          });

          server.middlewares.use(async (req, res, next) => {
            if (_apiManifest.length === 0 || !req.url) {
              return next();
            }

            const protocol = (req.socket as any)?.encrypted ? 'https' : 'http';
            const host = req.headers.host || 'localhost';
            const requestUrl = new URL(req.url, `${protocol}://${host}`);
            const pathname = normalizeRouteKey(
              stripDevBase(requestUrl.pathname, server.config?.base),
            );

            const matched = findMatchingRoute(pathname, _apiManifest);
            if (!matched) {
              return next();
            }

            try {
              const moduleUrl = pathToFileURL(matched.buildServerPath).href;
              const apiModule = await import(`${moduleUrl}?v=${Date.now()}`);
              const handlers = extractApiHandlers(apiModule);
              const request = await nodeRequestToFetchRequest(req, requestUrl);
              const response = await dispatchApiRoute(request, pathname, [
                { manifest: matched, handlers },
              ]);
              if (!response) {
                return next();
              }
              await writeFetchResponseToNode(response, res, request.method);
            } catch (e) {
              console.error(e);
              res.statusCode = 500;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error: 'Internal Server Error',
                  detail: e instanceof Error ? e.message : String(e),
                }),
              );
            }
          });

          server.middlewares.use('/.sendary/__page_data', async (req, res) => {
            const url = new URL(req.url, 'http://localhost');
            const page = url.searchParams.get('page') || '/';

            debug(`Requested "${page}"`);

            if (page === '$IS_CONNECTED$') {
              return res.end(JSON.stringify({ connected: true }));
            }

            const clientURL = new URL(page, 'http://localhost');

            const pageManifest = findPage(clientURL.pathname);
            const routeKey = normalizeRouteKey(clientURL.pathname);

            res.setHeader('Content-Type', 'application/json');

            if (!pageManifest?.buildServerPath)
              return res.end(JSON.stringify({ props: {}, status: 404 }));

            try {
              const moduleUrl = pathToFileURL(pageManifest.buildServerPath).href;
              const serverModule: ServerModule = await import(
                `${moduleUrl}?v=${Date.now()}`
              );

              const params = matchUrlToRoute(clientURL.pathname, {
                regex: pageManifest.regexp,
                params: pageManifest.params,
                catchAllParams: pageManifest.catchAllParams,
                optionalCatchAllParams: pageManifest.optionalCatchAllParams,
              });

              let data: any = {};

              if (serverModule[PAGE_SERVER_SIDE_DATA_FUNCTION]) {
                const protocol = (req.socket as any)?.encrypted ? 'https' : 'http';
                const host = req.headers.host || 'localhost';
                const headers = new Headers();
                for (const [k, v] of Object.entries(req.headers)) {
                  if (Array.isArray(v)) {
                    for (const item of v) headers.append(k, item);
                  } else if (v !== undefined) {
                    headers.set(k, v);
                  }
                }
                const request = new Request(
                  `${protocol}://${host}${clientURL.pathname}${clientURL.search}`,
                  {
                    method: req.method || 'GET',
                    headers,
                  },
                );

                const responseHeaders = new Headers();
                data = await serverModule[PAGE_SERVER_SIDE_DATA_FUNCTION]({
                  request,
                  params: params ?? {},
                  pathname: routeKey,
                  query: clientURL.searchParams,
                  headers,
                  isDataRequest: true,
                  responseHeaders,
                });

                responseHeaders.forEach((value, key) => {
                  res.setHeader(key, value);
                });

                if (isNotFoundResult(data)) {
                  return res.end(JSON.stringify({ props: {}, status: 404 }));
                }

                if (isRedirectResult(data)) {
                  return res.end(
                    JSON.stringify({
                      props: {},
                      status: data.redirect.status ?? 307,
                      redirect: data.redirect.destination,
                    }),
                  );
                }

                return res.end(JSON.stringify({ props: data ?? {}, status: 200 }));
              }

              if (serverModule[PAGE_STATIC_PARAMS_FUNCTION]) {
                const availableParams = await serverModule[PAGE_STATIC_PARAMS_FUNCTION]();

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
                });

                if (isNotFoundResult(data)) {
                  return res.end(JSON.stringify({ props: {}, status: 404 }));
                }

                if (isRedirectResult(data)) {
                  return res.end(
                    JSON.stringify({
                      props: {},
                      status: data.redirect.status ?? 307,
                      redirect: data.redirect.destination,
                    }),
                  );
                }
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
          });
        }
      },

      transformIndexHtml(html) {
        return html.replace('%body%', '<div id="_app"></div>');
      },

      resolveId(id) {
        if (id === manifestModuleId) {
          return resolvedManifestModuleId;
        } else if (id === clientModuleId) {
          return resolvedClientModuleId;
        } else if (id === routerModuleId || id === 'sendary/router') {
          return resolvedRouterModuleId;
        }
      },

      load(id) {
        if (id === resolvedClientModuleId) {
          return {
            code: readFileSync(resolveRuntimeFile('client.mjs'), 'utf-8'),
          };
        } else if (id === resolvedManifestModuleId) {
          return {
            code: generateManifest(_pages),
          };
        } else if (id === resolvedRouterModuleId) {
          return {
            code: readFileSync(resolveRuntimeFile('router.mjs'), 'utf-8'),
          };
        }
      },
    },
    {
      name: 'sendary:router-resolve',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'sendary/router') {
          return resolvedRouterModuleId;
        }
      },
    },
    sendaryImagePlugin(),
    sendaryBuild(
      {
        ...options?.compileOptions,
        pagesDir: options?.pagesDir ?? options?.compileOptions?.pagesDir,
        extensions: options?.extensions ?? options?.compileOptions?.extensions,
        ignore: options?.ignore ?? options?.compileOptions?.ignore,
      },
      sharedState,
      options || {},
    ),
  ];
}
