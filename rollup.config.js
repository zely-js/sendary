const { dts } = require('rollup-plugin-dts');

const glob = require('glob');
const { dirname, join, parse } = require('node:path');
const { readFileSync } = require('node:fs');

const buildPkgs = glob.globSync('packages/**/*/build.json');

/** @type {import("rollup").RollupOptions[]} */
const config = [];

for (const pkg of buildPkgs) {
  const buildBase = dirname(pkg);
  const configFiles = JSON.parse(readFileSync(join(process.cwd(), pkg), 'utf-8'));
  const packageJSON = JSON.parse(readFileSync(join(buildBase, 'package.json'), 'utf-8'));

  for (const file of configFiles) {
    console.log(join(process.cwd(), buildBase, file));

    config.push({
      input: join(process.cwd(), buildBase, file),
      output: {
        file: join(buildBase, 'dist', parse(file).name + '.d.ts'),
        format: 'es',
      },
      plugins: [dts({ tsconfig: join(buildBase, 'tsconfig.json') })],
      external: [
        ...Object.keys(packageJSON.dependencies || {}),
        ...Object.keys(packageJSON.peerDependencies || {}),
        ...Object.keys(packageJSON.devDependencies || {}),
        '$sendary-router',
        '$sendary-manifest',
        '$sendary-client',
        '$sendary-pages',
        '$sendary-docs-config',
        '$sendary-docs-theme',
        '$sendary-i18n-config',
        'sendary/Link',
        'sendary/Head',
        'sendary/Image',
        'sendary/Island',
        'sendary/content',
        'sendary/server',
        'sendary/router',
      ],
    });
  }
}

module.exports = config;
