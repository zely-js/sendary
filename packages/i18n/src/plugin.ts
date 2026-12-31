import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

import { setRuntimeI18nConfig } from './runtime';
import {
  resolveI18nConfig,
  serializeClientI18nConfig,
  toSendaryI18nConfig,
} from './shared';
import type { I18nPluginOptions, MessageDictionary, ResolvedI18nConfig } from './types';

const I18N_CONFIG_VIRTUAL_ID = '$sendary-i18n-config';
const RESOLVED_I18N_CONFIG_VIRTUAL_ID = `\0${I18N_CONFIG_VIRTUAL_ID}`;

function normalizeFsPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function deepMergeDictionaries(
  base: MessageDictionary,
  override: MessageDictionary,
): MessageDictionary {
  const result: MessageDictionary = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const existing = result[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[key] = deepMergeDictionaries(
        existing as MessageDictionary,
        value as MessageDictionary,
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}

function loadMessages(
  rootDir: string,
  options: I18nPluginOptions,
  locales: string[],
): Record<string, MessageDictionary> {
  const merged: Record<string, MessageDictionary> = {};
  const messagesDir = options.messagesDir
    ? resolve(rootDir, options.messagesDir)
    : undefined;

  for (const locale of locales) {
    let dict: MessageDictionary = {};

    if (messagesDir) {
      const filePath = join(messagesDir, `${locale}.json`);
      if (existsSync(filePath)) {
        try {
          const parsed = JSON.parse(readFileSync(filePath, 'utf-8'));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            dict = parsed as MessageDictionary;
          }
        } catch (err) {
          throw new Error(
            `[@sendary/i18n] Failed to parse message file ${filePath}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }
    }

    const inline = options.messages?.[locale];
    if (inline) {
      dict = deepMergeDictionaries(dict, inline);
    }

    merged[locale] = dict;
  }

  return merged;
}

export function sendaryI18n(options: I18nPluginOptions): Plugin {
  let rootDir = process.cwd();
  let resolved: ResolvedI18nConfig = resolveI18nConfig(options);
  setRuntimeI18nConfig(resolved);

  const rebuildConfig = (nextRoot: string) => {
    rootDir = nextRoot;
    const base = resolveI18nConfig(options);
    const messages = loadMessages(rootDir, options, base.locales);
    resolved = { ...base, messages };
    setRuntimeI18nConfig(resolved);
    return resolved;
  };

  return {
    name: 'sendary-i18n:core',
    enforce: 'pre',

    config(viteConfig) {
      const nextRoot = resolve(viteConfig.root ?? process.cwd());
      const current = rebuildConfig(nextRoot);

      (viteConfig as Record<string, unknown>).__sendaryI18n =
        toSendaryI18nConfig(current);

      viteConfig.optimizeDeps ??= {};
      const excludeSet = new Set<string>(viteConfig.optimizeDeps.exclude ?? []);
      excludeSet.add('@sendary/i18n');
      excludeSet.add('@sendary/i18n/client');
      excludeSet.add(I18N_CONFIG_VIRTUAL_ID);
      viteConfig.optimizeDeps.exclude = Array.from(excludeSet);

      viteConfig.ssr ??= {};
      if (viteConfig.ssr.noExternal !== true) {
        const ssrNoExt = viteConfig.ssr.noExternal;
        if (Array.isArray(ssrNoExt)) {
          if (!ssrNoExt.includes('@sendary/i18n')) {
            viteConfig.ssr.noExternal = [...ssrNoExt, '@sendary/i18n'];
          }
        } else if (ssrNoExt) {
          viteConfig.ssr.noExternal = [ssrNoExt, '@sendary/i18n'];
        } else {
          viteConfig.ssr.noExternal = ['@sendary/i18n'];
        }
      }
    },

    configResolved(viteResolved) {
      const nextRoot = resolve(viteResolved.root || rootDir);
      rebuildConfig(nextRoot);
    },

    resolveId(id) {
      if (id === I18N_CONFIG_VIRTUAL_ID) {
        return RESOLVED_I18N_CONFIG_VIRTUAL_ID;
      }
      return null;
    },

    load(id) {
      if (id === RESOLVED_I18N_CONFIG_VIRTUAL_ID) {
        const clientCfg = serializeClientI18nConfig(resolved);
        return `export default ${JSON.stringify(clientCfg)};`;
      }
      return null;
    },

    configureServer(server) {
      if (!options.messagesDir) return;
      const messagesDir = resolve(rootDir, options.messagesDir);
      if (!existsSync(messagesDir)) return;

      server.watcher.add(messagesDir);
      const normalizedDir = normalizeFsPath(messagesDir);

      const onMessageFileChange = (filePath: string) => {
        const normalized = normalizeFsPath(filePath);
        if (
          !normalized.startsWith(`${normalizedDir}/`) ||
          !normalized.endsWith('.json')
        ) {
          return;
        }
        try {
          rebuildConfig(rootDir);
          const mod = server.moduleGraph.getModuleById(RESOLVED_I18N_CONFIG_VIRTUAL_ID);
          if (mod) server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        } catch (err) {
          server.config.logger.error(
            `[@sendary/i18n] ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      };

      server.watcher.on('add', onMessageFileChange);
      server.watcher.on('change', onMessageFileChange);
      server.watcher.on('unlink', onMessageFileChange);
    },
  };
}
