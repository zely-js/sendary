#!/usr/bin/env node

import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import animaux from 'animaux';
import { build, createServer, mergeConfig, preview, type InlineConfig } from 'vite';

import { version } from '../package.json';
import { loadDocsConfig } from './config/loader';
import { sendaryDocs } from './vite/plugin';

export type DocsCliCommand = 'dev' | 'build' | 'preview';

export interface CliOptions {
  command: DocsCliCommand;
  root: string;
  configFile?: string;
  port?: number;
  host?: string | boolean;
  open?: boolean;
  outDir?: string;
  base?: string;
}

interface RawAnimauxOptions {
  __?: string[];
  config?: string | boolean;
  port?: number | string | boolean;
  host?: string | boolean;
  open?: string | boolean;
  outDir?: string | boolean;
  base?: string | boolean;
}

export function normalizeCliOptions(
  command: DocsCliCommand,
  rootArg: string | undefined,
  raw: RawAnimauxOptions,
): CliOptions {
  let rootInput = rootArg?.trim() || undefined;
  let open = raw.open === true;

  // `animaux` treats the token after a boolean flag like `--open` as its value.
  if (typeof raw.open === 'string' && raw.open !== 'true' && raw.open !== 'false') {
    rootInput ??= raw.open;
    open = true;
  }

  let port: number | undefined;
  if (typeof raw.port === 'number' && Number.isFinite(raw.port)) {
    port = raw.port;
  } else if (typeof raw.port === 'string' && raw.port.trim() !== '') {
    const parsed = Number(raw.port);
    if (Number.isFinite(parsed)) port = parsed;
  }

  const host =
    raw.host === true
      ? true
      : typeof raw.host === 'string' && raw.host.trim() !== ''
        ? raw.host === 'true'
          ? true
          : raw.host === 'false'
            ? false
            : raw.host
        : undefined;

  return {
    command,
    root: resolve(process.cwd(), rootInput || '.'),
    configFile: typeof raw.config === 'string' ? raw.config : undefined,
    port,
    host,
    open: open ? true : undefined,
    outDir: typeof raw.outDir === 'string' ? raw.outDir : undefined,
    base: typeof raw.base === 'string' ? raw.base : undefined,
  };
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

export async function executeCli(options: CliOptions): Promise<void> {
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

export type CliExecutor = (options: CliOptions) => void | Promise<void>;

export function runCLI(
  argv = process.argv.slice(2),
  executor: CliExecutor = executeCli,
): void {
  // The CJS build exposes the CLI factory as a nested `default` export.
  const createProgram =
    typeof animaux === 'function'
      ? animaux
      : (animaux as unknown as { default: typeof animaux }).default;

  const invoke = (
    command: DocsCliCommand,
    rootArg: string | undefined,
    rawOptions: RawAnimauxOptions,
  ) => {
    const options = normalizeCliOptions(command, rootArg, rawOptions);
    Promise.resolve(executor(options)).catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
  };

  const app = createProgram({ name: 'sendary-docs' })
    .version(version)
    .option('--config, -c', 'Path to config file (default: docs.config.ts)')
    .option('--port, -p', 'Server port')
    .option('--host', 'Specify hostname or expose on network')
    .option('--open', 'Open browser on startup')
    .option('--outDir', 'Output directory for build')
    .option('--base', 'Public base path');

  app.action(({ options }) => {
    const raw = options as RawAnimauxOptions;
    invoke('dev', raw.__?.[0], raw);
  });

  app
    .command('dev [root]')
    .describe('Start the documentation dev server')
    .action(({ args, options }) => {
      invoke('dev', (args as { root?: string }).root, options as RawAnimauxOptions);
    });

  app
    .command('build [root]')
    .describe('Build the static documentation site')
    .action(({ args, options }) => {
      invoke('build', (args as { root?: string }).root, options as RawAnimauxOptions);
    });

  app
    .command('preview [root]')
    .describe('Preview the built documentation site')
    .action(({ args, options }) => {
      invoke('preview', (args as { root?: string }).root, options as RawAnimauxOptions);
    });

  // Preserve consecutive boolean flags (e.g. `--host --open`) because `animaux`
  // only commits the previous flag when a non-flag token or EOF follows.
  const normalizedArgv = argv.map((arg, index) => {
    if ((arg === '--host' || arg === '--open') && argv[index + 1]?.startsWith('-')) {
      return `${arg}=true`;
    }
    return arg;
  });

  app.parse(normalizedArgv);
}

if (!process.env.VITEST) {
  runCLI();
}
