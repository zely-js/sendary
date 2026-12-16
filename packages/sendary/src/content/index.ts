import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative } from 'node:path';

import { scanDirectory } from '~/utils/fs';

export interface FrontmatterResult {
  data: Record<string, any>;
  body: string;
}

export type SchemaValidator<T> =
  | ((raw: Record<string, any>) => T)
  | { parse: (raw: Record<string, any>) => T };

export interface CollectionConfig<T = Record<string, any>> {
  /**
   * Collection name (defaults to directory under `<cwd>/content/<name>`).
   */
  name: string;
  /**
   * Custom directory path (relative to cwd or absolute). Defaults to `content/<name>`.
   */
  dir?: string;
  /**
   * File extensions to include.
   * @default ['.md', '.mdx']
   */
  extensions?: string[];
  /**
   * Optional schema validator (function or Zod-compatible `{ parse }` object).
   */
  schema?: SchemaValidator<T>;
}

export interface ContentCollection<T = Record<string, any>> {
  readonly __sendary_collection: true;
  readonly name: string;
  readonly dir: string;
  readonly extensions: string[];
  readonly schema?: SchemaValidator<T>;
}

export interface ContentEntry<T = Record<string, any>> {
  id: string;
  slug: string;
  filePath: string;
  data: T;
  body: string;
  html: string;
}

function parseScalar(raw: string): any {
  const value = raw.trim();
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  return value;
}

/**
 * Parses YAML-style `---` frontmatter blocks from Markdown/MDX files.
 */
export function parseFrontmatter(source: string): FrontmatterResult {
  const normalized = source.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { data: {}, body: normalized };
  }

  const endIndex = normalized.indexOf('\n---', 4);
  if (endIndex === -1) {
    return { data: {}, body: normalized };
  }

  const rawFrontmatter = normalized.slice(4, endIndex);
  const body = normalized.slice(endIndex + 4).replace(/^\n+/, '');
  const data: Record<string, any> = {};

  let currentArrayKey: string | null = null;
  for (const line of rawFrontmatter.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentArrayKey) {
      if (!Array.isArray(data[currentArrayKey])) {
        data[currentArrayKey] = [];
      }
      data[currentArrayKey].push(parseScalar(listMatch[1]));
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      const [, key, rawVal] = kvMatch;
      if (rawVal.trim() === '') {
        data[key] = [];
        currentArrayKey = key;
      } else {
        data[key] = parseScalar(rawVal);
        currentArrayKey = null;
      }
    }
  }

  return { data, body };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

/**
 * Lightweight zero-dependency Markdown-to-HTML renderer for content entries.
 */
export function renderMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inCodeBlock = false;
  let codeLang = '';
  let codeLines: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      if (inCodeBlock) {
        const cls = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : '';
        html.push(`<pre><code${cls}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCodeBlock = false;
        codeLang = '';
        codeLines = [];
      } else {
        closeList();
        inCodeBlock = true;
        codeLang = fence[1] || '';
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      closeList();
      html.push('<hr />');
      continue;
    }

    const quote = trimmed.match(/^>\s?(.*)$/);
    if (quote) {
      closeList();
      html.push(`<blockquote><p>${renderInline(quote[1])}</p></blockquote>`);
      continue;
    }

    const listItem = trimmed.match(/^[-*+]\s+(.*)$/);
    if (listItem) {
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${renderInline(listItem[1])}</li>`);
      continue;
    }

    closeList();
    html.push(`<p>${renderInline(trimmed)}</p>`);
  }

  closeList();
  return html.join('\n');
}

/**
 * Defines a typed Markdown/MDX content collection.
 */
export function defineCollection<T = Record<string, any>>(
  config: CollectionConfig<T>,
): ContentCollection<T> {
  return {
    __sendary_collection: true,
    name: config.name,
    dir: config.dir ?? join('content', config.name),
    extensions: config.extensions ?? ['.md', '.mdx'],
    schema: config.schema,
  };
}

function resolveCollection<T>(
  collectionOrName: ContentCollection<T> | string,
): ContentCollection<T> {
  if (typeof collectionOrName === 'string') {
    return defineCollection<T>({ name: collectionOrName });
  }
  return collectionOrName;
}

function validateData<T>(raw: Record<string, any>, schema?: SchemaValidator<T>): T {
  if (!schema) return raw as T;
  if (typeof schema === 'function') return schema(raw);
  return schema.parse(raw);
}

function fileToSlug(baseDir: string, filePath: string): { id: string; slug: string } {
  const id = relative(baseDir, filePath).replace(/\\/g, '/');
  const withoutExt = id.slice(0, -extname(id).length);
  const slug = withoutExt.replace(/\/index$/, '') || 'index';
  return { id, slug };
}

/**
 * Loads all Markdown/MDX entries from a content collection.
 */
export function getCollection<T = Record<string, any>>(
  collectionOrName: ContentCollection<T> | string,
  options?: {
    cwd?: string;
    filter?: (entry: ContentEntry<T>) => boolean;
    sort?: (a: ContentEntry<T>, b: ContentEntry<T>) => number;
  },
): ContentEntry<T>[] {
  const collection = resolveCollection(collectionOrName);
  const cwd = options?.cwd ?? process.cwd();
  const baseDir = isAbsolute(collection.dir) ? collection.dir : join(cwd, collection.dir);

  if (!existsSync(baseDir)) {
    return [];
  }

  const extSet = new Set(collection.extensions.map((e) => e.toLowerCase()));
  const files = scanDirectory(baseDir).filter((file) =>
    extSet.has(extname(file).toLowerCase()),
  );

  let entries: ContentEntry<T>[] = files.map((filePath) => {
    const raw = readFileSync(filePath, 'utf-8');
    const { data, body } = parseFrontmatter(raw);
    const validated = validateData(data, collection.schema);
    const { id, slug } = fileToSlug(baseDir, filePath);

    return {
      id,
      slug,
      filePath,
      data: validated,
      body,
      html: renderMarkdownToHtml(body),
    };
  });

  if (options?.filter) {
    entries = entries.filter(options.filter);
  }
  if (options?.sort) {
    entries = entries.sort(options.sort);
  }

  return entries;
}

/**
 * Loads a single content entry by slug from a collection.
 */
export function getEntry<T = Record<string, any>>(
  collectionOrName: ContentCollection<T> | string,
  slug: string,
  options?: { cwd?: string },
): ContentEntry<T> | null {
  const normalizedSlug = slug.replace(/^\/+|\/+$/g, '');
  const entries = getCollection(collectionOrName, { cwd: options?.cwd });
  return entries.find((entry) => entry.slug === normalizedSlug) ?? null;
}
