import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { localizePath } from '@sendary/i18n/shared';
import { notFound, redirect } from 'sendary';

import {
  findPostInSection,
  findSectionByPath,
  findSectionByTitle,
  getPostsInSection,
} from '../config/docs-helpers';
import { getLocalizedDocsConfig } from '../config/resolve';
import { getRuntimeConfig } from '../config/runtime';
import type {
  NormalizedDocsCategory,
  NormalizedDocsPost,
  NormalizedDocsSection,
  ResolvedDocsConfig,
} from '../config/types';
import { compileMdx } from './mdx/compile';

export interface DocPageParams {
  slug: string;
  category: string;
}

export interface DocPageData {
  compiled: string;
  posts: NormalizedDocsPost[];
  target: NormalizedDocsPost;
  targetcategory: string | null;
  directory: string;
  isFallback?: boolean;
  locale?: string;
}

function getDocsI18nRouting(config: ResolvedDocsConfig) {
  if (!config.i18n) return null;
  return {
    defaultLocale: config.i18n.defaultLocale,
    locales: config.i18n.localeKeys,
    prefixDefaultLocale: config.i18n.prefixDefaultLocale,
  };
}

export async function getHomeStaticProps(ctx?: {
  locale?: string;
}): Promise<{ compiled: string }> {
  const config = getRuntimeConfig();
  const localized = getLocalizedDocsConfig(config, ctx?.locale);
  const localizedReadme =
    'readme' in localized.home
      ? (localized.home.readme as string | undefined)
      : undefined;
  const readme = localizedReadme ?? config.home.readme;

  if (!readme) {
    return { compiled: '' };
  }

  try {
    let raw: string;

    if (/^https?:\/\//i.test(readme)) {
      const response = await fetch(readme);
      if (!response.ok) {
        throw new Error(`Failed to load README: ${response.status}`);
      }
      raw = await response.text();
    } else {
      const filePath = isAbsolute(readme) ? readme : join(config.rootDir, readme);
      if (!existsSync(filePath)) {
        throw new Error(`README file not found: ${filePath}`);
      }
      raw = readFileSync(filePath, 'utf-8');
    }

    const compiled = await compileMdx(raw);
    return { compiled };
  } catch (error) {
    console.warn(`[@sendary/docs] ${(error as Error).message}`);
    return { compiled: '' };
  }
}

export async function getSectionIndexStaticParams(ctx?: {
  locale?: string;
}): Promise<Array<{ category: string }>> {
  const config = getRuntimeConfig();
  const localized = getLocalizedDocsConfig(config, ctx?.locale);
  return localized.sections.map((section) => ({
    category: section.title,
  }));
}

export async function getSectionIndexStaticProps({
  params,
  locale,
}: {
  params: { category: string };
  locale?: string;
}): Promise<ReturnType<typeof redirect> | ReturnType<typeof notFound>> {
  const config = getRuntimeConfig();
  const localized = getLocalizedDocsConfig(config, locale);
  const section =
    findSectionByTitle(localized.sections, params.category) ??
    findSectionByPath(localized.sections, params.category) ??
    findSectionByTitle(config.sections, params.category) ??
    findSectionByPath(config.sections, params.category);

  if (!section) {
    return notFound();
  }

  const rawDest = `/${section.title.toLowerCase()}/${section.target}`;
  const routing = getDocsI18nRouting(config);
  const destination = routing
    ? localizePath(rawDest, localized.locale, routing)
    : rawDest;

  return redirect(destination);
}

export async function getDocStaticParams(ctx?: {
  locale?: string;
}): Promise<DocPageParams[]> {
  const config = getRuntimeConfig();
  const localized = getLocalizedDocsConfig(config, ctx?.locale);
  return localized.sections.flatMap((section) =>
    section.category.flatMap((category) =>
      category.posts.map((post) => ({
        slug: post.slug,
        category: section.title,
      })),
    ),
  );
}

function readFirstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf-8');
    }
  }
  return null;
}

function buildDocCandidates(
  baseDir: string,
  categoryDirs: string[],
  slug: string,
): string[] {
  const candidates: string[] = [];
  for (const catDir of categoryDirs) {
    candidates.push(join(baseDir, catDir, `${slug}.mdx`));
    candidates.push(join(baseDir, catDir, `${slug}.md`));
  }
  candidates.push(join(baseDir, `${slug}.mdx`));
  candidates.push(join(baseDir, `${slug}.md`));
  return candidates;
}

export function resolveDocMarkdownSource(
  config: ResolvedDocsConfig,
  section: NormalizedDocsSection,
  targetCategory: NormalizedDocsCategory | undefined,
  slug: string,
  locale?: string,
): { raw: string | null; isFallback: boolean } {
  const localized = getLocalizedDocsConfig(config, locale);
  const activeLocale = localized.locale;
  const defaultLocale = localized.defaultLocale;
  const defaultSection = findSectionByTitle(config.sections, section.title) ?? section;
  const defaultDirectory = defaultSection.directory;
  const defaultCategory = findPostInSection(defaultSection, slug).category;

  const categoryDirs = Array.from(
    new Set(
      [
        targetCategory?.dir,
        targetCategory?.name.toLowerCase(),
        defaultCategory?.dir,
        defaultCategory?.name.toLowerCase(),
      ].filter((value): value is string => Boolean(value && value.trim())),
    ),
  );

  if (config.i18n && activeLocale !== defaultLocale) {
    const localizedBaseDirs: string[] = [];
    if (section.directory !== defaultDirectory) {
      localizedBaseDirs.push(join(config.rootDir, section.directory));
    }
    localizedBaseDirs.push(
      join(config.rootDir, 'locales', activeLocale, defaultDirectory),
      join(config.rootDir, activeLocale, defaultDirectory),
      join(config.rootDir, defaultDirectory, activeLocale),
    );

    const uniqueBaseDirs = Array.from(new Set(localizedBaseDirs));
    for (const baseDir of uniqueBaseDirs) {
      const raw = readFirstExisting(buildDocCandidates(baseDir, categoryDirs, slug));
      if (raw !== null) {
        return { raw, isFallback: false };
      }
    }

    if (!config.i18n.fallbackToDefault) {
      return { raw: null, isFallback: false };
    }

    const fallbackRaw = readFirstExisting(
      buildDocCandidates(join(config.rootDir, defaultDirectory), categoryDirs, slug),
    );
    return { raw: fallbackRaw, isFallback: fallbackRaw !== null };
  }

  const defaultRaw = readFirstExisting(
    buildDocCandidates(join(config.rootDir, section.directory), categoryDirs, slug),
  );
  return { raw: defaultRaw, isFallback: false };
}

export async function getDocStaticProps({
  params,
  locale,
}: {
  params: DocPageParams;
  locale?: string;
}): Promise<DocPageData | ReturnType<typeof notFound>> {
  const config = getRuntimeConfig();
  const localized = getLocalizedDocsConfig(config, locale);
  const section =
    findSectionByTitle(localized.sections, params.category) ??
    findSectionByTitle(config.sections, params.category);

  if (!section) {
    return notFound();
  }

  const posts = getPostsInSection(section);
  const { post: target, category: targetCategory } = findPostInSection(
    section,
    params.slug,
  );

  if (!target) {
    return notFound();
  }

  const directory = section.title.toLowerCase();
  const resolved = resolveDocMarkdownSource(
    config,
    section,
    targetCategory,
    target.slug,
    localized.locale,
  );
  const raw =
    resolved.raw ?? `# ${target.title || target.slug}\n\nDocument content not found.`;

  const compiled = await compileMdx(raw);

  return {
    compiled,
    posts,
    target,
    targetcategory: targetCategory?.name ?? null,
    directory,
    isFallback: resolved.isFallback,
    locale: localized.locale,
  };
}
