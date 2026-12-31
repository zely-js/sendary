import type { SendaryI18nConfig } from 'sendary';

export type MessageValue = string | MessageDictionary;

export interface MessageDictionary {
  [key: string]: MessageValue;
}

export interface LocaleMetadata {
  label?: string;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

export interface I18nRoutingConfig {
  defaultLocale: string;
  locales: string[];
  prefixDefaultLocale?: boolean;
  exclude?: Array<string | RegExp>;
  labels?: Record<string, string>;
  htmlLangs?: Record<string, string>;
  dirs?: Record<string, 'ltr' | 'rtl'>;
  hreflang?: boolean;
  site?: string;
  storageKey?: string;
}

export interface I18nPluginOptions extends I18nRoutingConfig {
  /**
   * Inline per-locale translation dictionaries (merged on top of `messagesDir` files).
   */
  messages?: Record<string, MessageDictionary>;
  /**
   * Directory containing `<locale>.json` message files (relative to Vite root or absolute).
   */
  messagesDir?: string;
}

export interface ResolvedI18nConfig
  extends Required<
    Pick<
      I18nRoutingConfig,
      'defaultLocale' | 'locales' | 'prefixDefaultLocale' | 'hreflang' | 'storageKey'
    >
  > {
  exclude: Array<string | RegExp>;
  labels: Record<string, string>;
  htmlLangs: Record<string, string>;
  dirs: Record<string, 'ltr' | 'rtl'>;
  site?: string;
  messages: Record<string, MessageDictionary>;
}

export interface SerializedExcludePattern {
  type: 'string' | 'regex';
  source: string;
  flags?: string;
}

export interface I18nClientConfig {
  defaultLocale: string;
  locales: string[];
  prefixDefaultLocale: boolean;
  exclude: SerializedExcludePattern[];
  labels: Record<string, string>;
  htmlLangs: Record<string, string>;
  dirs: Record<string, 'ltr' | 'rtl'>;
  hreflang: boolean;
  site?: string;
  storageKey: string;
  messages: Record<string, MessageDictionary>;
}

export type TranslationParams = Record<
  string,
  string | number | boolean | null | undefined
>;

export type TranslateFunction = (key: string, params?: TranslationParams) => string;

export interface I18nContextValue {
  locale: string;
  defaultLocale: string;
  locales: string[];
  labels: Record<string, string>;
  htmlLang: string;
  dir: 'ltr' | 'rtl';
  pathname: string;
  barePathname: string;
  t: TranslateFunction;
  localizePath: (href: string, targetLocale?: string) => string;
  getSwitchLocalePath: (targetLocale: string) => string;
  switchLocale: (targetLocale: string) => Promise<void> | void;
}

export type { SendaryI18nConfig };
