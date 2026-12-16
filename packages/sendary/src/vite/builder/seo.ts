import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { RobotsOptions, SitemapOptions, TrailingSlashPolicy } from '~/config/types';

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

export function generateSitemapXml(
  routes: string[],
  options: {
    site: string;
    base?: string;
    trailingSlash?: TrailingSlashPolicy;
    sitemap?: boolean | SitemapOptions;
  },
): string {
  const origin = options.site.replace(/\/+$/, '');
  const base = normalizeBase(options.base);
  const sitemapOpts: SitemapOptions =
    typeof options.sitemap === 'object' && options.sitemap ? options.sitemap : {};
  const exclude = sitemapOpts.exclude ?? [];

  const filtered = Array.from(new Set(routes))
    .filter((r) => !r.startsWith('[') && r !== '/404')
    .filter((r) =>
      exclude.every((pattern) =>
        typeof pattern === 'string' ? r !== pattern : !pattern.test(r),
      ),
    )
    .sort();

  const urls = filtered.map((route) => {
    const canonical = formatCanonicalRoute(route, options.trailingSlash);
    const fullPath = canonical === '/' ? base : `${base.replace(/\/$/, '')}${canonical}`;
    const loc = `${origin}${fullPath}`;
    const extra: string[] = [];
    if (sitemapOpts.changefreq) {
      extra.push(`<changefreq>${escapeXml(sitemapOpts.changefreq)}</changefreq>`);
    }
    if (sitemapOpts.priority !== undefined) {
      extra.push(`<priority>${sitemapOpts.priority}</priority>`);
    }
    return `  <url><loc>${escapeXml(loc)}</loc>${extra.join('')}</url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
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
  },
) {
  const shouldWriteSitemap = Boolean(options.site && options.sitemap !== false);
  if (shouldWriteSitemap && options.site) {
    const xml = generateSitemapXml(routes, {
      site: options.site,
      base: options.base,
      trailingSlash: options.trailingSlash,
      sitemap: options.sitemap,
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
