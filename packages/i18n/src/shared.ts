import type { SendaryI18nConfig } from 'sendary';

import type {
  I18nClientConfig,
  I18nPluginOptions,
  I18nRoutingConfig,
  MessageDictionary,
  ResolvedI18nConfig,
  SerializedExcludePattern,
  TranslateFunction,
  TranslationParams,
} from './types';

export const DEFAULT_LOCALE_STORAGE_KEY = 'sendary:locale';

const EXTERNAL_PROTOCOL_RE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const STATIC_FILE_EXT_RE = /\.(?:[a-z0-9]{1,8})$/i;

export type LocaleRoutingLike =
  | Pick<
      ResolvedI18nConfig,
      'defaultLocale' | 'locales' | 'prefixDefaultLocale' | 'exclude'
    >
  | Pick<
      I18nClientConfig,
      'defaultLocale' | 'locales' | 'prefixDefaultLocale' | 'exclude'
    >
  | Pick<
      I18nRoutingConfig,
      'defaultLocale' | 'locales' | 'prefixDefaultLocale' | 'exclude'
    >;

export function resolveI18nConfig(options: I18nPluginOptions): ResolvedI18nConfig {
  const defaultLocale = options.defaultLocale || options.locales[0] || 'en';
  const locales = Array.from(new Set([defaultLocale, ...(options.locales ?? [])]));
  const labels: Record<string, string> = {};
  const htmlLangs: Record<string, string> = {};
  const dirs: Record<string, 'ltr' | 'rtl'> = {};

  for (const locale of locales) {
    labels[locale] = options.labels?.[locale] ?? locale.toUpperCase();
    htmlLangs[locale] = options.htmlLangs?.[locale] ?? locale;
    if (options.dirs?.[locale]) {
      dirs[locale] = options.dirs[locale];
    }
  }

  return {
    defaultLocale,
    locales,
    prefixDefaultLocale: options.prefixDefaultLocale ?? false,
    exclude: options.exclude ?? [],
    labels,
    htmlLangs,
    dirs,
    hreflang: options.hreflang ?? true,
    site: options.site ? options.site.replace(/\/+$/, '') : undefined,
    storageKey: options.storageKey ?? DEFAULT_LOCALE_STORAGE_KEY,
    messages: options.messages ?? {},
  };
}

export function serializeExcludePatterns(
  exclude: Array<string | RegExp> = [],
): SerializedExcludePattern[] {
  return exclude.map((entry) =>
    typeof entry === 'string'
      ? { type: 'string', source: entry }
      : { type: 'regex', source: entry.source, flags: entry.flags },
  );
}

export function serializeClientI18nConfig(
  resolved: ResolvedI18nConfig,
): I18nClientConfig {
  return {
    defaultLocale: resolved.defaultLocale,
    locales: resolved.locales,
    prefixDefaultLocale: resolved.prefixDefaultLocale,
    exclude: serializeExcludePatterns(resolved.exclude),
    labels: resolved.labels,
    htmlLangs: resolved.htmlLangs,
    dirs: resolved.dirs,
    hreflang: resolved.hreflang,
    site: resolved.site,
    storageKey: resolved.storageKey,
    messages: resolved.messages,
  };
}

export function toSendaryI18nConfig(resolved: ResolvedI18nConfig): SendaryI18nConfig {
  return {
    defaultLocale: resolved.defaultLocale,
    locales: resolved.locales,
    prefixDefaultLocale: resolved.prefixDefaultLocale,
    exclude: resolved.exclude,
    htmlLangs: resolved.htmlLangs,
    dirs: resolved.dirs,
    hreflang: resolved.hreflang,
    site: resolved.site,
  };
}

function isSerializedPattern(
  pattern: string | RegExp | SerializedExcludePattern,
): pattern is SerializedExcludePattern {
  return typeof pattern === 'object' && !(pattern instanceof RegExp);
}

function isPathExcluded(
  pathname: string,
  exclude?: Array<string | RegExp | SerializedExcludePattern>,
): boolean {
  if (!exclude || exclude.length === 0) return false;
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;

  return exclude.some((pattern) => {
    if (typeof pattern === 'string') {
      const target = pattern.startsWith('/') ? pattern : `/${pattern}`;
      const cleanTarget = target.length > 1 ? target.replace(/\/+$/, '') : target;
      return normalized === cleanTarget || normalized.startsWith(`${cleanTarget}/`);
    }
    if (pattern instanceof RegExp) {
      return pattern.test(normalized);
    }
    if (isSerializedPattern(pattern)) {
      if (pattern.type === 'string') {
        const target = pattern.source.startsWith('/')
          ? pattern.source
          : `/${pattern.source}`;
        const cleanTarget = target.length > 1 ? target.replace(/\/+$/, '') : target;
        return normalized === cleanTarget || normalized.startsWith(`${cleanTarget}/`);
      }
      return new RegExp(pattern.source, pattern.flags).test(normalized);
    }
    return false;
  });
}

function splitUrlParts(href: string): {
  pathname: string;
  search: string;
  hash: string;
} {
  let rest = href;
  let hash = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx !== -1) {
    hash = rest.slice(hashIdx);
    rest = rest.slice(0, hashIdx);
  }

  let search = '';
  const queryIdx = rest.indexOf('?');
  if (queryIdx !== -1) {
    search = rest.slice(queryIdx);
    rest = rest.slice(0, queryIdx);
  }

  return { pathname: rest || '/', search, hash };
}

function getUniqueLocales(
  config: Pick<LocaleRoutingLike, 'defaultLocale' | 'locales'>,
): string[] {
  return Array.from(new Set([config.defaultLocale, ...config.locales]));
}

export function detectLocaleFromPath(
  pathname: string,
  config: Pick<LocaleRoutingLike, 'defaultLocale' | 'locales'>,
): string {
  const { pathname: cleanPath } = splitUrlParts(pathname || '/');
  const normalized = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const firstSegment = normalized.split('/')[1] ?? '';

  if (firstSegment && getUniqueLocales(config).includes(firstSegment)) {
    return firstSegment;
  }

  return config.defaultLocale;
}

export function stripLocaleFromPath(
  pathname: string,
  config: Pick<LocaleRoutingLike, 'defaultLocale' | 'locales'>,
): string {
  const { pathname: cleanPath, search, hash } = splitUrlParts(pathname || '/');
  const normalized = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const locales = getUniqueLocales(config);

  for (const locale of locales) {
    if (normalized === `/${locale}` || normalized === `/${locale}/`) {
      return `/${search}${hash}`;
    }
    if (normalized.startsWith(`/${locale}/`)) {
      const bare = normalized.slice(locale.length + 1) || '/';
      return `${bare}${search}${hash}`;
    }
  }

  return `${normalized}${search}${hash}`;
}

export function localizePath(
  href: string,
  locale: string,
  config: LocaleRoutingLike,
): string {
  if (!href) return href;
  if (href.startsWith('#') || href.startsWith('?') || EXTERNAL_PROTOCOL_RE.test(href)) {
    return href;
  }

  const { pathname, search, hash } = splitUrlParts(href);
  if (!pathname.startsWith('/')) {
    return href;
  }

  if (isPathExcluded(pathname, config.exclude)) {
    return href;
  }

  const lastSegment = pathname.split('/').pop() ?? '';
  if (STATIC_FILE_EXT_RE.test(lastSegment)) {
    return href;
  }

  const bare = stripLocaleFromPath(pathname, config);
  const cleanBare = bare.startsWith('/') ? bare : `/${bare}`;
  const targetLocale = getUniqueLocales(config).includes(locale)
    ? locale
    : config.defaultLocale;

  if (targetLocale === config.defaultLocale && !config.prefixDefaultLocale) {
    return `${cleanBare}${search}${hash}`;
  }

  const localized =
    cleanBare === '/' ? `/${targetLocale}` : `/${targetLocale}${cleanBare}`;
  return `${localized}${search}${hash}`;
}

export function getSwitchLocalePath(
  currentLocation: string,
  targetLocale: string,
  config: LocaleRoutingLike,
): string {
  return localizePath(currentLocation || '/', targetLocale, config);
}

export function lookupMessage(
  dict: MessageDictionary | undefined,
  key: string,
): string | undefined {
  if (!dict || !key) return undefined;

  const direct = dict[key];
  if (typeof direct === 'string') {
    return direct;
  }

  const parts = key.split('.');
  let current: unknown = dict;

  for (const part of parts) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }

  return typeof current === 'string' ? current : undefined;
}

export function formatMessage(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, name: string) => {
    if (!(name in params)) return match;
    const value = params[name];
    return value === null || value === undefined ? '' : String(value);
  });
}

export function createTranslator(
  messages: Record<string, MessageDictionary>,
  locale: string,
  defaultLocale: string,
  namespace?: string,
): TranslateFunction {
  const activeDict = messages[locale];
  const fallbackDict = messages[defaultLocale];

  return (key: string, params?: TranslationParams) => {
    const fullKey = namespace ? `${namespace}.${key}` : key;
    const raw =
      lookupMessage(activeDict, fullKey) ??
      (locale !== defaultLocale ? lookupMessage(fallbackDict, fullKey) : undefined) ??
      fullKey;

    return formatMessage(raw, params);
  };
}

export function getHtmlLang(
  locale: string,
  config: { htmlLangs?: Record<string, string> },
): string {
  return config.htmlLangs?.[locale] ?? locale;
}

export function getLocaleDir(
  locale: string,
  config: { dirs?: Record<string, 'ltr' | 'rtl'> },
): 'ltr' | 'rtl' {
  return config.dirs?.[locale] ?? 'ltr';
}

export function getLocaleLabel(
  locale: string,
  config: { labels?: Record<string, string> },
): string {
  return config.labels?.[locale] ?? locale.toUpperCase();
}

export function getAlternateLinks(
  pathname: string,
  config: LocaleRoutingLike & {
    htmlLangs?: Record<string, string>;
    site?: string;
  },
): Array<{ locale: string; hreflang: string; href: string }> {
  const bare = stripLocaleFromPath(pathname || '/', config);
  if (isPathExcluded(bare, config.exclude)) {
    return [];
  }

  const origin = config.site ? config.site.replace(/\/+$/, '') : '';
  const locales = getUniqueLocales(config);

  const links = locales.map((locale) => {
    const rel = localizePath(bare, locale, config);
    return {
      locale,
      hreflang: getHtmlLang(locale, config),
      href: origin ? `${origin}${rel}` : rel,
    };
  });

  const defaultRel = localizePath(bare, config.defaultLocale, config);
  links.push({
    locale: config.defaultLocale,
    hreflang: 'x-default',
    href: origin ? `${origin}${defaultRel}` : defaultRel,
  });

  return links;
}
