'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import {
  router as sendaryRouter,
  useLocation,
  usePathname,
  useRouter,
} from '$sendary-router';
import { Link } from 'sendary/Link';
import i18nConfig from '$sendary-i18n-config';

import {
  createTranslator,
  detectLocaleFromPath,
  getHtmlLang,
  getLocaleDir,
  getLocaleLabel,
  getSwitchLocalePath,
  localizePath,
  stripLocaleFromPath,
} from './shared';
import type { I18nContextValue, TranslateFunction } from './types';

function stripAppBase(pathname: string): string {
  if (typeof window === 'undefined') {
    return pathname || '/';
  }
  const stripper = sendaryRouter?.stripBase;
  return typeof stripper === 'function' ? stripper(pathname) : pathname || '/';
}

function syncDocumentLocale(locale: string): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (!html) return;
  html.lang = getHtmlLang(locale, i18nConfig);
  const configuredDir = i18nConfig.dirs?.[locale];
  if (configuredDir) {
    html.dir = configuredDir;
  }
}

export function useLocale(): string {
  const pathname = stripAppBase(usePathname());
  return useMemo(() => detectLocaleFromPath(pathname, i18nConfig), [pathname]);
}

export function useTranslations(namespace?: string): TranslateFunction {
  const locale = useLocale();
  return useMemo(
    () =>
      createTranslator(i18nConfig.messages, locale, i18nConfig.defaultLocale, namespace),
    [locale, namespace],
  );
}

export function useI18n(): I18nContextValue {
  const rawLocation = useLocation();
  const rawPathname = usePathname();
  const appRouter = useRouter();

  const pathname = stripAppBase(rawPathname);
  const location = useMemo(() => {
    const parsed = new URL(rawLocation || '/', 'http://localhost');
    const cleanPath = stripAppBase(parsed.pathname);
    return `${cleanPath}${parsed.search}${parsed.hash}`;
  }, [rawLocation]);

  const locale = useMemo(() => detectLocaleFromPath(pathname, i18nConfig), [pathname]);
  const barePathname = useMemo(
    () => stripLocaleFromPath(pathname, i18nConfig),
    [pathname],
  );
  const t = useMemo(
    () => createTranslator(i18nConfig.messages, locale, i18nConfig.defaultLocale),
    [locale],
  );

  const toLocalized = useCallback(
    (href: string, targetLocale?: string) =>
      localizePath(href, targetLocale ?? locale, i18nConfig),
    [locale],
  );

  const toSwitchPath = useCallback(
    (targetLocale: string) => getSwitchLocalePath(location, targetLocale, i18nConfig),
    [location],
  );

  const switchLocale = useCallback(
    async (targetLocale: string) => {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(i18nConfig.storageKey, targetLocale);
        } catch {
          // Ignore storage quota or private mode errors
        }
      }
      const nextPath = getSwitchLocalePath(location, targetLocale, i18nConfig);
      await appRouter.push(nextPath);
    },
    [appRouter, location],
  );

  return {
    locale,
    defaultLocale: i18nConfig.defaultLocale,
    locales: i18nConfig.locales,
    labels: i18nConfig.labels,
    htmlLang: getHtmlLang(locale, i18nConfig),
    dir: getLocaleDir(locale, i18nConfig),
    pathname,
    barePathname,
    t,
    localizePath: toLocalized,
    getSwitchLocalePath: toSwitchPath,
    switchLocale,
  };
}

export function I18nHtmlSync(): null {
  const locale = useLocale();

  useEffect(() => {
    syncDocumentLocale(locale);
  }, [locale]);

  return null;
}

export type LocaleLinkProps = Omit<React.ComponentProps<typeof Link>, 'href'> & {
  href: string;
  locale?: string;
};

export function LocaleLink({ href, locale, ...props }: LocaleLinkProps) {
  const activeLocale = useLocale();
  const targetHref = localizePath(href, locale ?? activeLocale, i18nConfig);
  return <Link {...props} href={targetHref} />;
}

export interface LocaleSwitcherProps {
  className?: string;
  itemClassName?: string;
  activeClassName?: string;
  ariaLabel?: string;
}

export function LocaleSwitcher({
  className = 'sendary-locale-switcher',
  itemClassName = 'sendary-locale-switcher-item',
  activeClassName = 'active',
  ariaLabel = 'Select language',
}: LocaleSwitcherProps) {
  const { locale, locales, getSwitchLocalePath: getHref } = useI18n();

  return (
    <nav className={className} aria-label={ariaLabel}>
      {locales.map((code) => {
        const isActive = code === locale;
        const label = getLocaleLabel(code, i18nConfig);
        return (
          <Link
            key={code}
            href={getHref(code)}
            className={`${itemClassName}${isActive ? ` ${activeClassName}` : ''}`}
            aria-current={isActive ? 'true' : undefined}
            hrefLang={getHtmlLang(code, i18nConfig)}
            onClick={() => {
              if (typeof window !== 'undefined') {
                try {
                  window.localStorage.setItem(i18nConfig.storageKey, code);
                } catch {
                  // Ignore storage errors
                }
              }
            }}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
