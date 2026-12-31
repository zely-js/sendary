import type { ResolvedI18nConfig } from './types';

let currentConfig: ResolvedI18nConfig | null = null;

export function setRuntimeI18nConfig(config: ResolvedI18nConfig): void {
  currentConfig = config;
}

export function tryGetRuntimeI18nConfig(): ResolvedI18nConfig | null {
  return currentConfig;
}

export function getRuntimeI18nConfig(): ResolvedI18nConfig {
  if (!currentConfig) {
    throw new Error(
      '[@sendary/i18n] Runtime i18n config is not initialized. Ensure sendaryI18n() is registered in vite.config.ts.',
    );
  }
  return currentConfig;
}
