import { Plugin } from 'esbuild';
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { CompileOptions } from '~/config/types';
import { SERVER_ROUTER_MODULE } from './server-router';

const BUILTIN_MODULES = builtinModules.concat(builtinModules.map((m) => `node:${m}`));
const DEFAULT_ASSET_EXTENSIONS = [
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.styl',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.mp4',
  '.webm',
  '.ogg',
  '.mp3',
  '.wav',
  '.wasm',
];

export function sideEffectPlugin(options?: CompileOptions): Plugin {
  return {
    name: 'sendary/esbuild-sideeffect-plugin',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const preserved = options?.preserveSideEffects ?? [];
        const isRelativeOrAbsolute =
          args.path.startsWith('.') || args.path.startsWith('/');
        if (
          BUILTIN_MODULES.includes(args.path) ||
          args.path === 'sendary' ||
          args.path.startsWith('sendary/') ||
          args.path === '@sendary/i18n' ||
          args.path.startsWith('@sendary/i18n/') ||
          args.path === '$sendary-i18n-config' ||
          (options?.ignoreSideEffects &&
            !isRelativeOrAbsolute &&
            !preserved.includes(args.path))
        ) {
          return {
            sideEffects: false,
            path: args.path,
            external: true,
          };
        }
      });
    },
  };
}

/**
 * Replaces `$sendary-router` with a server-safe implementation while pages are
 * evaluated by Node during static generation.
 */
export function vmPlugin(): Plugin {
  return {
    name: 'sendary/esbuild-router-plugin',
    setup(build) {
      build.onResolve({ filter: /^(\$sendary-router|sendary\/router)$/ }, (args) => {
        return { path: args.path, namespace: 'virtual' };
      });

      build.onLoad(
        { filter: /^(\$sendary-router|sendary\/router)$/, namespace: 'virtual' },
        () => {
          return {
            contents: SERVER_ROUTER_MODULE,
            loader: 'js',
            resolveDir: process.cwd(),
          };
        },
      );
    },
  };
}

/**
 * Keeps asset imports out of server bundles and marks them external in client bundles.
 */
export function assetPlugin(
  extensions: string[] = DEFAULT_ASSET_EXTENSIONS,
  ignoreAssets = false,
  options?: CompileOptions,
): Plugin {
  const allExtensions = options?.assetsExtensions
    ? [...extensions, ...options.assetsExtensions]
    : extensions;

  const extPattern = allExtensions
    .map((ext) => ext.replace(/^\./, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const assetFilter = new RegExp(
    `(\\.(${extPattern})(\\?.*)?$|\\?(raw|url|inline|worker|sharedworker|react|sendary-img)$)`,
    'i',
  );

  return {
    name: 'sendary/esbuild-asset-plugin',
    setup(build) {
      build.onResolve({ filter: assetFilter }, (args) => {
        if (ignoreAssets) {
          return {
            path: args.path,
            namespace: 'sendary:ignore',
          };
        }
        if (args.path.startsWith('.')) {
          const [cleanPath, query] = args.path.split('?');
          const resolvedPath = join(args.resolveDir, cleanPath).replace(/\\/g, '/');
          return {
            path: query ? `${resolvedPath}?${query}` : resolvedPath,
            external: true,
          };
        }

        return {
          path: args.path,
          external: true,
        };
      });
      build.onLoad({ filter: /.*/, namespace: 'sendary:ignore' }, () => {
        return {
          contents: '',
          loader: 'js',
        };
      });
    },
  };
}
