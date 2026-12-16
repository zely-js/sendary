import { dirname, isAbsolute, join, parse, relative } from 'node:path';
import { CompileTarget, compilePageBatch } from '~/compiler';
import { CompileOptions } from '~/config/types';
import { scanPageFiles } from '~/utils/fs';
import { prettyURL } from '~/utils/url';

/**
 * Compiles every page under `<cwd>/pages` and maps each route to its client and server modules.
 * https://sendary.vercel.app/docs/routing
 */
export async function compilePages(
  compileOptions?: CompileOptions,
  ignoreAssets: boolean = false,
  target: CompileTarget = 'all',
): Promise<
  Record<
    string,
    { server: string; client: string; source?: string; dependencies?: string[] }
  >
> {
  const pagesDirOption = compileOptions?.pagesDir ?? 'pages';
  const baseDir = isAbsolute(pagesDirOption)
    ? pagesDirOption
    : join(process.cwd(), pagesDirOption);
  const pages = scanPageFiles(baseDir, {
    extensions: compileOptions?.extensions,
    ignore: compileOptions?.ignore,
  });
  const output: Record<
    string,
    { server: string; client: string; source?: string; dependencies?: string[] }
  > = {};

  const compiledPages = await compilePageBatch(
    pages,
    compileOptions,
    ignoreAssets,
    target,
  );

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

    output[name] = { ...compiledPages[page], source: page };
  }

  return output;
}
