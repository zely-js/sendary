import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { localizePath } from '@sendary/i18n/shared';
import type { Plugin, ResolvedConfig } from 'vite';

import type { ResolvedDocsConfig } from '../config/types';
import { listBlogPosts } from '../server/blog-data';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function addUrl(
  lines: string[],
  url: string,
  alternates?: Array<{ hreflang: string; href: string }>,
): void {
  if (!alternates || alternates.length <= 1) {
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(url)}</loc>`);
    lines.push('  </url>');
    return;
  }

  lines.push('  <url>');
  lines.push(`    <loc>${escapeXml(url)}</loc>`);
  for (const alt of alternates) {
    lines.push(
      `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`,
    );
  }
  lines.push('  </url>');
}

export async function buildSitemapAndLlms(config: ResolvedDocsConfig): Promise<{
  sitemap: string;
  llms: string;
}> {
  const baseUrl = config.url.replace(/\/$/, '');
  const i18n = config.i18n;
  const routing = i18n
    ? {
        defaultLocale: i18n.defaultLocale,
        locales: i18n.localeKeys,
        prefixDefaultLocale: i18n.prefixDefaultLocale,
      }
    : null;
  const useHreflang = Boolean(i18n && i18n.localeKeys.length > 1);

  const sitemap: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    useHreflang
      ? '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
      : '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  const emitSitemapRoute = (relUrl: string) => {
    if (!config.sitemap || !baseUrl) return;
    if (!routing || !i18n || !useHreflang) {
      addUrl(sitemap, `${baseUrl}${relUrl}`);
      return;
    }

    const alternates = i18n.localeKeys.map((loc) => ({
      hreflang: i18n.locales[loc].lang,
      href: `${baseUrl}${localizePath(relUrl, loc, routing)}`,
    }));
    const defaultHref = `${baseUrl}${localizePath(relUrl, i18n.defaultLocale, routing)}`;
    const withDefault = [...alternates, { hreflang: 'x-default', href: defaultHref }];

    for (const loc of i18n.localeKeys) {
      const locHref = `${baseUrl}${localizePath(relUrl, loc, routing)}`;
      addUrl(sitemap, locHref, withDefault);
    }
  };

  emitSitemapRoute('/');

  const llms: string[] = [
    `# ${config.name}`,
    '',
    ...(config.description ? [`> ${config.description}`, ''] : []),
    `The following documents provide detailed information about ${config.name} and its APIs.`,
    '',
  ];

  for (const section of config.sections) {
    const directory = section.title.toLowerCase();

    llms.push(`## ${section.label}`);
    llms.push('');

    for (const cat of section.category) {
      for (const post of cat.posts) {
        const relUrl = `/${directory}/${post.slug}`;
        const defaultRel = routing
          ? localizePath(relUrl, routing.defaultLocale, routing)
          : relUrl;
        const absUrl = baseUrl ? `${baseUrl}${defaultRel}` : defaultRel;

        emitSitemapRoute(relUrl);

        llms.push(
          `- [${post.title}](${absUrl}): ${cat.name} documentation for ${post.title}.`,
        );
      }
    }

    llms.push('');
  }

  if (config.blog.enabled) {
    llms.push('## blog');
    llms.push('');

    const blogIndexRel = routing
      ? localizePath('/blog', routing.defaultLocale, routing)
      : '/blog';
    const blogIndexUrl = baseUrl ? `${baseUrl}${blogIndexRel}` : blogIndexRel;
    emitSitemapRoute('/blog');
    llms.push(
      `- [${config.blog.title}](${blogIndexUrl})${
        config.blog.description ? `: ${config.blog.description}` : ''
      }`,
    );

    const blogPosts = await listBlogPosts(config);
    for (const post of blogPosts) {
      const relUrl = `/blog/${post.slug}`;
      const defaultRel = routing
        ? localizePath(relUrl, routing.defaultLocale, routing)
        : relUrl;
      const blogUrl = baseUrl ? `${baseUrl}${defaultRel}` : defaultRel;
      emitSitemapRoute(relUrl);
      llms.push(
        `- [${post.title}](${blogUrl})${post.description ? `: ${post.description}` : ''}`,
      );
    }
  }

  if (config.examples.length > 0) {
    llms.push('');
    llms.push('## examples');
    llms.push('');
    llms.push(...config.examples);
  }

  sitemap.push('</urlset>');

  return {
    sitemap: sitemap.join('\n'),
    llms: llms.join('\n').trim() + '\n',
  };
}

export function createSitemapAndLlmsPlugin(getConfig: () => ResolvedDocsConfig): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';

  return {
    name: 'sendary-docs:sitemap-llms',
    apply: 'build',

    configResolved(resolved: ResolvedConfig) {
      rootDir = resolved.root;
      outDir = resolved.build.outDir || 'dist';
    },

    async closeBundle() {
      const cfg = getConfig();
      if (!cfg.sitemap && !cfg.llms) return;

      const outputDir = path.resolve(rootDir, outDir);
      mkdirSync(outputDir, { recursive: true });
      const { sitemap, llms } = await buildSitemapAndLlms(cfg);

      if (cfg.sitemap && cfg.url) {
        writeFileSync(path.join(outputDir, 'sitemap.xml'), sitemap, 'utf-8');
      }
      if (cfg.llms) {
        writeFileSync(path.join(outputDir, 'llms.txt'), llms, 'utf-8');
      }
    },
  };
}
