#!/usr/bin/env node

import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { build, createServer, mergeConfig, preview, type InlineConfig } from 'vite';

import { loadDocsConfig } from './config/loader';
import { sendaryDocs } from './vite/plugin';

interface CliOptions {
  command: 'dev' | 'build' | 'preview';
  root: string;
  configFile?: string;
  port?: number;
  host?: string | boolean;
  open?: boolean;
  outDir?: string;
  base?: string;
  help?: boolean;
  version?: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    command: 'dev',
    root: process.cwd(),
  };

  let positionalIndex = 0;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-v' || arg === '--version') {
      options.version = true;
    } else if (arg === '--open') {
      options.open = true;
    } else if (arg === '--config' || arg === '-c') {
      options.configFile = argv[++i];
    } else if (arg === '--port' || arg === '-p') {
      options.port = Number(argv[++i]);
    } else if (arg === '--host') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        options.host = next;
        i += 1;
      } else {
        options.host = true;
      }
    } else if (arg === '--outDir') {
      options.outDir = argv[++i];
    } else if (arg === '--base') {
      options.base = argv[++i];
    } else if (!arg.startsWith('-')) {
      if (
        positionalIndex === 0 &&
        (arg === 'dev' || arg === 'build' || arg === 'preview')
      ) {
        options.command = arg;
      } else {
        options.root = resolve(process.cwd(), arg);
      }
      positionalIndex += 1;
    }
  }

  return options;
}

function printHelp(): void {
  console.log(`Usage: sendary-docs [dev|build|preview] [root] [options]

Commands:
  dev       Start the documentation dev server (default)
  build     Build the static documentation site
  preview   Preview the built documentation site

Options:
  -c, --config <path>   Path to config file (default: docs.config.ts)
  -p, --port <port>     Server port
      --host [host]     Specify hostname or expose on network
      --open            Open browser on startup
      --outDir <dir>    Output directory for build
      --base <path>     Public base path
  -h, --help            Show help
  -v, --version         Show version
`);
}

async function createBaseViteConfig(
  options: CliOptions,
  mode: string,
): Promise<InlineConfig> {
  const loaded = await loadDocsConfig(options.root, mode, options.configFile);
  const docsPlugins = await sendaryDocs({
    root: options.root,
    configFile: options.configFile,
    mode,
  });

  const baseConfig: InlineConfig = {
    configFile: false,
    root: options.root,
    mode,
    ...(options.base ? { base: options.base } : {}),
    ...(options.outDir ? { build: { outDir: options.outDir } } : {}),
    server: {
      ...(options.port !== undefined ? { port: options.port } : {}),
      ...(options.host !== undefined ? { host: options.host } : {}),
      ...(options.open !== undefined ? { open: options.open } : {}),
    },
    preview: {
      ...(options.port !== undefined ? { port: options.port } : {}),
      ...(options.host !== undefined ? { host: options.host } : {}),
      ...(options.open !== undefined ? { open: options.open } : {}),
    },
    plugins: [react(), ...docsPlugins],
  };

  return loaded.config.vite ? mergeConfig(loaded.config.vite, baseConfig) : baseConfig;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  if (options.version) {
    console.log('0.1.0');
    return;
  }

  const originalCwd = process.cwd();
  if (options.root !== originalCwd) {
    process.chdir(options.root);
  }

  if (options.command === 'build') {
    const config = await createBaseViteConfig(options, 'production');
    await build(config);
    return;
  }

  if (options.command === 'preview') {
    const config = await createBaseViteConfig(options, 'production');
    const server = await preview(config);
    server.printUrls();
    return;
  }

  const config = await createBaseViteConfig(options, 'development');
  const server = await createServer(config);
  await server.listen();
  server.printUrls();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
