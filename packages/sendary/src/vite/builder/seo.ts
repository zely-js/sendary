import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  RobotsOptions,
  SendaryI18nConfig,
  SitemapOptions,
  TrailingSlashPolicy,
} from '~/config/types';

export function normalizeBase(base?: string): string {
  if (!base || base === '/' || base === './') return '/';
  const cleaned = base.replace(/^\/+|\/+$/g, '');
  return cleaned ? `/${cleaned}/` : '/';
}

export function withBase(base: string | undefined, path: string): string {
  const normalizedBase = normalizeBase(base);
  const cleanPath = path.replace(/^\/+/, '');
  return `${normalizedBase}${cleanPath}`;
}

export function formatCanonicalRoute(
  route: string,
  trailingSlash: TrailingSlashPolicy = 'preserve',
): string {
  const clean = route.startsWith('/') ? route : `/${route}`;
  if (clean === '/') return '/';
  const withoutTrailing = clean.replace(/\/+$/, '');
  if (trailingSlash === 'always') return `${withoutTrailing}/`;
  return withoutTrailing;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function getUniqueI18nLocales(i18n: SendaryI18nConfig): string[] {
  return Array.from(new Set([i18n.defaultLocale, ...i18n.locales]));
}

export function isExcludedI18nPath(
  route: string,
  exclude?: Array<string | RegExp>,
): boolean {
  if (!exclude || exclude.length === 0) return false;
  const clean = route.startsWith('/') ? route : `/${route}`;
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  return exclude.some((pattern) => {
    if (typeof pattern === 'string') {
      const target = pattern.startsWith('/') ? pattern : `/${pattern}`;
      const cleanTarget = target.length > 1 ? target.replace(/\/+$/, '') : target;
      return normalized === cleanTarget || normalized.startsWith(`${cleanTarget}/`);
    }
    return pattern.test(normalized);
  });
}

export function stripLocalePrefix(
  pathname: string,
  i18n: SendaryI18nConfig,
): { locale: string; bareRoute: string } {
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const withoutTrailing = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  const locales = getUniqueI18nLocales(i18n);

  for (const locale of locales) {
    if (withoutTrailing === `/${locale}`) {
      return { locale, bareRoute: '/' };
    }
    if (withoutTrailing.startsWith(`/${locale}/`)) {
      return { locale, bareRoute: withoutTrailing.slice(locale.length + 1) || '/' };
    }
  }

  return { locale: i18n.defaultLocale, bareRoute: withoutTrailing || '/' };
}

export function buildLocalizedRoute(
  bareRoute: string,
  locale: string,
  i18n: SendaryI18nConfig,
): string {
  const clean = bareRoute.startsWith('/') ? bareRoute : `/${bareRoute}`;
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  if (locale === i18n.defaultLocale && !i18n.prefixDefaultLocale) {
    return normalized;
  }
  return normalized === '/' ? `/${locale}` : `/${locale}${normalized}`;
}

export function rewriteHtmlLangAndDir(
  html: string,
  locale: string,
  i18n: SendaryI18nConfig,
): string {
  const lang = i18n.htmlLangs?.[locale] ?? locale;
  const dir = i18n.dirs?.[locale];

  return html.replace(/<html\b([^>]*)>/i, (_full, rawAttrs: string) => {
    let attrs = rawAttrs;
    if (/\blang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i.test(attrs)) {
      attrs = attrs.replace(
        /\blang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        `lang="${escapeXml(lang)}"`,
      );
    } else {
      attrs = ` lang="${escapeXml(lang)}"${attrs}`;
    }

    if (dir) {
      if (/\bdir\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i.test(attrs)) {
        attrs = attrs.replace(
          /\bdir\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
          `dir="${escapeXml(dir)}"`,
        );
      } else {
        attrs = `${attrs} dir="${escapeXml(dir)}"`;
      }
    }

    return `<html${attrs}>`;
  });
}

export function generateHreflangLinks(
  route: string,
  i18n: SendaryI18nConfig,
  site?: string,
  base?: string,
  trailingSlash?: TrailingSlashPolicy,
): string[] {
  if (!site || i18n.hreflang === false) return [];
  const locales = getUniqueI18nLocales(i18n);
  if (locales.length <= 1) return [];

  const { bareRoute } = stripLocalePrefix(route, i18n);
  if (isExcludedI18nPath(bareRoute, i18n.exclude)) return [];

  const origin = site.replace(/\/+$/, '');
  const baseNorm = normalizeBase(base);
  const toAbsoluteUrl = (r: string) => {
    const canonical = formatCanonicalRoute(r, trailingSlash);
    const fullPath =
      canonical === '/' ? baseNorm : `${baseNorm.replace(/\/$/, '')}${canonical}`;
    return `${origin}${fullPath}`;
  };

  const links = locales.map((loc) => {
    const hreflang = i18n.htmlLangs?.[loc] ?? loc;
    const href = toAbsoluteUrl(buildLocalizedRoute(bareRoute, loc, i18n));
    return `<link rel="alternate" hreflang="${escapeXml(hreflang)}" href="${escapeXml(href)}" />`;
  });

  const defaultHref = toAbsoluteUrl(
    buildLocalizedRoute(bareRoute, i18n.defaultLocale, i18n),
  );
  links.push(
    `<link rel="alternate" hreflang="x-default" href="${escapeXml(defaultHref)}" />`,
  );

  return links;
}

export function generateSitemapXml(
  routes: string[],
  options: {
    site: string;
    base?: string;
    trailingSlash?: TrailingSlashPolicy;
    sitemap?: boolean | SitemapOptions;
    i18n?: SendaryI18nConfig;
  },
): string {
  const origin = options.site.replace(/\/+$/, '');
  const base = normalizeBase(options.base);
  const sitemapOpts: SitemapOptions =
    typeof options.sitemap === 'object' && options.sitemap ? options.sitemap : {};
  const exclude = sitemapOpts.exclude ?? [];
  const i18n = options.i18n;
  const i18nLocales = i18n ? getUniqueI18nLocales(i18n) : [];
  const useHreflang = Boolean(i18n && i18n.hreflang !== false && i18nLocales.length > 1);

  const filtered = Array.from(new Set(routes))
    .filter((r) => !r.startsWith('[') && r !== '/404')
    .filter((r) =>
      exclude.every((pattern) =>
        typeof pattern === 'string' ? r !== pattern : !pattern.test(r),
      ),
    )
    .sort();

  const routeSet = new Set(
    filtered.map((r) => formatCanonicalRoute(r, options.trailingSlash)),
  );

  const toAbsoluteUrl = (route: string) => {
    const canonical = formatCanonicalRoute(route, options.trailingSlash);
    const fullPath = canonical === '/' ? base : `${base.replace(/\/$/, '')}${canonical}`;
    return `${origin}${fullPath}`;
  };

  const urls = filtered.map((route) => {
    const loc = toAbsoluteUrl(route);
    const extra: string[] = [];

    if (useHreflang && i18n) {
      const { bareRoute } = stripLocalePrefix(route, i18n);
      if (!isExcludedI18nPath(bareRoute, i18n.exclude)) {
        const alternates: Array<{ hreflang: string; url: string }> = [];
        for (const l of i18nLocales) {
          const altRoute = formatCanonicalRoute(
            buildLocalizedRoute(bareRoute, l, i18n),
            options.trailingSlash,
          );
          if (routeSet.has(altRoute)) {
            alternates.push({
              hreflang: i18n.htmlLangs?.[l] ?? l,
              url: toAbsoluteUrl(altRoute),
            });
          }
        }
        if (alternates.length > 1) {
          for (const alt of alternates) {
            extra.push(
              `<xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.url)}" />`,
            );
          }
          const defaultAlt = formatCanonicalRoute(
            buildLocalizedRoute(bareRoute, i18n.defaultLocale, i18n),
            options.trailingSlash,
          );
          if (routeSet.has(defaultAlt)) {
            extra.push(
              `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(toAbsoluteUrl(defaultAlt))}" />`,
            );
          }
        }
      }
    }

    if (sitemapOpts.changefreq) {
      extra.push(`<changefreq>${escapeXml(sitemapOpts.changefreq)}</changefreq>`);
    }
    if (sitemapOpts.priority !== undefined) {
      extra.push(`<priority>${sitemapOpts.priority}</priority>`);
    }
    return `  <url><loc>${escapeXml(loc)}</loc>${extra.join('')}</url>`;
  });

  const urlsetAttrs = useHreflang
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<urlset ${urlsetAttrs}>`,
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function generateRobotsTxt(options: {
  site?: string;
  base?: string;
  robots?: boolean | RobotsOptions;
  hasSitemap?: boolean;
}): string {
  const opts: RobotsOptions =
    typeof options.robots === 'object' && options.robots ? options.robots : {};
  const lines = ['User-agent: *'];

  const allows = opts.allow ?? (opts.disallow?.length ? [] : ['/']);
  for (const rule of allows) {
    lines.push(`Allow: ${rule}`);
  }
  for (const rule of opts.disallow ?? []) {
    lines.push(`Disallow: ${rule}`);
  }

  if (options.hasSitemap && options.site) {
    const origin = options.site.replace(/\/+$/, '');
    const sitemapUrl = `${origin}${withBase(options.base, 'sitemap.xml')}`;
    lines.push(`Sitemap: ${sitemapUrl}`);
  }

  return `${lines.join('\n')}\n`;
}

export async function writeSeoFiles(
  outDir: string,
  routes: string[],
  options: {
    site?: string;
    base?: string;
    trailingSlash?: TrailingSlashPolicy;
    sitemap?: boolean | SitemapOptions;
    robots?: boolean | RobotsOptions;
    i18n?: SendaryI18nConfig;
  },
) {
  const shouldWriteSitemap = Boolean(options.site && options.sitemap !== false);
  if (shouldWriteSitemap && options.site) {
    const xml = generateSitemapXml(routes, {
      site: options.site,
      base: options.base,
      trailingSlash: options.trailingSlash,
      sitemap: options.sitemap,
      i18n: options.i18n,
    });
    await writeFile(join(outDir, 'sitemap.xml'), xml, 'utf-8');
  }

  if (options.robots) {
    const txt = generateRobotsTxt({
      site: options.site,
      base: options.base,
      robots: options.robots,
      hasSitemap: shouldWriteSitemap,
    });
    await writeFile(join(outDir, 'robots.txt'), txt, 'utf-8');
  }
}
