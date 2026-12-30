import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfigFromFile } from 'vite';

import type { DocsConfig } from './types';

export const DEFAULT_CONFIG_FILES = [
  'docs.config.ts',
  'docs.config.mts',
  'docs.config.js',
  'docs.config.mjs',
  'sendary-docs.config.ts',
  'sendary-docs.config.mts',
  'sendary-docs.config.js',
  'sendary-docs.config.mjs',
  '.sendary-docs/config.ts',
  '.sendary-docs/config.mts',
  '.sendary-docs/config.js',
  '.sendary-docs/config.mjs',
];

export function findConfigFile(
  rootDir: string = process.cwd(),
  explicitPath?: string,
): string | null {
  if (explicitPath) {
    const resolved = resolve(rootDir, explicitPath);
    if (!existsSync(resolved)) {
      throw new Error(`[@sendary/docs] Config file not found: ${resolved}`);
    }
    return resolved;
  }

  for (const rel of DEFAULT_CONFIG_FILES) {
    const candidate = join(rootDir, rel);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export interface LoadedDocsConfig {
  config: DocsConfig;
  configPath: string | null;
  dependencies: string[];
}

export async function loadDocsConfig(
  rootDir: string = process.cwd(),
  mode: string = 'development',
  explicitPath?: string,
): Promise<LoadedDocsConfig> {
  const configPath = findConfigFile(rootDir, explicitPath);
  if (!configPath) {
    throw new Error(
      `[@sendary/docs] No configuration file found in ${rootDir}. Create a docs.config.ts file.`,
    );
  }

  const result = await loadConfigFromFile(
    { command: mode === 'production' ? 'build' : 'serve', mode },
    configPath,
    rootDir,
  );

  if (!result || !result.config) {
    throw new Error(`[@sendary/docs] Failed to load config from ${configPath}.`);
  }

  const raw = (result.config as any).default ?? result.config;
  return {
    config: raw as DocsConfig,
    configPath,
    dependencies: result.dependencies ?? [configPath],
  };
}
