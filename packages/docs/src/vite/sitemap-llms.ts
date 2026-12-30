import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

import type { ResolvedDocsConfig } from '../config/types';
import { listBlogPosts } from '../server/blog-data';

function addUrl(lines: string[], url: string): void {
  lines.push('  <url>');
  lines.push(`    <loc>${url}</loc>`);
  lines.push('  </url>');
}

export async function buildSitemapAndLlms(config: ResolvedDocsConfig): Promise<{
  sitemap: string;
  llms: string;
}> {
  const baseUrl = config.url.replace(/\/$/, '');

  const sitemap: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  const llms: string[] = [
    `# ${config.name}`,
    '',
    ...(config.description ? [`> ${config.description}`, ''] : []),
    `The following documents provide detailed information about ${config.name} and its APIs.`,
    '',
  ];

  for (const section of config.sections) {
    const directory = section.directory;

    llms.push(`## ${section.title}`);
    llms.push('');

    for (const cat of section.category) {
      for (const post of cat.posts) {
        const relUrl = `/${directory}/${post.slug}`;
        const absUrl = baseUrl ? `${baseUrl}${relUrl}` : relUrl;

        if (config.sitemap && baseUrl) {
          addUrl(sitemap, absUrl);
        }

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

    const blogIndexUrl = baseUrl ? `${baseUrl}/blog` : '/blog';
    if (config.sitemap && baseUrl) {
      addUrl(sitemap, blogIndexUrl);
    }
    llms.push(
      `- [${config.blog.title}](${blogIndexUrl})${
        config.blog.description ? `: ${config.blog.description}` : ''
      }`,
    );

    const blogPosts = await listBlogPosts(config);
    for (const post of blogPosts) {
      const blogUrl = baseUrl ? `${baseUrl}/blog/${post.slug}` : `/blog/${post.slug}`;
      if (config.sitemap && baseUrl) {
        addUrl(sitemap, blogUrl);
      }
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
