import type { ResolvedDocsConfig } from './types';

const RUNTIME_KEY = '__SENDARY_DOCS_RUNTIME_CONFIG__';

export function setRuntimeConfig(config: ResolvedDocsConfig): void {
  (globalThis as Record<string, unknown>)[RUNTIME_KEY] = config;
}

export function getRuntimeConfig(): ResolvedDocsConfig {
  const cfg = (globalThis as Record<string, unknown>)[RUNTIME_KEY] as
    | ResolvedDocsConfig
    | undefined;
  if (!cfg) {
    throw new Error(
      '[@sendary/docs] Runtime config is not initialized. Run via `sendary-docs` CLI or the `sendaryDocs()` Vite plugin.',
    );
  }
  return cfg;
}

export function tryGetRuntimeConfig(): ResolvedDocsConfig | undefined {
  return (globalThis as Record<string, unknown>)[RUNTIME_KEY] as
    | ResolvedDocsConfig
    | undefined;
}
