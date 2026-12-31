import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { localizePath } from '@sendary/i18n/shared';
import type { Plugin, ResolvedConfig } from 'vite';

import { slugifyHeading } from '../config/docs-helpers';
import { getLocalizedDocsConfig } from '../config/resolve';
import type { ResolvedDocsConfig } from '../config/types';
import { resolveDocMarkdownSource } from '../server/docs-data';
import {
  FIELD_BODY,
  FIELD_HEADING,
  FIELD_META,
  FIELD_TITLE,
  SEARCH_INDEX_VERSION,
  getSearchIndexFilename,
  getSearchIndexPath,
  packPosting,
  tokenize,
  type SearchDocument,
  type SearchIndexPayload,
  type SearchSection,
} from '../client/lib/search-shared';

interface RawSection {
  heading: string;
  anchor: string;
  lines: string[];
}

const MAX_EXCERPT_LENGTH = 180;

const BODY_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'was',
  'were',
  'been',
  'have',
  'has',
  'had',
  'not',
  'but',
  'you',
  'your',
  'can',
  'will',
  'into',
  'its',
  'also',
  'then',
  'than',
  'when',
  'only',
  'each',
  'both',
  'more',
  'most',
  'such',
  'some',
  'very',
  'just',
  'does',
  'did',
]);

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSectionText(lines: string[]): {
  prose: string;
  searchableText: string;
} {
  const proseParts: string[] = [];
  const codeParts: string[] = [];
  let inCodeFence = false;
  let fenceMarker = '';

  for (const line of lines) {
    const trimmed = line.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);

    if (fenceMatch) {
      if (!inCodeFence) {
        inCodeFence = true;
        fenceMarker = fenceMatch[1][0];
      } else if (trimmed.startsWith(fenceMarker.repeat(3))) {
        inCodeFence = false;
        fenceMarker = '';
      }
      continue;
    }

    if (inCodeFence) {
      codeParts.push(trimmed);
      continue;
    }

    if (/^(import|export)\s+/.test(trimmed)) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;

    const cleaned = trimmed
      .replace(/^[ \t]*>+[ \t]*/g, '')
      .replace(/^[ \t]*[-*+][ \t]+/g, '')
      .replace(/^[ \t]*\d+\.[ \t]+/g, '')
      .replace(/\|/g, ' ');

    const plain = stripInlineMarkdown(cleaned);
    if (plain) proseParts.push(plain);
  }

  const prose = proseParts.join(' ').replace(/\s+/g, ' ').trim();
  const code = codeParts.join(' ').replace(/\s+/g, ' ').trim();
  const searchableText = code ? `${prose} ${code}` : prose;

  return { prose, searchableText };
}

function truncateExcerpt(text: string, maxLength = MAX_EXCERPT_LENGTH): string {
  if (text.length <= maxLength) return text;
  const sliced = text.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > maxLength * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trimEnd()}…`;
}

function splitIntoSections(source: string): RawSection[] {
  const withoutFrontmatter = source.replace(/^---[\s\S]*?---\s*/m, '');
  const lines = withoutFrontmatter.split(/\r?\n/);

  const sections: RawSection[] = [
    {
      heading: '',
      anchor: '',
      lines: [],
    },
  ];

  let inCodeFence = false;
  let fenceMarker = '';

  for (const line of lines) {
    const trimmed = line.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);

    if (fenceMatch) {
      if (!inCodeFence) {
        inCodeFence = true;
        fenceMarker = fenceMatch[1][0];
      } else if (trimmed.startsWith(fenceMarker.repeat(3))) {
        inCodeFence = false;
        fenceMarker = '';
      }
      sections[sections.length - 1].lines.push(line);
      continue;
    }

    if (!inCodeFence) {
      const headingMatch = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
      if (headingMatch) {
        const depth = headingMatch[1].length;
        const headingText = stripInlineMarkdown(headingMatch[2]);

        if (depth === 1) {
          continue;
        }

        if (headingText) {
          sections.push({
            heading: headingText,
            anchor: slugifyHeading(headingText),
            lines: [],
          });
          continue;
        }
      }
    }

    sections[sections.length - 1].lines.push(line);
  }

  return sections;
}

function addTokensToSection(
  termMap: Map<string, { tf: number; mask: number }>,
  tokens: string[],
  fieldMask: number,
): void {
  for (const token of tokens) {
    const existing = termMap.get(token);
    if (existing) {
      existing.tf += 1;
      existing.mask |= fieldMask;
    } else {
      termMap.set(token, { tf: 1, mask: fieldMask });
    }
  }
}

export function buildSearchIndexPayload(
  config: ResolvedDocsConfig,
  locale?: string,
): SearchIndexPayload {
  const localized = getLocalizedDocsConfig(config, locale);
  const routing = config.i18n
    ? {
        defaultLocale: config.i18n.defaultLocale,
        locales: config.i18n.localeKeys,
        prefixDefaultLocale: config.i18n.prefixDefaultLocale,
      }
    : null;

  const documents: SearchDocument[] = [];
  const sections: SearchSection[] = [];
  const inverted = new Map<string, number[]>();

  let docOrder = 0;
  let totalSectionLength = 0;

  for (const sectionConfig of localized.sections) {
    const routeSection = sectionConfig.title.toLowerCase();
    const sectionLabel = sectionConfig.label;

    for (const category of sectionConfig.category) {
      for (const post of category.posts) {
        const docId = documents.length;
        const baseHref = `/${routeSection}/${post.slug}`;
        const href = routing
          ? localizePath(baseHref, localized.locale, routing)
          : baseHref;

        const doc: SearchDocument = {
          id: docId,
          title: post.title,
          href,
          section: sectionConfig.title,
          sectionLabel,
          category: category.name,
          order: docOrder++,
        };
        documents.push(doc);

        const raw =
          resolveDocMarkdownSource(
            config,
            sectionConfig,
            category,
            post.slug,
            localized.locale,
          ).raw ?? '';
        const rawSections = splitIntoSections(raw);
        const titleTokens = tokenize(post.title);
        const metaTokens = tokenize(`${sectionLabel} ${category.name}`);

        const preparedSections = rawSections.map((rawSection) => ({
          rawSection,
          ...extractSectionText(rawSection.lines),
        }));

        const fallbackIntroProse =
          preparedSections.find((item) => item.prose.length > 0)?.prose ?? '';

        for (let i = 0; i < preparedSections.length; i++) {
          const { rawSection, prose, searchableText } = preparedSections[i];

          if (i > 0 && !rawSection.heading && !searchableText) {
            continue;
          }

          const headingTokens = rawSection.heading ? tokenize(rawSection.heading) : [];
          const bodyTokens = searchableText
            ? tokenize(searchableText).filter((t) => !BODY_STOP_WORDS.has(t))
            : [];

          const sectionId = sections.length;
          const length = Math.max(
            1,
            (i === 0 ? titleTokens.length : 0) + headingTokens.length + bodyTokens.length,
          );
          totalSectionLength += length;

          sections.push({
            docId,
            heading: rawSection.heading,
            anchor: rawSection.anchor,
            excerpt: truncateExcerpt(i === 0 && !prose ? fallbackIntroProse : prose),
            length,
          });

          const termMap = new Map<string, { tf: number; mask: number }>();
          if (i === 0) {
            addTokensToSection(termMap, titleTokens, FIELD_TITLE);
            addTokensToSection(termMap, metaTokens, FIELD_META);
          }
          addTokensToSection(termMap, headingTokens, FIELD_HEADING);
          addTokensToSection(termMap, bodyTokens, FIELD_BODY);

          for (const [token, info] of termMap) {
            let postings = inverted.get(token);
            if (!postings) {
              postings = [];
              inverted.set(token, postings);
            }
            postings.push(sectionId, packPosting(info.tf, info.mask));
          }
        }
      }
    }
  }

  const index: Record<string, number[]> = {};
  for (const token of Array.from(inverted.keys()).sort()) {
    index[token] = inverted.get(token)!;
  }

  const avgSectionLength =
    sections.length > 0
      ? Math.round((totalSectionLength / sections.length) * 100) / 100
      : 1;

  return {
    version: SEARCH_INDEX_VERSION,
    documents,
    sections,
    avgSectionLength,
    index,
  };
}

export function createSearchIndexPlugin(
  getConfig: () => ResolvedDocsConfig,
  configDeps: () => string[],
): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';
  const cachedByLocale = new Map<string, string>();

  const getSerializedIndex = (locale?: string): string => {
    const cfg = getConfig();
    const key = locale ?? cfg.i18n?.defaultLocale ?? '__default__';
    let cached = cachedByLocale.get(key);
    if (!cached) {
      cached = JSON.stringify(buildSearchIndexPayload(cfg, locale));
      cachedByLocale.set(key, cached);
    }
    return cached;
  };

  return {
    name: 'sendary-docs:search-index',

    configResolved(resolved: ResolvedConfig) {
      rootDir = resolved.root;
      outDir = resolved.build.outDir || 'dist';
    },

    configureServer(server) {
      const invalidateIfDocChanged = (filePath: string) => {
        const normalized = filePath.replace(/\\/g, '/');
        const deps = new Set(
          configDeps().map((d) => path.resolve(rootDir, d).replace(/\\/g, '/')),
        );
        if (
          normalized.endsWith('.md') ||
          normalized.endsWith('.mdx') ||
          deps.has(normalized)
        ) {
          cachedByLocale.clear();
        }
      };

      server.watcher.on('add', invalidateIfDocChanged);
      server.watcher.on('change', invalidateIfDocChanged);
      server.watcher.on('unlink', invalidateIfDocChanged);

      server.middlewares.use((req, res, next) => {
        const cfg = getConfig();
        if (!cfg.search) {
          next();
          return;
        }

        const urlPath = req.url?.split('?')[0];
        const locales = cfg.i18n?.localeKeys ?? [undefined];
        let matchedLocale: string | undefined;
        let isMatch = false;

        for (const loc of locales) {
          if (urlPath === getSearchIndexPath(loc, cfg.i18n?.defaultLocale)) {
            matchedLocale = loc;
            isMatch = true;
            break;
          }
        }

        if (!isMatch) {
          next();
          return;
        }

        const body = getSerializedIndex(matchedLocale);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
      });
    },

    closeBundle() {
      const cfg = getConfig();
      if (!cfg.search) return;

      const outputDir = path.resolve(rootDir, outDir);
      mkdirSync(outputDir, { recursive: true });

      if (cfg.i18n) {
        for (const locale of cfg.i18n.localeKeys) {
          const filename = getSearchIndexFilename(locale, cfg.i18n.defaultLocale);
          const payload = buildSearchIndexPayload(cfg, locale);
          writeFileSync(path.join(outputDir, filename), JSON.stringify(payload), 'utf-8');
        }
        return;
      }

      const payload = buildSearchIndexPayload(cfg);
      writeFileSync(
        path.join(outputDir, 'search-index.json'),
        JSON.stringify(payload),
        'utf-8',
      );
    },
  };
}
