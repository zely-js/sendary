import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, searchForWorkspaceRoot, type Plugin } from 'vite';
import { sendary } from 'sendary';
import { sendaryI18n } from '@sendary/i18n';

import { loadDocsConfig } from '../config/loader';
import { resolveDocsConfig, serializeClientConfig } from '../config/resolve';
import { setRuntimeConfig } from '../config/runtime';
import type { DocsConfig, ResolvedDocsConfig } from '../config/types';
import { createSearchIndexPlugin } from './search-index';
import { createSitemapAndLlmsPlugin } from './sitemap-llms';

const CONFIG_VIRTUAL_ID = '$sendary-docs-config';
const RESOLVED_CONFIG_VIRTUAL_ID = `\0${CONFIG_VIRTUAL_ID}`;
const THEME_VIRTUAL_ID = '$sendary-docs-theme';
const RESOLVED_THEME_VIRTUAL_ID = `\0${THEME_VIRTUAL_ID}`;

export interface SendaryDocsPluginOptions {
  /** Project root directory. Defaults to `process.cwd()`. */
  root?: string;
  /** Explicit path to `docs.config.ts`. */
  configFile?: string;
  /** Vite mode used when loading config and `.env` files. */
  mode?: string;
  /** Pass config directly instead of loading from disk. */
  config?: DocsConfig;
}

function getPackageRoot(): string {
  const dir =
    typeof __dirname !== 'undefined'
      ? __dirname
      : dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(dir, '..');
  if (existsSync(join(candidate, 'pages'))) {
    return candidate;
  }
  return resolve(dir, '..', '..');
}

function normalizeFsPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function escapeJsString(value: string): string {
  return JSON.stringify(value);
}

function buildHtmlTemplate(config: ResolvedDocsConfig): string {
  const defaultMode = config.theme.defaultMode;
  const antiFoucScript = `<script>(function(){try{var k="theme";var t=localStorage.getItem(k);var m=(t==="dark"||t==="white")?t:${escapeJsString(defaultMode)};document.documentElement.className=m;document.documentElement.style.colorScheme=m==="dark"?"dark":"light";}catch(e){}})();</script>`;
  const extraHead = config.head.length ? `\n    ${config.head.join('\n    ')}` : '';

  return `<!doctype html>
<html lang="${config.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${antiFoucScript}${extraHead}
    %head%
  </head>
  <body>
    %body%
  </body>
</html>`;
}

function buildThemeModuleCode(config: ResolvedDocsConfig, pkgRoot: string): string {
  const imports: string[] = [
    `import 'remixicon/fonts/remixicon.css';`,
    `import ${escapeJsString(normalizeFsPath(join(pkgRoot, 'styles', 'global.css')))};`,
    `import ${escapeJsString(normalizeFsPath(join(pkgRoot, 'styles', 'style.css')))};`,
  ];

  for (const stylePath of config.theme.styles) {
    const resolved =
      stylePath.startsWith('.') || isAbsolute(stylePath)
        ? normalizeFsPath(resolve(config.rootDir, stylePath))
        : stylePath;
    imports.push(`import ${escapeJsString(resolved)};`);
  }

  let mdxExport = 'export const mdxComponents = {};';
  if (config.mdx.components) {
    const compPath = normalizeFsPath(resolve(config.rootDir, config.mdx.components));
    imports.push(`import * as __userMdx from ${escapeJsString(compPath)};`);
    mdxExport =
      'export const mdxComponents = __userMdx["components"] || __userMdx["default"] || {};';
  }

  let slotExport = 'export const LayoutSlot = null;';
  if (config.theme.layoutSlot) {
    const slotPath = normalizeFsPath(resolve(config.rootDir, config.theme.layoutSlot));
    imports.push(`import * as __userSlot from ${escapeJsString(slotPath)};`);
    slotExport =
      'export const LayoutSlot = __userSlot["default"] || __userSlot["LayoutSlot"] || null;';
  }

  return `${imports.join('\n')}\n${mdxExport}\n${slotExport}\n`;
}

function syncEnv(mode: string, envDir: string): void {
  const loaded = loadEnv(mode, envDir, '');
  for (const [key, value] of Object.entries(loaded)) {
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

export async function sendaryDocs(
  options: SendaryDocsPluginOptions = {},
): Promise<Plugin[]> {
  const rootDir = resolve(options.root ?? process.cwd());
  const mode =
    options.mode ??
    (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  syncEnv(mode, rootDir);

  let configDeps: string[] = [];
  let rawConfig: DocsConfig;

  if (options.config) {
    rawConfig = options.config;
  } else {
    const loaded = await loadDocsConfig(rootDir, mode, options.configFile);
    rawConfig = loaded.config;
    configDeps = loaded.dependencies;
  }

  let resolvedConfig = resolveDocsConfig(rawConfig, rootDir);
  setRuntimeConfig(resolvedConfig);

  const pkgRoot = getPackageRoot();
  const pkgPagesDir = join(pkgRoot, 'pages');
  const userPagesDir = join(rootDir, 'pages');
  const pagesDir = existsSync(userPagesDir) ? [pkgPagesDir, userPagesDir] : [pkgPagesDir];

  const userIgnore = resolvedConfig.sendary?.ignore ?? [];
  const ignore = resolvedConfig.blog.enabled ? userIgnore : [/^blog\//, ...userIgnore];

  const getConfig = () => resolvedConfig;
  const getConfigDeps = () => configDeps;

  const docsVirtualPlugin: Plugin = {
    name: 'sendary-docs:core',
    enforce: 'pre',

    config(viteConfig) {
      viteConfig.optimizeDeps ??= {};
      const includeSet = new Set<string>(viteConfig.optimizeDeps.include ?? []);
      includeSet.add('react');
      includeSet.add('react-dom');
      includeSet.add('react-dom/client');
      includeSet.add('react/jsx-runtime');
      includeSet.add('react/jsx-dev-runtime');
      viteConfig.optimizeDeps.include = Array.from(includeSet);
      viteConfig.optimizeDeps.exclude = [
        ...(viteConfig.optimizeDeps.exclude ?? []),
        '@sendary/docs',
        '@sendary/docs/client',
        '@sendary/i18n',
        '@sendary/i18n/client',
        '@sendary/i18n/shared',
        '$sendary-i18n-config',
        CONFIG_VIRTUAL_ID,
        THEME_VIRTUAL_ID,
      ];

      viteConfig.ssr ??= {};
      if (viteConfig.ssr.noExternal !== true) {
        const current = viteConfig.ssr.noExternal;
        const additions = ['@sendary/docs', '@sendary/i18n'];
        if (Array.isArray(current)) {
          const next = [...current];
          for (const pkg of additions) {
            if (!next.includes(pkg)) next.push(pkg);
          }
          viteConfig.ssr.noExternal = next;
        } else if (current) {
          viteConfig.ssr.noExternal = [current, ...additions];
        } else {
          viteConfig.ssr.noExternal = additions;
        }
      }

      viteConfig.server ??= {};
      viteConfig.server.fs ??= {};
      const allow = new Set<string>(viteConfig.server.fs.allow ?? []);
      allow.add(searchForWorkspaceRoot(rootDir));
      allow.add(rootDir);
      allow.add(pkgRoot);
      viteConfig.server.fs.allow = Array.from(allow);
    },

    configResolved(viteResolved) {
      syncEnv(viteResolved.mode, viteResolved.envDir || rootDir);
      setRuntimeConfig(resolvedConfig);
    },

    resolveId(id) {
      if (id === CONFIG_VIRTUAL_ID) return RESOLVED_CONFIG_VIRTUAL_ID;
      if (id === THEME_VIRTUAL_ID) return RESOLVED_THEME_VIRTUAL_ID;
      return null;
    },

    load(id) {
      if (id === RESOLVED_CONFIG_VIRTUAL_ID) {
        const clientCfg = serializeClientConfig(resolvedConfig);
        return `export default ${JSON.stringify(clientCfg)};`;
      }
      if (id === RESOLVED_THEME_VIRTUAL_ID) {
        return buildThemeModuleCode(resolvedConfig, pkgRoot);
      }
      return null;
    },

    configureServer(server) {
      const watchDirs = new Set<string>();
      for (const section of resolvedConfig.sections) {
        watchDirs.add(join(rootDir, section.directory));
      }
      if (resolvedConfig.i18n) {
        watchDirs.add(join(rootDir, 'locales'));
        for (const loc of resolvedConfig.i18n.localeKeys) {
          if (loc !== resolvedConfig.i18n.defaultLocale) {
            watchDirs.add(join(rootDir, loc));
          }
          const locCfg = resolvedConfig.i18n.locales[loc];
          for (const sec of locCfg?.sections ?? []) {
            watchDirs.add(join(rootDir, sec.directory));
          }
        }
      }
      if (resolvedConfig.blog.enabled) {
        watchDirs.add(
          isAbsolute(resolvedConfig.blog.dir)
            ? resolvedConfig.blog.dir
            : join(rootDir, resolvedConfig.blog.dir),
        );
      }
      for (const dep of configDeps) {
        const resolvedDep = resolve(rootDir, dep);
        if (existsSync(resolvedDep)) {
          watchDirs.add(resolvedDep);
        }
      }
      for (const dir of watchDirs) {
        if (existsSync(dir)) {
          server.watcher.add(dir);
        }
      }

      const onContentChange = async (filePath: string) => {
        const normalized = normalizeFsPath(filePath);
        const deps = new Set(configDeps.map((d) => normalizeFsPath(resolve(rootDir, d))));

        if (!options.config && deps.has(normalized)) {
          try {
            const reloaded = await loadDocsConfig(
              rootDir,
              'development',
              options.configFile,
            );
            configDeps = reloaded.dependencies;
            resolvedConfig = resolveDocsConfig(reloaded.config, rootDir);
            setRuntimeConfig(resolvedConfig);

            const cfgMod = server.moduleGraph.getModuleById(RESOLVED_CONFIG_VIRTUAL_ID);
            if (cfgMod) server.moduleGraph.invalidateModule(cfgMod);
            const themeMod = server.moduleGraph.getModuleById(RESOLVED_THEME_VIRTUAL_ID);
            if (themeMod) server.moduleGraph.invalidateModule(themeMod);

            server.ws.send({ type: 'full-reload' });
          } catch (err) {
            server.config.logger.error(
              `[@sendary/docs] Failed to reload config: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
          return;
        }

        if (normalized.endsWith('.md') || normalized.endsWith('.mdx')) {
          server.ws.send({ type: 'full-reload' });
        }
      };

      server.watcher.on('add', onContentChange);
      server.watcher.on('change', onContentChange);
      server.watcher.on('unlink', onContentChange);
    },
  };

  const docsExternalEsbuild = [
    CONFIG_VIRTUAL_ID,
    THEME_VIRTUAL_ID,
    '@sendary/docs',
    '@sendary/docs/client',
    '@sendary/docs/server',
    '@sendary/i18n',
    '@sendary/i18n/client',
    '@sendary/i18n/shared',
    '$sendary-i18n-config',
    ...(resolvedConfig.sendary?.compileOptions?.external ?? []),
  ];

  const stripClientFromServerPlugin = {
    name: 'sendary-docs:strip-client-from-server',
    setup(build: any) {
      if (build.initialOptions.platform !== 'node') return;
      build.onResolve(
        {
          filter:
            /^(@sendary\/docs\/client|@sendary\/i18n\/client|\$sendary-docs-config|\$sendary-docs-theme|\$sendary-i18n-config)$/,
        },
        (args: any) => ({
          path: args.path,
          external: true,
          sideEffects: false,
        }),
      );
    },
  };

  const i18nPlugins: Plugin[] = resolvedConfig.i18n
    ? [
        sendaryI18n({
          defaultLocale: resolvedConfig.i18n.defaultLocale,
          locales: resolvedConfig.i18n.localeKeys,
          prefixDefaultLocale: resolvedConfig.i18n.prefixDefaultLocale,
          labels: Object.fromEntries(
            resolvedConfig.i18n.localeKeys.map((k) => [
              k,
              resolvedConfig.i18n!.locales[k].label,
            ]),
          ),
          htmlLangs: Object.fromEntries(
            resolvedConfig.i18n.localeKeys.map((k) => [
              k,
              resolvedConfig.i18n!.locales[k].lang,
            ]),
          ),
          dirs: Object.fromEntries(
            resolvedConfig.i18n.localeKeys.map((k) => [
              k,
              resolvedConfig.i18n!.locales[k].dir,
            ]),
          ),
          site: resolvedConfig.url || undefined,
          hreflang: Boolean(resolvedConfig.url),
          exclude: ['/llms.txt', '/sitemap.xml', '/search-index.json'],
        }),
      ]
    : [];

  const sendaryPlugins = sendary({
    ...resolvedConfig.sendary,
    pagesDir,
    ignore,
    html: () => buildHtmlTemplate(resolvedConfig),
    compileOptions: {
      ...resolvedConfig.sendary?.compileOptions,
      external: docsExternalEsbuild,
      esbuildPlugins: [
        stripClientFromServerPlugin,
        ...(resolvedConfig.sendary?.compileOptions?.esbuildPlugins ?? []),
      ],
    },
  });

  return [
    docsVirtualPlugin,
    ...i18nPlugins,
    ...sendaryPlugins,
    createSearchIndexPlugin(getConfig, getConfigDeps),
    createSitemapAndLlmsPlugin(getConfig),
  ];
}
