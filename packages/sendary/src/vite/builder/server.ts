import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { build } from 'esbuild';
import type { Manifest } from 'vite';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
} from '~/compiler/constants';
import { assetPlugin, sideEffectPlugin, vmPlugin } from '~/compiler/plugin';
import { viteAliasPlugin } from '~/compiler/vite-transform';
import {
  CompileOptions,
  NetlifyAdapterOptions,
  ServerAdapterOption,
  VercelAdapterOptions,
} from '~/config/types';
import { CompiledApiRouteEntry, CompiledRouteEntry } from '~/core/routing';
import { getUniqueArray } from '~/utils/array';
import { Spinner } from '~/utils/spinner';
import { convertToRegex, isSpecialRouteKey, resolveLayoutChain } from '~/utils/urlPath';
import {
  createNetlifyFunctionConfig,
  createVercelRewrites,
  findMissingVercelRewrites,
} from '~/ssr/adapters';

import { collectCssFiles, collectJavaScriptFiles } from './ssr';

export interface ServerBuildResult {
  outDir: string;
  entryFile: string;
  serverFile?: string;
  adapter: string;
  manifestFile: string;
  routes: string[];
  apiRoutes: string[];
}

function resolveAdapterOutput(
  adapter: ServerAdapterOption,
  ctx: {
    outDir: string;
    serverOutDir: string;
    base?: string;
    routes: string[];
    apiRoutes: string[];
  },
): { name: string; filename: string; content: string } | null {
  if (adapter === 'none') {
    return null;
  }

  if (typeof adapter === 'object') {
    return {
      name: 'custom',
      filename: adapter.filename,
      content: adapter.generate({
        entryImport: './entry.mjs',
        outDir: ctx.outDir,
        serverOutDir: ctx.serverOutDir,
        base: ctx.base,
        routes: ctx.routes,
        apiRoutes: ctx.apiRoutes,
      }),
    };
  }

  switch (adapter) {
    case 'cloudflare':
      return {
        name: 'cloudflare',
        filename: 'worker.mjs',
        content: `import { createCloudflareAdapter } from 'sendary/server';
import { handler } from './entry.mjs';

export default createCloudflareAdapter(handler);
`,
      };
    case 'vercel':
      return {
        name: 'vercel',
        filename: 'vercel.mjs',
        content: `import { createVercelAdapter } from 'sendary/server';
import { handler } from './entry.mjs';

const adapter = createVercelAdapter(handler);

export const GET = adapter.GET;
export const POST = adapter.POST;
export const PUT = adapter.PUT;
export const PATCH = adapter.PATCH;
export const DELETE = adapter.DELETE;
export const HEAD = adapter.HEAD;
export const OPTIONS = adapter.OPTIONS;
export const fetch = adapter.fetch;
export default adapter;
`,
      };
    case 'netlify': {
      const netlifyConfig = createNetlifyFunctionConfig(ctx.routes, ctx.apiRoutes);
      return {
        name: 'netlify',
        filename: 'netlify.mjs',
        content: `import { createNetlifyAdapter } from 'sendary/server';
import { handler } from './entry.mjs';

export const config = ${JSON.stringify(netlifyConfig, null, 2)};

export default createNetlifyAdapter(handler);
`,
      };
    }
    case 'node':
    default: {
      const relativeStaticDir =
        relative(ctx.serverOutDir, ctx.outDir).replace(/\\/g, '/') || '.';
      return {
        name: 'node',
        filename: 'server.mjs',
        content: `import http from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createNodeAdapter } from 'sendary/server';
import { handler } from './entry.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const staticDir = resolve(__dirname, ${JSON.stringify(relativeStaticDir)});
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST;

export const server = http.createServer(
  createNodeAdapter(handler, {
    staticDir,
  }),
);

server.listen(port, host, () => {
  const displayHost = host || 'localhost';
  console.log(\`Sendary server listening on http://\${displayHost}:\${port}\`);
});
`,
      };
    }
  }
}

function toImportPath(fromDir: string, targetFile: string): string {
  const rel = relative(fromDir, targetFile).replace(/\\/g, '/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Emits a production server bundle (`<outDir>/server/entry.mjs`) whenever the app
 * contains one or more SSR routes (`getServerSideProps` or `dynamic = true`)
 * or API routes (`pages/api/**`).
 * Returns `null` for pure SSG apps so no server artifacts are emitted.
 */
export async function createServerBuild(
  pages: Record<string, CompiledRouteEntry>,
  outdir: string,
  template: string,
  manifest: Manifest,
  compilerOptions: CompileOptions = {},
  options?: {
    base?: string;
    compileOutDir?: string;
    adapter?: ServerAdapterOption;
    serverOutDir?: string;
    serverHeaders?: Record<string, string>;
    vercel?: VercelAdapterOptions;
    netlify?: NetlifyAdapterOptions;
    apiRoutes?: Record<string, CompiledApiRouteEntry>;
  },
): Promise<ServerBuildResult | null> {
  const cwd = process.cwd();
  const compileOutDir = options?.compileOutDir ?? join(cwd, '.sendary');
  const allPageKeys = Object.keys(pages);
  const ssrPageKeys: string[] = [];
  const apiRoutesMap = options?.apiRoutes ?? {};
  const apiRouteKeys = Object.keys(apiRoutesMap);

  for (const pageName of allPageKeys) {
    if (isSpecialRouteKey(pageName)) continue;
    const page = pages[pageName];
    if (!page?.source) continue;

    if (page.renderMode === 'ssr') {
      if (page.server) {
        const serverMod = await import(pathToFileURL(page.server).href);
        if (
          serverMod[PAGE_SERVER_SIDE_DATA_FUNCTION] ||
          serverMod[PAGE_DYNAMIC_EXPORT] === true
        ) {
          ssrPageKeys.push(pageName);
        }
      } else {
        ssrPageKeys.push(pageName);
      }
    }
  }

  if (ssrPageKeys.length === 0 && apiRouteKeys.length === 0) {
    return null;
  }

  const startTime = performance.now();
  const spinner = new Spinner();
  spinner.message = 'Generating server bundle...';
  spinner.start();

  const intermediateEntry = join(compileOutDir, 'intermediate', 'ssr-entry.ts');
  const intermediateDir = dirname(intermediateEntry);
  await mkdir(intermediateDir, { recursive: true });

  const layoutKeysSet = new Set<string>();
  if (pages['[layout]']?.source) {
    layoutKeysSet.add('[layout]');
  }
  for (const pageName of ssrPageKeys) {
    const layoutSourceKey = pages[pageName]?.baseRoute ?? pageName;
    for (const layoutKey of resolveLayoutChain(layoutSourceKey, allPageKeys)) {
      if (pages[layoutKey]?.source) {
        layoutKeysSet.add(layoutKey);
      }
    }
  }

  const imports: string[] = [
    `import { createRequestHandler, extractApiHandlers } from 'sendary/server';`,
  ];

  const layoutVarMap = new Map<string, string>();
  let layoutIdx = 0;
  for (const layoutKey of layoutKeysSet) {
    const varName = `__sendary_layout_${layoutIdx++}`;
    layoutVarMap.set(layoutKey, varName);
    const importPath = toImportPath(intermediateDir, pages[layoutKey].source!);
    imports.push(`import * as ${varName} from ${JSON.stringify(importPath)};`);
  }

  let errorVarName: string | null = null;
  if (pages['[error]']?.source) {
    errorVarName = '__sendary_error';
    const importPath = toImportPath(intermediateDir, pages['[error]'].source!);
    imports.push(`import * as ${errorVarName} from ${JSON.stringify(importPath)};`);
  }

  const routeEntriesCode: string[] = [];

  for (let i = 0; i < ssrPageKeys.length; i++) {
    const pageName = ssrPageKeys[i];
    const page = pages[pageName];
    const varName = `__sendary_page_${i}`;
    const importPath = toImportPath(intermediateDir, page.source!);
    imports.push(`import * as ${varName} from ${JSON.stringify(importPath)};`);

    const converted = convertToRegex(pageName);
    const layoutSourceKey = pages[pageName]?.baseRoute ?? pageName;
    const layoutChainKeys = resolveLayoutChain(layoutSourceKey, allPageKeys);
    const layoutExprs = layoutChainKeys
      .map((k) => layoutVarMap.get(k))
      .filter(Boolean)
      .map((v) => `${v}.default`);

    const compiledFile = relative(cwd, page.client).replace(/\\/g, '/');
    const pageCss = collectCssFiles(manifest, compiledFile);
    const pageScripts = collectJavaScriptFiles(manifest, compiledFile);

    const chainCss: string[] = [];
    const chainScripts: string[] = [];
    for (const layoutKey of layoutChainKeys) {
      const layoutEntry = pages[layoutKey];
      if (!layoutEntry?.client) continue;
      const layoutCompiled = relative(cwd, layoutEntry.client).replace(/\\/g, '/');
      chainCss.push(...collectCssFiles(manifest, layoutCompiled));
      const layoutScript = manifest[layoutCompiled]?.file;
      if (layoutScript) chainScripts.push(layoutScript);
    }

    const cssFiles = getUniqueArray([...pageCss, ...chainCss]);
    const scripts = getUniqueArray([...chainScripts, ...pageScripts].filter(Boolean));

    routeEntriesCode.push(`  {
    manifest: {
      path: ${JSON.stringify(pageName)},
      originalPath: ${JSON.stringify(pageName)},
      regexp: ${converted.regex.toString()},
      params: ${JSON.stringify(converted.params)},
      catchAllParams: ${JSON.stringify(converted.catchAllParams ?? [])},
      optionalCatchAllParams: ${JSON.stringify(converted.optionalCatchAllParams ?? [])},
      buildPath: '',
      buildServerPath: '',
      renderMode: 'ssr',
      layouts: ${JSON.stringify(layoutChainKeys)},
    },
    component: ${varName}.default,
    layouts: [${layoutExprs.join(', ')}],
    getServerSideProps: ${varName}.${PAGE_SERVER_SIDE_DATA_FUNCTION},
    cssFiles: ${JSON.stringify(cssFiles)},
    scripts: ${JSON.stringify(scripts)},
  }`);
  }

  const apiRouteEntriesCode: string[] = [];
  for (let i = 0; i < apiRouteKeys.length; i++) {
    const apiRoutePath = apiRouteKeys[i];
    const apiRoute = apiRoutesMap[apiRoutePath];
    if (!apiRoute?.source) continue;

    const varName = `__sendary_api_${i}`;
    const importPath = toImportPath(intermediateDir, apiRoute.source);
    imports.push(`import * as ${varName} from ${JSON.stringify(importPath)};`);

    const converted = convertToRegex(apiRoutePath);
    apiRouteEntriesCode.push(`  {
    manifest: {
      path: ${JSON.stringify(apiRoutePath)},
      regexp: ${converted.regex.toString()},
      params: ${JSON.stringify(converted.params)},
      catchAllParams: ${JSON.stringify(converted.catchAllParams ?? [])},
      optionalCatchAllParams: ${JSON.stringify(converted.optionalCatchAllParams ?? [])},
    },
    handlers: extractApiHandlers(${varName}),
  }`);
  }

  const rootLayoutExpr = layoutVarMap.has('[layout]')
    ? `${layoutVarMap.get('[layout]')}.default`
    : 'undefined';
  const errorExpr = errorVarName ? `${errorVarName}.default` : 'undefined';

  const entrySource = `${imports.join('\n')}

export const template = ${JSON.stringify(template)};
export const base = ${JSON.stringify(options?.base)};
export const defaultHeaders = ${JSON.stringify(options?.serverHeaders)};
export const DefaultLayoutComponent = ${rootLayoutExpr};
export const ErrorComponent = ${errorExpr};

export const routes = [
${routeEntriesCode.join(',\n')}
];

export const apiRoutes = [
${apiRouteEntriesCode.join(',\n')}
];

export function createHandler(overrides = {}) {
  return createRequestHandler({
    routes,
    apiRoutes,
    template,
    base,
    ...(defaultHeaders ? { headers: defaultHeaders } : {}),
    ...(DefaultLayoutComponent ? { DefaultLayoutComponent } : {}),
    ...(ErrorComponent ? { ErrorComponent } : {}),
    ...overrides,
  });
}

export const handler = createHandler();
export default handler;
`;

  await writeFile(intermediateEntry, entrySource, 'utf-8');

  const resolvedOutDir = resolve(cwd, outdir);
  const serverOutDir = options?.serverOutDir
    ? resolve(cwd, options.serverOutDir)
    : resolve(resolvedOutDir, 'server');
  await mkdir(serverOutDir, { recursive: true });

  const adapterOption: ServerAdapterOption = options?.adapter ?? 'node';
  const isCloudflare = adapterOption === 'cloudflare';
  const entryFile = join(serverOutDir, 'entry.mjs');
  await build({
    absWorkingDir: cwd,
    entryPoints: [intermediateEntry],
    outfile: entryFile,
    packages: 'external',
    format: 'esm',
    platform: isCloudflare ? 'neutral' : 'node',
    ...(isCloudflare ? { mainFields: ['module', 'main'] } : {}),
    bundle: true,
    treeShaking: true,
    jsx: 'automatic',
    ignoreAnnotations: true,
    plugins: [
      viteAliasPlugin(compilerOptions.aliases),
      sideEffectPlugin(compilerOptions),
      assetPlugin(undefined, true, compilerOptions),
      vmPlugin(),
    ],
  });

  const adapterOutput = resolveAdapterOutput(adapterOption, {
    outDir: resolvedOutDir,
    serverOutDir,
    base: options?.base,
    routes: ssrPageKeys,
    apiRoutes: apiRouteKeys,
  });

  let serverFile: string | undefined;
  if (adapterOutput) {
    serverFile = join(serverOutDir, adapterOutput.filename);
    await mkdir(dirname(serverFile), { recursive: true });
    await writeFile(serverFile, adapterOutput.content, 'utf-8');
  }

  const adapterName = adapterOutput?.name ?? 'none';

  const outDirPrefix = resolvedOutDir.endsWith(sep)
    ? resolvedOutDir
    : `${resolvedOutDir}${sep}`;
  if (
    (adapterName === 'cloudflare' ||
      adapterName === 'netlify' ||
      adapterName === 'vercel') &&
    (serverOutDir === resolvedOutDir || serverOutDir.startsWith(outDirPrefix))
  ) {
    console.warn(
      `[sendary] Server bundle output (${serverOutDir}) is inside the static publish directory (${resolvedOutDir}). ` +
        `Set \`serverOutDir: 'server'\` so server code is not uploaded as publicly accessible static files on ${adapterName}.`,
    );
  }

  if (adapterName === 'netlify') {
    const entryOpt = options?.netlify?.entry;
    const entryRelPath =
      entryOpt === true
        ? 'netlify/functions/ssr.mjs'
        : typeof entryOpt === 'string'
          ? entryOpt
          : null;

    if (entryRelPath && serverFile) {
      const targetEntry = resolve(cwd, entryRelPath);
      const importTarget = toImportPath(dirname(targetEntry), serverFile);
      const wrapperSource = `// Auto-generated by Sendary (adapter: 'netlify')
export { config, default } from ${JSON.stringify(importTarget)};
`;
      await mkdir(dirname(targetEntry), { recursive: true });
      await writeFile(targetEntry, wrapperSource, 'utf-8');
    }
  }

  let vercelRewrites: ReturnType<typeof createVercelRewrites> | undefined;
  if (adapterName === 'vercel') {
    const entryOpt = options?.vercel?.entry;
    const entryRelPath =
      entryOpt === true ? 'api/ssr.mjs' : typeof entryOpt === 'string' ? entryOpt : null;
    const destination = entryRelPath
      ? `/${entryRelPath
          .replace(/\\/g, '/')
          .replace(/^\/+/, '')
          .replace(/\.[^/.]+$/, '')}`
      : '/api/ssr';
    vercelRewrites = createVercelRewrites(ssrPageKeys, apiRouteKeys, destination);

    if (entryRelPath && serverFile) {
      const targetEntry = resolve(cwd, entryRelPath);
      const importTarget = toImportPath(dirname(targetEntry), serverFile);
      const wrapperSource = `// Auto-generated by Sendary (adapter: 'vercel')
import adapter from ${JSON.stringify(importTarget)};

export const GET = adapter.GET;
export const POST = adapter.POST;
export const PUT = adapter.PUT;
export const PATCH = adapter.PATCH;
export const DELETE = adapter.DELETE;
export const HEAD = adapter.HEAD;
export const OPTIONS = adapter.OPTIONS;
export const fetch = adapter.fetch;
export default adapter;
`;
      await mkdir(dirname(targetEntry), { recursive: true });
      await writeFile(targetEntry, wrapperSource, 'utf-8');
    }

    if (options?.vercel?.checkRewrites !== false) {
      const vercelJsonPath = join(cwd, 'vercel.json');
      if (existsSync(vercelJsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(vercelJsonPath, 'utf-8'));
          const missing = findMissingVercelRewrites(parsed, vercelRewrites);
          if (missing.length > 0) {
            console.warn(
              `[sendary] vercel.json is missing ${missing.length} SSR/API rewrite rule(s):\n` +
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
  }

  const manifestFile = join(serverOutDir, 'manifest.json');
  await writeFile(
    manifestFile,
    JSON.stringify(
      {
        entry: 'entry.mjs',
        adapter: adapterName,
        server: adapterOutput?.filename ?? null,
        base: options?.base ?? '/',
        routes: ssrPageKeys,
        apiRoutes: apiRouteKeys,
        ...(vercelRewrites ? { rewrites: vercelRewrites } : {}),
      },
      null,
      2,
    ),
    'utf-8',
  );

  const summaryParts: string[] = [];
  if (ssrPageKeys.length > 0) {
    summaryParts.push(
      `${ssrPageKeys.length} SSR route${ssrPageKeys.length === 1 ? '' : 's'}`,
    );
  }
  if (apiRouteKeys.length > 0) {
    summaryParts.push(
      `${apiRouteKeys.length} API route${apiRouteKeys.length === 1 ? '' : 's'}`,
    );
  }

  spinner.stop(
    `Server bundle generated (${summaryParts.join(', ')}). (${((performance.now() - startTime) / 1000).toFixed(2)}s)`,
  );

  return {
    outDir: serverOutDir,
    entryFile,
    serverFile,
    adapter: adapterName,
    manifestFile,
    routes: ssrPageKeys,
    apiRoutes: apiRouteKeys,
  };
}
