import type {
  NormalizedDocsCategory,
  NormalizedDocsPost,
  NormalizedDocsSection,
} from './types';

export function capitalizeFirstLetter(value: string): string {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function slugifyHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]/g, '');
}

export function formatDate(value: string): string {
  return value.replace(/-/g, '.');
}

export function normalizeCategoryName(name: string): string {
  return name.toLowerCase().replace(/ /g, '-');
}

export function findSectionByPath(
  sections: NormalizedDocsSection[],
  path: string,
): NormalizedDocsSection | undefined {
  return sections.find(({ title }) => title.toLowerCase() === path.toLowerCase());
}

export function findSectionByTitle(
  sections: NormalizedDocsSection[],
  title: string,
): NormalizedDocsSection | undefined {
  return sections.find((section) => section.title === title);
}

export function getPostsInSection(section: NormalizedDocsSection): NormalizedDocsPost[] {
  return section.category.flatMap((category) => category.posts);
}

export function findPostInSection(
  section: NormalizedDocsSection,
  slug: string,
): { post?: NormalizedDocsPost; category?: NormalizedDocsCategory } {
  let post: NormalizedDocsPost | undefined;
  let category: NormalizedDocsCategory | undefined;

  for (const currentCategory of section.category) {
    for (const currentPost of currentCategory.posts) {
      if (currentPost.slug === slug) {
        post = currentPost;
        category = currentCategory;
      }
    }
  }

  return { post, category };
}
