import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Plugin as EsbuildPlugin } from 'esbuild';
import oxc from 'oxc-parser';
import type { Alias, AliasOptions } from 'vite';
import { normalizePath } from '~/utils/path';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from './constants';

const SERVER_ONLY_EXPORTS = new Set([
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_DYNAMIC_EXPORT,
]);

export interface NormalizedAlias {
  find: string | RegExp;
  replacement: string;
}

export function normalizeViteAliases(aliases?: AliasOptions): NormalizedAlias[] {
  if (!aliases) return [];
  if (Array.isArray(aliases)) {
    return (aliases as Alias[])
      .filter((a) => a && typeof a.replacement === 'string')
      .map((a) => ({ find: a.find, replacement: a.replacement }));
  }

  return Object.entries(aliases).map(([find, replacement]) => ({
    find,
    replacement: String(replacement),
  }));
}

/**
 * Strips server-only exports (`getStaticProps`, `getStaticParams`) from a page
 * module using `oxc-parser` AST spans so Vite can transform and bundle page
 * modules natively without leaking server-only code to the browser.
 */
export async function stripServerExports(
  code: string,
  filename: string = 'page.tsx',
): Promise<{ code: string; stripped: boolean }> {
  const parsed = await oxc.parseAsync(filename, code, {
    lang: filename.endsWith('.jsx')
      ? 'jsx'
      : filename.endsWith('.js')
        ? 'js'
        : filename.endsWith('.ts')
          ? 'ts'
          : 'tsx',
    sourceType: 'module',
  });

  const removals: Array<{ start: number; end: number }> = [];
  const body = (parsed.program as any)?.body ?? [];

  for (const node of body) {
    if (node.type !== 'ExportNamedDeclaration') continue;

    const decl = node.declaration;
    if (decl?.type === 'FunctionDeclaration' && decl.id?.name) {
      if (SERVER_ONLY_EXPORTS.has(decl.id.name)) {
        removals.push({ start: node.start, end: node.end });
      }
    } else if (decl?.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
      const names = decl.declarations
        .map((d: any) => d?.id?.name)
        .filter((n: any): n is string => typeof n === 'string');
      if (names.length > 0 && names.every((n: string) => SERVER_ONLY_EXPORTS.has(n))) {
        removals.push({ start: node.start, end: node.end });
      }
    } else if (!decl && Array.isArray(node.specifiers) && node.specifiers.length > 0) {
      const allServerOnly = node.specifiers.every((spec: any) =>
        SERVER_ONLY_EXPORTS.has(spec.exported?.name),
      );
      if (allServerOnly) {
        removals.push({ start: node.start, end: node.end });
      }
    }
  }

  if (removals.length === 0) {
    return { code, stripped: false };
  }

  // Apply removals from end to start to preserve byte offsets
  removals.sort((a, b) => b.start - a.start);
  let output = code;
  for (const range of removals) {
    output = output.slice(0, range.start) + output.slice(range.end);
  }

  return { code: output, stripped: true };
}

/**
 * Esbuild plugin that strips server-only exports (`getStaticProps`,
 * `getStaticParams`, `getServerSideProps`, `dynamic`) from page modules during
 * the browser build so helpers like `defineStaticProps` / `defineServerSideProps`
 * never leak Node-only imports into client bundles.
 */
export function stripServerExportsPlugin(pageFilenames: string[]): EsbuildPlugin {
  const targetFiles = new Set(pageFilenames.map((file) => normalizePath(file)));

  return {
    name: 'sendary/strip-server-exports',
    setup(build) {
      build.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async (args) => {
        if (!targetFiles.has(normalizePath(args.path))) {
          return null;
        }

        const source = await readFile(args.path, 'utf-8');
        const { code, stripped } = await stripServerExports(source, args.path);
        if (!stripped) {
          return null;
        }

        const ext = extname(args.path).toLowerCase();
        const loader =
          ext === '.tsx'
            ? 'tsx'
            : ext === '.ts' || ext === '.mts' || ext === '.cts'
              ? 'ts'
              : ext === '.jsx'
                ? 'jsx'
                : 'js';

        return { contents: code, loader };
      });
    },
  };
}

/**
 * Esbuild plugin that forwards Vite `resolve.alias` entries so imports inside
 * `pages/` resolve user aliases consistently with Vite.
 */
export function viteAliasPlugin(aliases: NormalizedAlias[] = []): EsbuildPlugin {
  return {
    name: 'sendary/vite-alias-plugin',
    setup(build) {
      if (!aliases.length) return;

      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.path.startsWith('$sendary-')) return;

        for (const alias of aliases) {
          if (typeof alias.find === 'string') {
            if (args.path === alias.find) {
              return { path: alias.replacement };
            }
            const prefix = alias.find.endsWith('/') ? alias.find : `${alias.find}/`;
            if (args.path.startsWith(prefix)) {
              const rest = args.path.slice(prefix.length);
              const base = alias.replacement.replace(/\/+$/, '');
              return { path: `${base}/${rest}` };
            }
          } else if (alias.find instanceof RegExp && alias.find.test(args.path)) {
            return { path: args.path.replace(alias.find, alias.replacement) };
          }
        }
      });
    },
  };
}
