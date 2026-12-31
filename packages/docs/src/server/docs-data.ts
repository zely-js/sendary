import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { notFound, redirect } from 'sendary';

import {
  findPostInSection,
  findSectionByPath,
  findSectionByTitle,
  getPostsInSection,
} from '../config/docs-helpers';
import { getRuntimeConfig } from '../config/runtime';
import type { NormalizedDocsPost } from '../config/types';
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
}

export async function getHomeStaticProps(): Promise<{ compiled: string }> {
  const config = getRuntimeConfig();
  const readme = config.home.readme;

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

export async function getSectionIndexStaticParams(): Promise<
  Array<{ category: string }>
> {
  const config = getRuntimeConfig();
  return config.sections.map((section) => ({
    category: section.title,
  }));
}

export async function getSectionIndexStaticProps({
  params,
}: {
  params: { category: string };
}): Promise<ReturnType<typeof redirect> | ReturnType<typeof notFound>> {
  const config = getRuntimeConfig();
  const section =
    findSectionByTitle(config.sections, params.category) ??
    findSectionByPath(config.sections, params.category);

  if (!section) {
    return notFound();
  }

  return redirect(`/${section.directory}/${section.target}`);
}

export async function getDocStaticParams(): Promise<DocPageParams[]> {
  const config = getRuntimeConfig();
  return config.sections.flatMap((section) =>
    section.category.flatMap((category) =>
      category.posts.map((post) => ({
        slug: post.slug,
        category: section.title,
      })),
    ),
  );
}

function readDocSource(
  rootDir: string,
  directory: string,
  categoryName: string,
  slug: string,
): string | null {
  const candidates = [
    join(rootDir, directory, categoryName.toLowerCase(), `${slug}.mdx`),
    join(rootDir, directory, categoryName.toLowerCase(), `${slug}.md`),
    join(rootDir, directory, `${slug}.mdx`),
    join(rootDir, directory, `${slug}.md`),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf-8');
    }
  }

  return null;
}

export async function getDocStaticProps({
  params,
}: {
  params: DocPageParams;
}): Promise<DocPageData | ReturnType<typeof notFound>> {
  const config = getRuntimeConfig();
  const section = findSectionByTitle(config.sections, params.category);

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

  const directory = section.directory;
  const raw =
    readDocSource(config.rootDir, directory, targetCategory?.name ?? '', target.slug) ??
    `# ${target.title || target.slug}\n\nDocument content not found.`;

  const compiled = await compileMdx(raw);

  return {
    compiled,
    posts,
    target,
    targetcategory: targetCategory?.name ?? null,
    directory,
  };
}
