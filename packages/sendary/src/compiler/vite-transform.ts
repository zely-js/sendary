import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Plugin as EsbuildPlugin } from 'esbuild';
import oxc from 'oxc-parser';
import type { Alias, AliasOptions } from 'vite';
import { normalizePath } from '~/utils/path';

import {
  PAGE_DYNAMIC_EXPORT,
  PAGE_RENDER_MODE_EXPORT,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from './constants';

const SERVER_ONLY_EXPORTS = new Set([
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
  PAGE_SERVER_SIDE_DATA_FUNCTION,
  PAGE_DYNAMIC_EXPORT,
  PAGE_RENDER_MODE_EXPORT,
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

function collectUsedIdentifiers(node: any, used: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectUsedIdentifiers(item, used);
    }
    return;
  }

  if (node.type === 'ImportDeclaration') return;

  if (
    (node.type === 'Identifier' || node.type === 'JSXIdentifier') &&
    typeof node.name === 'string'
  ) {
    used.add(node.name);
  }

  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end') continue;
    const val = node[key];
    if (val && typeof val === 'object') {
      collectUsedIdentifiers(val, used);
    }
  }
}

/**
 * Strips server-only exports (`getStaticProps`, `getStaticParams`,
 * `getServerSideProps`, `dynamic`) and any imports they exclusively used
 * from a page module using `oxc-parser` AST spans so Vite can transform and
 * bundle page modules without leaking server-only code to the browser.
 */
export async function stripServerExports(
  code: string,
  filename: string = 'page.tsx',
): Promise<{ code: string; stripped: boolean }> {
  const lang = filename.endsWith('.jsx')
    ? 'jsx'
    : filename.endsWith('.js')
      ? 'js'
      : filename.endsWith('.ts')
        ? 'ts'
        : 'tsx';

  const parsed = await oxc.parseAsync(filename, code, {
    lang,
    sourceType: 'module',
  });

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  const body = (parsed.program as any)?.body ?? [];

  for (const node of body) {
    if (node.type !== 'ExportNamedDeclaration') continue;

    const decl = node.declaration;
    if (decl?.type === 'FunctionDeclaration' && decl.id?.name) {
      if (SERVER_ONLY_EXPORTS.has(decl.id.name)) {
        replacements.push({ start: node.start, end: node.end, text: '' });
      }
    } else if (decl?.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
      const remaining: any[] = [];
      let hasServerOnly = false;
      for (const declarator of decl.declarations) {
        const name = declarator?.id?.name;
        if (typeof name === 'string' && SERVER_ONLY_EXPORTS.has(name)) {
          hasServerOnly = true;
        } else {
          remaining.push(declarator);
        }
      }
      if (hasServerOnly) {
        if (remaining.length === 0) {
          replacements.push({ start: node.start, end: node.end, text: '' });
        } else {
          const kind = decl.kind || 'const';
          const declText = remaining.map((d) => code.slice(d.start, d.end)).join(', ');
          replacements.push({
            start: node.start,
            end: node.end,
            text: `export ${kind} ${declText};`,
          });
        }
      }
    } else if (!decl && Array.isArray(node.specifiers) && node.specifiers.length > 0) {
      const allServerOnly = node.specifiers.every((spec: any) =>
        SERVER_ONLY_EXPORTS.has(spec.exported?.name),
      );
      if (allServerOnly) {
        replacements.push({ start: node.start, end: node.end, text: '' });
      }
    }
  }

  if (replacements.length === 0) {
    return { code, stripped: false };
  }

  // Apply replacements from end to start to preserve byte offsets
  replacements.sort((a, b) => b.start - a.start);
  let output = code;
  for (const range of replacements) {
    output = output.slice(0, range.start) + range.text + output.slice(range.end);
  }

  // Prune import declarations whose specifiers were only used by stripped server code
  const reparsed = await oxc.parseAsync(filename, output, {
    lang,
    sourceType: 'module',
  });
  const usedIds = new Set<string>();
  const reparsedBody = (reparsed.program as any)?.body ?? [];
  for (const node of reparsedBody) {
    collectUsedIdentifiers(node, usedIds);
  }

  const unusedImports: Array<{ start: number; end: number }> = [];
  for (const node of reparsedBody) {
    if (node.type !== 'ImportDeclaration') continue;
    const specifiers = node.specifiers;
    if (!Array.isArray(specifiers) || specifiers.length === 0) continue;
    const anyUsed = specifiers.some(
      (spec: any) => spec?.local?.name && usedIds.has(spec.local.name),
    );
    if (!anyUsed) {
      unusedImports.push({ start: node.start, end: node.end });
    }
  }

  if (unusedImports.length > 0) {
    unusedImports.sort((a, b) => b.start - a.start);
    for (const range of unusedImports) {
      output = output.slice(0, range.start) + output.slice(range.end);
    }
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
