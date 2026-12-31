import { build, BuildOptions } from 'esbuild';
import { nodeExternalsPlugin } from 'esbuild-node-externals';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import * as glob from 'glob';
import { dirname, join } from 'node:path';

import { esmSplitCodeToCjs } from './splitting';

const buildPkgs = glob.globSync(['packages/**/*/build.json']);
const isProd = !process.argv.includes('--dev');

const run = async () => {
  const tasks: Promise<unknown>[] = [];

  for (const pkg of buildPkgs) {
    console.log(`> ${join(process.cwd(), pkg)}`);

    const config: string[] = JSON.parse(readFileSync(join(process.cwd(), pkg), 'utf-8'));
    const buildBase = dirname(pkg);

    const outdir = join(buildBase, 'dist');
    const outdirTypes = join(buildBase, 'types');

    if (existsSync(outdir)) {
      rmSync(outdir, { recursive: true, force: true });
    }

    if (existsSync(outdirTypes)) {
      rmSync(outdirTypes, { recursive: true, force: true });
    }

    const baseConfig: BuildOptions = {
      entryPoints: config.map((entry) => join(buildBase, entry)),
      logLevel: 'info',
      platform: 'node',

      outbase: join(buildBase, './src'),
      outdir: join(buildBase, './dist'),
      metafile: true,

      external: [
        '$sendary-manifest',
        '$sendary-client',
        '$sendary-router',
        '$sendary-pages',
        '$sendary-docs-config',
        '$sendary-docs-theme',
        '$sendary-i18n-config',
      ],

      jsx: 'automatic',

      plugins: [
        nodeExternalsPlugin({
          packagePath: join(buildBase, 'package.json'),
        }),
        esmSplitCodeToCjs,
      ],
    };
    console.log(outdir);

    const esmBuild = () =>
      build({
        ...baseConfig,
        format: 'esm',
        bundle: true,
        chunkNames: 'chunks/[hash]',
        minifySyntax: true,
        outExtension: { '.js': '.mjs' },

        define: {
          __DEV__: (!isProd).toString(),
        },
      });

    tasks.push(esmBuild());
  }

  await Promise.all(tasks);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
