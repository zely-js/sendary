'use client';

import { useCallback, useEffect, useMemo } from 'react';
import {
  router as sendaryRouter,
  useLocation,
  usePathname,
  useRouter,
} from '$sendary-router';
import {
  detectLocaleFromPath,
  getSwitchLocalePath as computeSwitchLocalePath,
  localizePath as computeLocalizedPath,
  stripLocaleFromPath,
} from '@sendary/i18n/shared';
import config from '$sendary-docs-config';

import { getLocalizedDocsConfig } from '../../config/resolve';

function stripAppBase(pathname: string): string {
  if (typeof window === 'undefined') {
    return pathname || '/';
  }
  const stripper = sendaryRouter?.stripBase;
  return typeof stripper === 'function' ? stripper(pathname) : pathname || '/';
}

export function useDocsLocale() {
  const rawPathname = usePathname();
  const rawLocation = useLocation();
  const appRouter = useRouter();

  const pathname = stripAppBase(rawPathname);
  const location = useMemo(() => {
    const parsed = new URL(rawLocation || '/', 'http://localhost');
    const cleanPath = stripAppBase(parsed.pathname);
    return `${cleanPath}${parsed.search}${parsed.hash}`;
  }, [rawLocation]);

  const routing = useMemo(() => {
    if (!config.i18n) return null;
    return {
      defaultLocale: config.i18n.defaultLocale,
      locales: config.i18n.localeKeys,
      prefixDefaultLocale: config.i18n.prefixDefaultLocale,
      exclude: ['/llms.txt', '/sitemap.xml', '/search-index.json'],
    };
  }, []);

  const locale = useMemo(() => {
    if (!routing) return config.lang || 'en';
    return detectLocaleFromPath(pathname, routing);
  }, [pathname, routing]);

  const barePathname = useMemo(() => {
    if (!routing) return pathname || '/';
    return stripLocaleFromPath(pathname, routing);
  }, [pathname, routing]);

  const localizedConfig = useMemo(() => getLocalizedDocsConfig(config, locale), [locale]);

  const localizePath = useCallback(
    (href: string, targetLocale?: string) => {
      if (!routing) return href;
      return computeLocalizedPath(href, targetLocale ?? locale, routing);
    },
    [locale, routing],
  );

  const getSwitchLocalePath = useCallback(
    (targetLocale: string) => {
      if (!routing) return location;
      return computeSwitchLocalePath(location, targetLocale, routing);
    },
    [location, routing],
  );

  const switchLocale = useCallback(
    async (targetLocale: string) => {
      const nextHref = getSwitchLocalePath(targetLocale);
      await appRouter.push(nextHref);
    },
    [appRouter, getSwitchLocalePath],
  );

  useEffect(() => {
    if (!config.i18n || typeof document === 'undefined') return;
    document.documentElement.lang = localizedConfig.lang;
    if (localizedConfig.dir) {
      document.documentElement.dir = localizedConfig.dir;
    }
  }, [localizedConfig.lang, localizedConfig.dir]);

  const availableLocales = useMemo(() => {
    if (!config.i18n) return [];
    return config.i18n.localeKeys.map((key) => config.i18n!.locales[key]);
  }, []);

  return {
    enabled: Boolean(config.i18n && config.i18n.localeKeys.length > 1),
    locale,
    defaultLocale: config.i18n?.defaultLocale ?? config.lang ?? 'en',
    locales: availableLocales,
    pathname,
    barePathname,
    config: localizedConfig,
    ui: localizedConfig.ui,
    localizePath,
    getSwitchLocalePath,
    switchLocale,
  };
}
