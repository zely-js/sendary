import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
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
import { CompileOptions, ServerAdapterOption } from '~/config/types';
import { CompiledRouteEntry } from '~/core/routing';
import { getUniqueArray } from '~/utils/array';
import { Spinner } from '~/utils/spinner';
import { convertToRegex, isSpecialRouteKey, resolveLayoutChain } from '~/utils/urlPath';

import { collectCssFiles, collectJavaScriptFiles } from './ssr';

export interface ServerBuildResult {
  outDir: string;
  entryFile: string;
  serverFile?: string;
  adapter: string;
  manifestFile: string;
  routes: string[];
}

function resolveAdapterOutput(
  adapter: ServerAdapterOption,
  ctx: { outDir: string; serverOutDir: string; base?: string; routes: string[] },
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
export const HEAD = adapter.HEAD;
export const fetch = adapter.fetch;
export default adapter;
`,
      };
    case 'netlify':
      return {
        name: 'netlify',
        filename: 'netlify.mjs',
        content: `import { createNetlifyAdapter } from 'sendary/server';
import { handler } from './entry.mjs';

export default createNetlifyAdapter(handler);
`,
      };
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
 * Emits a production SSR server bundle (`<outDir>/server/entry.mjs`) whenever the app
 * contains one or more SSR routes (`getServerSideProps` or `dynamic = true`).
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
  },
): Promise<ServerBuildResult | null> {
  const cwd = process.cwd();
  const compileOutDir = options?.compileOutDir ?? join(cwd, '.sendary');
  const allPageKeys = Object.keys(pages);
  const ssrPageKeys: string[] = [];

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

  if (ssrPageKeys.length === 0) {
    return null;
  }

  const startTime = performance.now();
  const spinner = new Spinner();
  spinner.message = 'Generating SSR server bundle...';
  spinner.start();

  const intermediateEntry = join(compileOutDir, 'intermediate', 'ssr-entry.ts');
  const intermediateDir = dirname(intermediateEntry);
  await mkdir(intermediateDir, { recursive: true });

  const layoutKeysSet = new Set<string>();
  if (pages['[layout]']?.source) {
    layoutKeysSet.add('[layout]');
  }
  for (const pageName of ssrPageKeys) {
    for (const layoutKey of resolveLayoutChain(pageName, allPageKeys)) {
      if (pages[layoutKey]?.source) {
        layoutKeysSet.add(layoutKey);
      }
    }
  }

  const imports: string[] = [`import { createRequestHandler } from 'sendary/server';`];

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
    const layoutChainKeys = resolveLayoutChain(pageName, allPageKeys);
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

  const rootLayoutExpr = layoutVarMap.has('[layout]')
    ? `${layoutVarMap.get('[layout]')}.default`
    : 'undefined';
  const errorExpr = errorVarName ? `${errorVarName}.default` : 'undefined';

  const entrySource = `${imports.join('\n')}

export const template = ${JSON.stringify(template)};
export const base = ${JSON.stringify(options?.base)};
export const DefaultLayoutComponent = ${rootLayoutExpr};
export const ErrorComponent = ${errorExpr};

export const routes = [
${routeEntriesCode.join(',\n')}
];

export function createHandler(overrides = {}) {
  return createRequestHandler({
    routes,
    template,
    base,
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

  const entryFile = join(serverOutDir, 'entry.mjs');
  await build({
    absWorkingDir: cwd,
    entryPoints: [intermediateEntry],
    outfile: entryFile,
    packages: 'external',
    format: 'esm',
    platform: 'node',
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

  const adapterOption: ServerAdapterOption = options?.adapter ?? 'node';
  const adapterOutput = resolveAdapterOutput(adapterOption, {
    outDir: resolvedOutDir,
    serverOutDir,
    base: options?.base,
    routes: ssrPageKeys,
  });

  let serverFile: string | undefined;
  if (adapterOutput) {
    serverFile = join(serverOutDir, adapterOutput.filename);
    await mkdir(dirname(serverFile), { recursive: true });
    await writeFile(serverFile, adapterOutput.content, 'utf-8');
  }

  const adapterName = adapterOutput?.name ?? 'none';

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
      },
      null,
      2,
    ),
    'utf-8',
  );

  spinner.stop(
    `SSR server bundle generated (${ssrPageKeys.length} route${ssrPageKeys.length === 1 ? '' : 's'}). (${((performance.now() - startTime) / 1000).toFixed(2)}s)`,
  );

  return {
    outDir: serverOutDir,
    entryFile,
    serverFile,
    adapter: adapterName,
    manifestFile,
    routes: ssrPageKeys,
  };
}
