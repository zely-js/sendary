import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { ConfigEnv, loadEnv, Plugin, searchForWorkspaceRoot } from 'vite';

import type { PageManifest } from '$sendary-manifest';

import { BaseConfig, SSRCacheConfig } from '~/config/types';
import { initialize, writePagesModule } from '~/core';
import { getIndexHtml, invalidateIndexHtmlCache } from '~/core/index.html';
import { writeRoutesDts } from '~/core/routes-dts';
import {
  compileApiRoutes,
  CompiledApiRouteEntry,
  compilePages,
  CompiledRouteEntry,
  resolvePagesDirs,
} from '~/core/routing';
import { compileApiRouteBatch, compilePageBatch } from '~/compiler';
import { isApiFile, isPageFile, scanDirectory } from '~/utils/fs';
import { normalizeRouteKey } from '~/utils/url';
import { convertToRegex, isSpecialRouteKey, resolveLayoutChain } from '~/utils/urlPath';
import { findMatchingRoute, findPage as findPageDev } from '~/utils/find';
import { ApiRouteManifest, dispatchApiRoute, extractApiHandlers } from '~/ssr/handler';
import { nodeRequestToFetchRequest, writeFetchResponseToNode } from '~/ssr/adapters';

import { sendaryBuild, SharedBuildState } from './build';
import { rewriteHtmlLangAndDir, stripLocalePrefix } from './builder/seo';
import { createPageDataMiddleware } from './dev/page-data';
import { sendaryImagePlugin } from './image-plugin';
import type { SendaryI18nConfig } from '~/config/types';
import { changeExtension, isSamePath, normalizePath } from '~/utils/path';
import { ansi } from '~/utils/ansi';
import {
  normalizeViteAliases,
  NormalizedAlias,
  stripServerExports,
} from '~/compiler/vite-transform';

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

  const getPagesDirPaths = () => {
    const dir = options?.pagesDir ?? options?.compileOptions?.pagesDir;
    return resolvePagesDirs(dir);
  };

  const findOwnerPagesDir = (targetNormalized: string): string | undefined => {
    const dirs = getPagesDirPaths();
    for (let i = dirs.length - 1; i >= 0; i -= 1) {
      const normalized = normalizePath(dirs[i]);
      if (targetNormalized.startsWith(`${normalized}/`)) {
        return dirs[i];
      }
    }
    return undefined;
  };

  const getIndexHtmlPath = () => join(process.cwd(), 'index.html');

  const resolveHtmlTemplate = (): string => {
    const clientScript = '<script src="/.sendary/client.js" type="module"></script>';
    let html = getIndexHtml(options?.html);
    const hasHeadPlaceholder = html.includes('%head%');
    const hasClientScript = html.includes('/.sendary/client.js');

    if (hasHeadPlaceholder) {
      html = html.replace('%head%', clientScript);
    } else if (!hasClientScript) {
      if (/<\/head>/i.test(html)) {
        html = html.replace(/<\/head>/i, `  ${clientScript}\n  </head>`);
      } else {
        html = `${clientScript}\n${html}`;
      }
    }

    return html;
  };

  const isPathOutside = (targetPath: string, rootDir: string): boolean => {
    const rel = relative(rootDir, targetPath);
    return (
      rel.startsWith('..') ||
      (rel.length > 0 && resolve(rootDir, rel) !== resolve(targetPath))
    );
  };

  const getCompileOptions = () => ({
    ...options?.compileOptions,
    pagesDir: options?.pagesDir ?? options?.compileOptions?.pagesDir,
    extensions: options?.extensions ?? options?.compileOptions?.extensions,
    ignore: options?.ignore ?? options?.compileOptions?.ignore,
    aliases: [...(options?.compileOptions?.aliases ?? []), ...resolvedAliases],
    i18n: sharedState.i18n ?? options?.i18n ?? options?.compileOptions?.i18n,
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
      const entry = rawManif[pagePath];
      const converted = convertToRegex(pagePath);
      const relativePath = relative(dist, entry.client).replace(/\\/g, '/');
      const layoutSourceKey = entry.baseRoute ?? pagePath;
      const layouts = isSpecialRouteKey(pagePath)
        ? []
        : resolveLayoutChain(layoutSourceKey, allKeys);
      const renderMode = entry.renderMode ?? 'ssg';
      const extraFields = [
        entry.locale !== undefined ? `locale: ${JSON.stringify(entry.locale)}` : '',
        entry.baseRoute !== undefined
          ? `baseRoute: ${JSON.stringify(entry.baseRoute)}`
          : '',
      ].filter(Boolean);
      const extraStr = extraFields.length ? `, ${extraFields.join(', ')}` : '';
      const code = `{path: ${JSON.stringify(pagePath)}, regexp: ${converted.regex.toString()}, params: ${JSON.stringify(converted.params)}, catchAllParams: ${JSON.stringify(converted.catchAllParams ?? [])}, optionalCatchAllParams: ${JSON.stringify(converted.optionalCatchAllParams ?? [])}, buildPath: ${JSON.stringify(relativePath)}, originalPath: ${JSON.stringify(pagePath)}, renderMode: ${JSON.stringify(renderMode)}, layouts: ${JSON.stringify(layouts)}${extraStr}}`;

      manifest.push(code);
      _manifest_object.push({
        path: pagePath,
        originalPath: pagePath,
        regexp: converted.regex,
        params: converted.params,
        catchAllParams: converted.catchAllParams ?? [],
        optionalCatchAllParams: converted.optionalCatchAllParams ?? [],
        buildPath: relativePath,
        buildServerPath: entry.server,
        renderMode,
        layouts,
        ...(entry.locale !== undefined ? { locale: entry.locale } : {}),
        ...(entry.baseRoute !== undefined ? { baseRoute: entry.baseRoute } : {}),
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
        const resolvedI18n =
          options?.i18n ??
          sharedState.i18n ??
          (config as { __sendaryI18n?: SendaryI18nConfig }).__sendaryI18n;
        sharedState.i18n = resolvedI18n;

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

        const cwd = process.cwd();
        const pagesDirs = getPagesDirPaths();
        const needsFsAllow =
          pagesDirs.some((dir) => isPathOutside(dir, cwd)) || isPathOutside(dist, cwd);
        if (needsFsAllow) {
          config.server ??= {};
          config.server.fs ??= {};
          const allowSet = new Set<string>(config.server.fs.allow ?? []);
          allowSet.add(searchForWorkspaceRoot(cwd));
          allowSet.add(cwd);
          allowSet.add(dist);
          for (const dir of pagesDirs) {
            allowSet.add(dir);
          }
          config.server.fs.allow = Array.from(allowSet);
        }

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
        const normalizedCleanId = normalizePath(cleanId);
        if (!findOwnerPagesDir(normalizedCleanId)) return null;
        if (!/\.(tsx|jsx|ts|js)$/.test(cleanId)) return null;

        const result = await stripServerExports(code, cleanId);
        if (!result.stripped) return null;
        return { code: result.code, map: null };
      },

      async handleHotUpdate({ server, file }) {
        if (file.includes('.sendary')) return [];

        await pageRefreshChain;

        const targetNormalized = normalizePath(file);
        const indexHtmlPath = normalizePath(getIndexHtmlPath());
        if (targetNormalized === indexHtmlPath) {
          invalidateIndexHtmlCache();
          if (_pages) initialize(dist, _pages, options?.html);
          server.ws.send({ type: 'full-reload' });
          return [];
        }

        const pagesDirectories = getPagesDirPaths();
        const ownerPagesDir = findOwnerPagesDir(targetNormalized);
        const isInsidePages = Boolean(ownerPagesDir);
        const isInsideApi = ownerPagesDir
          ? targetNormalized.startsWith(`${normalizePath(ownerPagesDir)}/api/`)
          : false;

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
              const uniqueSources = Array.from(
                new Set(filesToRecompile.map((f) => f.source)),
              );
              const recompiled = await compilePageBatch(
                uniqueSources,
                getCompileOptions(),
              );
              for (const { routeKey, source } of filesToRecompile) {
                if (recompiled[source]) {
                  _pages[routeKey] = {
                    ..._pages[routeKey],
                    ...recompiled[source],
                    source,
                  };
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

        const pagesFiles = pagesDirectories.flatMap((dir) =>
          existsSync(dir) ? scanDirectory(dir).map((p) => normalizePath(p)) : [],
        );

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

        if (pagesFiles.includes(targetNormalized) && ownerPagesDir) {
          const compiledFile = changeExtension(
            join(dist, 'client', relative(ownerPagesDir, file)),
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
          initialize(options?.compileOptions?.outdir, _pages, options?.html);
          return;
        }

        _pages = await compilePages(getCompileOptions());
        rebuildDepIndex(_pages);
        generateManifest(_pages, true);

        _apiRoutes = await compileApiRoutes(getCompileOptions());
        rebuildApiIndex(_apiRoutes);

        initialize(options?.compileOptions?.outdir, _pages, options?.html);

        const command = env?.command ?? server.config?.command;
        if (command === 'serve') {
          resolvedMode = server.config?.mode || resolvedMode;
          resolvedEnvDir = server.config?.envDir || server.config?.root || resolvedEnvDir;
          syncDevEnv(resolvedMode, resolvedEnvDir);
          const refreshApiRoutesIfNeeded = async (changedFile: string) => {
            const normalizedChanged = normalizePath(changedFile);
            const matchedDir = findOwnerPagesDir(normalizedChanged);
            if (!matchedDir) return;
            const normalizedApiDir = `${normalizePath(matchedDir)}/api/`;
            if (
              normalizedChanged.startsWith(normalizedApiDir) ||
              isApiFile(changedFile, matchedDir, getCompileOptions())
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
            const normalizedChanged = normalizePath(changedFile);
            const matchedDir = findOwnerPagesDir(normalizedChanged);

            if (
              !matchedDir ||
              normalizedChanged.startsWith(`${normalizePath(matchedDir)}/api/`)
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
                : isPageFile(changedFile, matchedDir, getCompileOptions()) ||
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

          server.middlewares.use(
            '/.sendary/__page_data',
            createPageDataMiddleware(
              findPage,
              () => sharedState.i18n ?? options?.i18n ?? options?.compileOptions?.i18n,
            ),
          );

          return () => {
            server.middlewares.use(async (req, res, next) => {
              if (existsSync(getIndexHtmlPath())) {
                return next();
              }
              if (req.method !== 'GET' && req.method !== 'HEAD') {
                return next();
              }
              const rawUrl = req.url || '/';
              const urlPath = rawUrl.split('?')[0];
              if (
                urlPath.startsWith('/@') ||
                urlPath.startsWith('/.sendary/') ||
                urlPath.startsWith('/node_modules/')
              ) {
                return next();
              }
              const accept = req.headers.accept || '';
              if (!accept.includes('text/html') && !accept.includes('*/*')) {
                return next();
              }
              const lastSegment = urlPath.split('/').pop() || '';
              if (lastSegment.includes('.') && !lastSegment.endsWith('.html')) {
                return next();
              }

              try {
                const html = await server.transformIndexHtml(
                  rawUrl,
                  resolveHtmlTemplate(),
                );
                res.statusCode = 200;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(req.method === 'HEAD' ? undefined : html);
              } catch (err) {
                next(err);
              }
            });
          };
        }
      },

      transformIndexHtml(html, ctx) {
        let output = html
          .replace('%body%', '<div id="_app"></div>')
          .replace('%head%', '<script src="/.sendary/client.js" type="module"></script>');
        const i18n = sharedState.i18n ?? options?.i18n ?? options?.compileOptions?.i18n;
        if (i18n) {
          const reqPath = (ctx?.originalUrl ?? ctx?.path ?? '/').split('?')[0];
          const { locale } = stripLocalePrefix(reqPath, i18n);
          output = rewriteHtmlLangAndDir(output, locale, i18n);
        }
        return output;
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
        if (id === 'sendary/router' || id === routerModuleId) {
          return resolvedRouterModuleId;
        }
      },
    },
    {
      name: 'sendary:virtual-html',
      enforce: 'pre',
      resolveId(id) {
        const indexHtmlPath = resolve(getIndexHtmlPath());
        if (existsSync(indexHtmlPath)) return null;
        if (id === 'index.html' || normalizePath(id) === normalizePath(indexHtmlPath)) {
          return indexHtmlPath;
        }
        return null;
      },
      load(id) {
        const indexHtmlPath = resolve(getIndexHtmlPath());
        if (existsSync(indexHtmlPath)) return null;
        if (normalizePath(id) === normalizePath(indexHtmlPath)) {
          return resolveHtmlTemplate();
        }
        return null;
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
