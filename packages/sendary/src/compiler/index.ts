import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { build } from 'esbuild';

import { CompileOptions } from '~/config/types';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_RENDER_MODE_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from './constants';
import { analyzePageExports, generateOriginalServerFile } from './utils';
import { assetPlugin, sideEffectPlugin, vmPlugin } from './plugin';
import { stripServerExportsPlugin, viteAliasPlugin } from './vite-transform';
import { changeExtension, normalizePath } from '~/utils/path';

export type RenderMode = 'ssg' | 'ssr' | 'spa';

export type CompiledPage = {
  client: string;
  server: string;
  renderMode?: RenderMode;
  dependencies?: string[];
};

export type CompiledApiRoute = {
  server: string;
  dependencies?: string[];
};

type PreparedPage = {
  filename: string;
  clientEntry: string;
  serverEntry: string;
  outfiles: CompiledPage;
};

export type CompileTarget = 'all' | 'client' | 'server';

function resolveOwnerPagesDir(
  filename: string,
  pagesDirOption: string | string[] | undefined,
  cwd: string,
): string {
  const dirs = !pagesDirOption
    ? [join(cwd, 'pages')]
    : (Array.isArray(pagesDirOption) ? pagesDirOption : [pagesDirOption]).map((dir) =>
        isAbsolute(dir) ? dir : join(cwd, dir),
      );
  const normalizedFile = normalizePath(resolve(cwd, filename));
  for (let i = dirs.length - 1; i >= 0; i -= 1) {
    const candidate = normalizePath(dirs[i]);
    if (
      normalizedFile.startsWith(candidate.endsWith('/') ? candidate : `${candidate}/`)
    ) {
      return dirs[i];
    }
  }
  return dirs[0] ?? join(cwd, 'pages');
}

async function preparePage(
  filename: string,
  options: CompileOptions,
): Promise<PreparedPage> {
  const cwd = process.cwd();
  const source = await readFile(filename, 'utf-8');
  const { exports, renderMode: declaredRenderMode } = await analyzePageExports(
    source,
    filename,
  );

  const basePagesDir = resolveOwnerPagesDir(filename, options.pagesDir, cwd);

  const hasStaticProps = exports.includes(PAGE_STATIC_DATA_FUNCTION);
  const hasStaticParams = exports.includes(PAGE_STATIC_PARAMS_FUNCTION);
  const hasServerSideProps = exports.includes(PAGE_SERVER_SIDE_DATA_FUNCTION);
  const hasDynamic = exports.includes(PAGE_DYNAMIC_EXPORT);
  const hasRenderMode = exports.includes(PAGE_RENDER_MODE_EXPORT);

  if (
    declaredRenderMode === 'spa' &&
    (hasServerSideProps || hasStaticProps || hasStaticParams || hasDynamic)
  ) {
    throw new Error(
      `[sendary/compiler] Page "${filename}" with ${PAGE_RENDER_MODE_EXPORT} = 'spa' cannot export ${PAGE_STATIC_DATA_FUNCTION}, ${PAGE_STATIC_PARAMS_FUNCTION}, ${PAGE_SERVER_SIDE_DATA_FUNCTION}, or ${PAGE_DYNAMIC_EXPORT}.`,
    );
  }

  if (hasServerSideProps && (hasStaticProps || hasStaticParams)) {
    throw new Error(
      `[sendary/compiler] Page "${filename}" cannot export both ${PAGE_SERVER_SIDE_DATA_FUNCTION} and ${PAGE_STATIC_DATA_FUNCTION}/${PAGE_STATIC_PARAMS_FUNCTION}.`,
    );
  }

  const renderMode: RenderMode =
    declaredRenderMode === 'spa'
      ? 'spa'
      : hasServerSideProps || hasDynamic || declaredRenderMode === 'ssr'
        ? 'ssr'
        : 'ssg';

  const outdirectory = options.outdir ?? join(cwd, '.sendary');

  const intermediateFiles = await generateOriginalServerFile(
    filename,
    {
      data: hasStaticProps,
      params: hasStaticParams,
      default: exports.includes('__default'),
      serverSideProps: hasServerSideProps,
      dynamic: hasDynamic,
      renderMode: hasRenderMode,
    },
    cwd,
    basePagesDir,
    outdirectory,
  );

  const relativeFilename = relative(basePagesDir, filename);

  return {
    filename,
    clientEntry: intermediateFiles.outClientFile,
    serverEntry: intermediateFiles.outServerFile,
    outfiles: {
      client: join(outdirectory, 'client', changeExtension(relativeFilename, '.js')),
      server: join(outdirectory, 'server', changeExtension(relativeFilename, '.mjs')),
      renderMode,
    },
  };
}

/**
 * Compiles a batch of pages into browser and server modules.
 * https://sendary.vercel.app/docs/static-props
 */
export async function compilePageBatch(
  filenames: string[],
  options: CompileOptions = {},
  ignoreAssets: boolean = false,
  target: CompileTarget = 'all',
): Promise<Record<string, CompiledPage>> {
  const pages = await Promise.all(
    filenames.map((filename) => preparePage(filename, options)),
  );
  const outdirectory = options.outdir ?? join(process.cwd(), '.sendary');

  if (pages.length === 0) return {};

  const cwd = process.cwd();

  const results = await Promise.all([
    target !== 'server'
      ? build({
          absWorkingDir: cwd,
          entryPoints: Object.fromEntries(
            pages.map((page) => [
              relative(outdirectory, changeExtension(page.outfiles.client, '')).replace(
                /\\/g,
                '/',
              ),
              page.clientEntry,
            ]),
          ),
          outdir: outdirectory,
          packages: 'external',
          external: options.external,
          sourcemap: options.sourcemap === false ? false : 'inline',
          format: 'esm',
          platform: 'browser',
          treeShaking: true,
          bundle: true,
          jsx: 'automatic',
          ignoreAnnotations: true,
          metafile: true,
          plugins: [
            viteAliasPlugin(options.aliases),
            stripServerExportsPlugin(pages.map((page) => page.filename)),
            sideEffectPlugin(options),
            assetPlugin(undefined, ignoreAssets, options),
            ...(options.esbuildPlugins ?? []),
          ],
        })
      : null,
    target !== 'client'
      ? build({
          absWorkingDir: cwd,
          entryPoints: Object.fromEntries(
            pages.map((page) => [
              relative(outdirectory, changeExtension(page.outfiles.server, '')).replace(
                /\\/g,
                '/',
              ),
              page.serverEntry,
            ]),
          ),
          outdir: outdirectory,
          outExtension: { '.js': '.mjs' },
          packages: 'external',
          external: options.external,
          format: 'esm',
          platform: 'node',
          treeShaking: true,
          bundle: true,
          jsx: 'automatic',
          ignoreAnnotations: true,
          metafile: true,
          plugins: [
            viteAliasPlugin(options.aliases),
            sideEffectPlugin(options),
            assetPlugin(undefined, true, options),
            vmPlugin(),
            ...(options.esbuildPlugins ?? []),
          ],
        })
      : null,
  ]);

  const clientResult = results[0];
  const serverResult = results[1];

  const clientOutputs = clientResult?.metafile?.outputs ?? {};
  const serverOutputs = serverResult?.metafile?.outputs ?? {};

  const clientOutputMap = new Map<string, (typeof clientOutputs)[string]>();
  for (const [outKey, outMeta] of Object.entries(clientOutputs)) {
    clientOutputMap.set(normalizePath(resolve(cwd, outKey)), outMeta);
  }

  const serverOutputMap = new Map<string, (typeof serverOutputs)[string]>();
  for (const [outKey, outMeta] of Object.entries(serverOutputs)) {
    serverOutputMap.set(normalizePath(resolve(cwd, outKey)), outMeta);
  }

  for (const page of pages) {
    const dependencies = new Set<string>();

    const clientMeta = clientOutputMap.get(normalizePath(page.outfiles.client));
    if (clientMeta) {
      for (const inKey of Object.keys(clientMeta.inputs)) {
        const resolved = resolve(cwd, inKey);
        if (!resolved.includes('.sendary')) {
          dependencies.add(resolved);
        }
      }
    }

    const serverMeta = serverOutputMap.get(normalizePath(page.outfiles.server));
    if (serverMeta) {
      for (const inKey of Object.keys(serverMeta.inputs)) {
        const resolved = resolve(cwd, inKey);
        if (!resolved.includes('.sendary')) {
          dependencies.add(resolved);
        }
      }
    }

    dependencies.add(resolve(page.filename));
    page.outfiles.dependencies = Array.from(dependencies);
  }

  return Object.fromEntries(pages.map((page) => [page.filename, page.outfiles]));
}

export async function compilePage(
  filename: string,
  options: CompileOptions = {},
  ignoreAssets: boolean,
) {
  const pages = await compilePageBatch([filename], options, ignoreAssets);
  return { outfiles: pages[filename] };
}

/**
 * Compiles a batch of API route files (`pages/api/**`) into Node ESM modules.
 */
export async function compileApiRouteBatch(
  filenames: string[],
  options: CompileOptions = {},
): Promise<Record<string, CompiledApiRoute>> {
  if (filenames.length === 0) return {};

  const cwd = process.cwd();
  const outdirectory = options.outdir ?? join(cwd, '.sendary');

  const entries = filenames.map((filename) => {
    const basePagesDir = resolveOwnerPagesDir(filename, options.pagesDir, cwd);
    const relativeFilename = relative(basePagesDir, filename);
    const serverOutfile = join(
      outdirectory,
      'server',
      changeExtension(relativeFilename, '.mjs'),
    );
    return { filename, serverOutfile };
  });

  const result = await build({
    absWorkingDir: cwd,
    entryPoints: Object.fromEntries(
      entries.map((entry) => [
        relative(outdirectory, changeExtension(entry.serverOutfile, '')).replace(
          /\\/g,
          '/',
        ),
        entry.filename,
      ]),
    ),
    outdir: outdirectory,
    outExtension: { '.js': '.mjs' },
    packages: 'external',
    external: options.external,
    sourcemap: options.sourcemap === false ? false : 'inline',
    format: 'esm',
    platform: 'node',
    treeShaking: true,
    bundle: true,
    jsx: 'automatic',
    ignoreAnnotations: true,
    metafile: true,
    plugins: [
      viteAliasPlugin(options.aliases),
      sideEffectPlugin(options),
      assetPlugin(undefined, true, options),
      vmPlugin(),
      ...(options.esbuildPlugins ?? []),
    ],
  });

  const outputs = result.metafile?.outputs ?? {};
  const outputMap = new Map<string, (typeof outputs)[string]>();
  for (const [outKey, outMeta] of Object.entries(outputs)) {
    outputMap.set(normalizePath(resolve(cwd, outKey)), outMeta);
  }

  const compiled: Record<string, CompiledApiRoute> = {};
  for (const entry of entries) {
    const dependencies = new Set<string>();
    const meta = outputMap.get(normalizePath(entry.serverOutfile));
    if (meta) {
      for (const inKey of Object.keys(meta.inputs)) {
        const resolved = resolve(cwd, inKey);
        if (!resolved.includes('.sendary')) {
          dependencies.add(resolved);
        }
      }
    }
    dependencies.add(resolve(entry.filename));
    compiled[entry.filename] = {
      server: entry.serverOutfile,
      dependencies: Array.from(dependencies),
    };
  }

  return compiled;
}
