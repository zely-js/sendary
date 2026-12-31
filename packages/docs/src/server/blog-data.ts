import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative } from 'node:path';

import { parseFrontmatter } from 'sendary/content';

import { getLocalizedDocsConfig } from '../config/resolve';
import { getRuntimeConfig } from '../config/runtime';
import type { BlogPost, BlogPostDetail, ResolvedDocsConfig } from '../config/types';
import { compileMdx } from './mdx/compile';

function scanMarkdownFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      scanMarkdownFiles(full, out);
    } else {
      const ext = extname(full).toLowerCase();
      if (ext === '.md' || ext === '.mdx') {
        out.push(full);
      }
    }
  }
  return out;
}

function normalizeTags(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const tags = raw.map((item) => String(item).trim()).filter(Boolean);
    return tags.length > 0 ? tags : undefined;
  }
  if (typeof raw === 'string') {
    const tags = raw
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    return tags.length > 0 ? tags : undefined;
  }
  return undefined;
}

export function sortBlogPosts(posts: BlogPost[]): BlogPost[] {
  return [...posts].sort((a, b) => {
    const aPinned = Boolean(a.pinned);
    const bPinned = Boolean(b.pinned);

    if (aPinned && !bPinned) return -1;
    if (!aPinned && bPinned) return 1;

    if (
      typeof a.position === 'number' &&
      typeof b.position === 'number' &&
      a.position !== b.position
    ) {
      return a.position - b.position;
    }

    if (a.updatedAt && b.updatedAt && a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt);
    }

    return (b.date || '').localeCompare(a.date || '');
  });
}

function readLocalBlogEntries(
  rootDir: string,
  blogDir: string,
): Array<{ post: BlogPost; body: string }> {
  const baseDir = isAbsolute(blogDir) ? blogDir : join(rootDir, blogDir);
  if (!existsSync(baseDir)) return [];

  const files = scanMarkdownFiles(baseDir);
  const entries = files.map((filePath) => {
    const raw = readFileSync(filePath, 'utf-8');
    const { data, body } = parseFrontmatter(raw);
    const rel = relative(baseDir, filePath).replace(/\\/g, '/');
    const fallbackSlug = rel.slice(0, -extname(rel).length).replace(/\/index$/, '');

    const slug = typeof data.slug === 'string' && data.slug ? data.slug : fallbackSlug;
    const title = typeof data.title === 'string' && data.title ? data.title : slug;
    const date = typeof data.date === 'string' ? data.date : '';
    const author =
      typeof data.author === 'string'
        ? { name: data.author }
        : data.author && typeof data.author === 'object' && data.author.name
          ? {
              name: String(data.author.name),
              role: data.author.role ? String(data.author.role) : undefined,
              avatar: data.author.avatar ? String(data.author.avatar) : undefined,
            }
          : undefined;

    const post: BlogPost = {
      slug,
      title,
      description: typeof data.description === 'string' ? data.description : '',
      category: typeof data.category === 'string' ? data.category : undefined,
      date,
      directory: typeof data.directory === 'string' ? data.directory : undefined,
      position: typeof data.position === 'number' ? data.position : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
      tags: normalizeTags(data.tags),
      author,
      readTime: typeof data.readTime === 'string' ? data.readTime : undefined,
      pinned: Boolean(data.pinned),
      featured: Boolean(data.featured),
    };

    return { post, body };
  });

  const sortedPosts = sortBlogPosts(entries.map((e) => e.post));
  const bodyBySlug = new Map(entries.map((e) => [e.post.slug, e.body]));
  return sortedPosts.map((post) => ({ post, body: bodyBySlug.get(post.slug) ?? '' }));
}

function resolveBlogDirForLocale(config: ResolvedDocsConfig, locale?: string): string {
  const localized = getLocalizedDocsConfig(config, locale);
  if (config.i18n && localized.locale !== localized.defaultLocale) {
    const customDir =
      'dir' in localized.blog ? (localized.blog.dir as string | undefined) : undefined;
    if (customDir && customDir !== config.blog.dir) {
      const abs = isAbsolute(customDir) ? customDir : join(config.rootDir, customDir);
      if (existsSync(abs)) return customDir;
    }
    const candidates = [
      join('locales', localized.locale, config.blog.dir),
      join(localized.locale, config.blog.dir),
    ];
    for (const candidate of candidates) {
      if (existsSync(join(config.rootDir, candidate))) {
        return candidate;
      }
    }
  }
  return config.blog.dir;
}

export async function listBlogPosts(
  config: ResolvedDocsConfig = getRuntimeConfig(),
  locale?: string,
): Promise<BlogPost[]> {
  if (!config.blog.enabled) return [];

  if (config.blog.provider) {
    return await config.blog.provider.listPosts();
  }

  const blogDir = resolveBlogDirForLocale(config, locale);
  const entries = readLocalBlogEntries(config.rootDir, blogDir);
  if (
    entries.length === 0 &&
    blogDir !== config.blog.dir &&
    config.i18n?.fallbackToDefault !== false
  ) {
    return readLocalBlogEntries(config.rootDir, config.blog.dir).map((e) => e.post);
  }
  return entries.map((entry) => entry.post);
}

export async function getBlogPostDetail(
  slug: string,
  config: ResolvedDocsConfig = getRuntimeConfig(),
  locale?: string,
): Promise<BlogPostDetail> {
  if (!config.blog.enabled) {
    return { post: null, content: null, previousPost: null, nextPost: null };
  }

  if (config.blog.provider) {
    return await config.blog.provider.getPost(slug);
  }

  const blogDir = resolveBlogDirForLocale(config, locale);
  let entries = readLocalBlogEntries(config.rootDir, blogDir);
  let index = entries.findIndex((entry) => entry.post.slug === slug);

  if (
    index === -1 &&
    blogDir !== config.blog.dir &&
    config.i18n?.fallbackToDefault !== false
  ) {
    entries = readLocalBlogEntries(config.rootDir, config.blog.dir);
    index = entries.findIndex((entry) => entry.post.slug === slug);
  }

  if (index === -1) {
    return { post: null, content: null, previousPost: null, nextPost: null };
  }

  return {
    post: entries[index].post,
    content: entries[index].body,
    previousPost: index > 0 ? entries[index - 1].post : null,
    nextPost: index < entries.length - 1 ? entries[index + 1].post : null,
  };
}

export async function getBlogIndexStaticProps(ctx?: {
  locale?: string;
}): Promise<{ posts: BlogPost[] }> {
  const posts = await listBlogPosts(getRuntimeConfig(), ctx?.locale);
  return { posts };
}

export async function getBlogPostStaticParams(ctx?: {
  locale?: string;
}): Promise<Array<{ slug: string }>> {
  const posts = await listBlogPosts(getRuntimeConfig(), ctx?.locale);
  return posts.map((post) => ({ slug: post.slug }));
}

export async function getBlogPostStaticProps({
  params,
  locale,
}: {
  params: { slug: string };
  locale?: string;
}): Promise<{
  raw: string;
  compiled: string;
  target: BlogPost | null;
  previousPost: BlogPost | null;
  nextPost: BlogPost | null;
}> {
  const slug = decodeURIComponent(params.slug || '');
  const { post, content, previousPost, nextPost } = await getBlogPostDetail(
    slug,
    getRuntimeConfig(),
    locale,
  );
  const raw = content ?? `# ${post?.title || slug}\n\nContent not found.`;
  const compiled = await compileMdx(raw);

  return { raw, target: post, compiled, previousPost, nextPost };
}
