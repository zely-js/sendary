import { dirname, isAbsolute, join, parse, relative } from 'node:path';
import {
  CompileTarget,
  RenderMode,
  compileApiRouteBatch,
  compilePageBatch,
} from '~/compiler';
import { CompileOptions } from '~/config/types';
import { scanApiFiles, scanPageFiles } from '~/utils/fs';
import { prettyURL } from '~/utils/url';

export type CompiledRouteEntry = {
  server: string;
  client: string;
  renderMode?: RenderMode;
  source?: string;
  dependencies?: string[];
};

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

  return output;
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
