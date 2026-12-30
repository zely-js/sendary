import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative } from 'node:path';
import oxc from 'oxc-parser';

import { error, warn } from '~/logger';
import { ansi } from '~/utils/ansi';
import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_RENDER_MODE_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from './constants';
import { changeExtension } from '~/utils/path';

function unwrapStaticStringLiteral(node: any): string | null {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'ParenthesizedExpression'
  ) {
    return unwrapStaticStringLiteral(node.expression);
  }
  return null;
}

export interface PageExportAnalysis {
  exports: string[];
  renderMode?: 'ssg' | 'ssr' | 'spa';
}

export async function analyzePageExports(
  code: string,
  filename: string = '@virtual.ts',
): Promise<PageExportAnalysis> {
  const result = await oxc.parseAsync(filename, code, {
    lang: 'tsx',
    sourceType: 'module',
  });

  if (result.errors && result.errors.length > 0) {
    const first = result.errors[0];
    const details = result.errors.map((err) => `  - ${err.message}`).join('\n');
    const message = `[sendary/compiler] Syntax error in ${filename}:\n${details}`;
    error(ansi.red(message));
    const syntaxError = new SyntaxError(`${first.message} (${filename})`);
    throw syntaxError;
  }

  const exports: string[] = [];

  for (const exportEntry of result.module.staticExports) {
    for (const entry of Object.values(exportEntry.entries)) {
      const exportName = entry.exportName;

      if (exportName?.name === 'default') {
        exports.push('__default');
      } else if (exportName?.name) {
        exports.push(exportName.name);
      } else if (exportName) {
        exports.push('__default');
      } else {
        warn(`Cannot resolve export name - ${code.slice(entry.start, entry.end)}`);
      }
    }
  }

  let renderMode: 'ssg' | 'ssr' | 'spa' | undefined;
  const body = (result.program as any)?.body ?? [];
  for (const node of body) {
    if (node.type !== 'ExportNamedDeclaration') continue;
    const decl = node.declaration;
    if (decl?.type !== 'VariableDeclaration' || !Array.isArray(decl.declarations)) {
      continue;
    }
    for (const declarator of decl.declarations) {
      if (declarator?.id?.name !== PAGE_RENDER_MODE_EXPORT) continue;
      const val = unwrapStaticStringLiteral(declarator.init);
      if (val === 'ssg' || val === 'ssr' || val === 'spa') {
        renderMode = val;
      }
    }
  }

  return { exports, renderMode };
}

export async function getExports(code: string, filename: string = '@virtual.ts') {
  const { exports } = await analyzePageExports(code, filename);
  return exports;
}

export async function generateOriginalServerFile(
  filename: string,
  hasFunction: {
    data: boolean;
    params: boolean;
    default: boolean;
    serverSideProps?: boolean;
    dynamic?: boolean;
    renderMode?: boolean;
  },
  cwd: string = process.cwd(),
  pagesDir: string = 'pages',
  outdir?: string,
) {
  if (!isAbsolute(filename)) filename = join(cwd, filename);

  const basePageDirectory = isAbsolute(pagesDir) ? pagesDir : join(cwd, pagesDir);
  const relativeFilename = relative(basePageDirectory, filename);
  const outdirectory = outdir ?? join(cwd, '.sendary');

  const funcList: string[] = [];

  if (hasFunction.params) funcList.push(PAGE_STATIC_PARAMS_FUNCTION);
  if (hasFunction.data) funcList.push(PAGE_STATIC_DATA_FUNCTION);
  if (hasFunction.serverSideProps) funcList.push(PAGE_SERVER_SIDE_DATA_FUNCTION);
  if (hasFunction.dynamic) funcList.push(PAGE_DYNAMIC_EXPORT);
  if (hasFunction.renderMode) funcList.push(PAGE_RENDER_MODE_EXPORT);

  const outServerFile = join(
    outdirectory,
    'intermediate',
    'server',
    changeExtension(relativeFilename, '.ts'),
  );
  const outClientFile = join(
    outdirectory,
    'intermediate',
    'client',
    changeExtension(relativeFilename, '.tsx'),
  );

  await mkdir(dirname(outServerFile), { recursive: true });
  await mkdir(dirname(outClientFile), { recursive: true });

  const serverImport = relative(dirname(outServerFile), filename).replace(/\\/g, '/');
  const clientImport = relative(dirname(outClientFile), filename).replace(/\\/g, '/');

  await writeFile(
    outServerFile,
    `export { ${funcList.join(', ')} } from "${serverImport}";`,
  );

  await writeFile(
    outClientFile,
    hasFunction.default
      ? `export { default as _page } from "${clientImport}";export const __sendary_page=true;`
      : 'export const _page = () => null;export const __sendary_page=true;',
  );

  return {
    outServerFile,
    outClientFile,
  };
}
