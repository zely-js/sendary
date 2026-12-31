import type {
  ClientDocsConfig,
  DocsCategoryConfig,
  DocsConfig,
  DocsPostEntry,
  DocsSectionConfig,
  NormalizedDocsCategory,
  NormalizedDocsPost,
  NormalizedDocsSection,
  ResolvedBlogConfig,
  ResolvedDocsConfig,
} from './types';

export function defineConfig(config: DocsConfig): DocsConfig {
  return config;
}

export function normalizePostEntry(entry: DocsPostEntry): NormalizedDocsPost {
  if ('slug' in entry && typeof entry.slug === 'string' && 'title' in entry) {
    return { slug: entry.slug, title: entry.title };
  }
  const keys = Object.keys(entry);
  const slug = keys[0] ?? '';
  const value = (entry as Record<string, string>)[slug];
  return { slug, title: typeof value === 'string' ? value : slug };
}

function normalizeCategory(cat: DocsCategoryConfig): NormalizedDocsCategory {
  return {
    name: cat.name,
    hidden: cat.hidden,
    posts: (cat.posts ?? []).map(normalizePostEntry),
  };
}

function normalizeSection(section: DocsSectionConfig): NormalizedDocsSection {
  const categories = section.categories ?? section.category ?? [];
  const isChangelog = section.title.toLowerCase() === 'changelog';
  const label =
    section.label ||
    (section.title ? section.title.charAt(0).toUpperCase() + section.title.slice(1) : '');
  return {
    title: section.title,
    label,
    icon: section.icon,
    directory: section.directory || section.title.toLowerCase(),
    target: section.target,
    category: categories.map(normalizeCategory),
    showInSwitcher: section.showInSwitcher ?? !isChangelog,
  };
}

function resolveBlogConfig(blog: DocsConfig['blog']): ResolvedBlogConfig {
  if (!blog) {
    return {
      enabled: false,
      dir: 'blog',
      title: 'Blog',
      description: '',
      searchPlaceholder: 'Filter posts...',
    };
  }
  if (blog === true) {
    return {
      enabled: true,
      dir: 'blog',
      title: 'Blog',
      description: '',
      searchPlaceholder: 'Filter posts...',
    };
  }
  return {
    enabled: blog.enabled ?? true,
    dir: blog.dir ?? 'blog',
    title: blog.title ?? 'Blog',
    description: blog.description ?? '',
    searchPlaceholder: blog.searchPlaceholder ?? 'Filter posts...',
    defaultAuthor: blog.defaultAuthor,
    provider: blog.provider,
  };
}

export function resolveDocsConfig(
  userConfig: DocsConfig,
  rootDir: string = process.cwd(),
): ResolvedDocsConfig {
  const name = userConfig.name;
  const description = userConfig.description ?? '';
  const url = (userConfig.url ?? '').replace(/\/$/, '');
  const sections = (userConfig.sections ?? []).map(normalizeSection);
  const blog = resolveBlogConfig(userConfig.blog);

  const defaultNav = sections
    .filter((s) => s.showInSwitcher)
    .map((s) => ({
      type: 'link' as const,
      title: s.label,
      href: `/${s.title.toLowerCase()}/${s.target}`,
    }));

  return {
    rootDir,
    name,
    badge: userConfig.badge,
    description,
    url,
    lang: userConfig.lang ?? 'en',
    github: userConfig.github,
    changelog: userConfig.changelog,
    title: {
      default: userConfig.title?.default ?? name,
      template: userConfig.title?.template ?? `%s - ${name}`,
    },
    head: userConfig.head ?? [],
    home: {
      heading: userConfig.home?.heading ?? name,
      description: userConfig.home?.description ?? description,
      badge: userConfig.home?.badge,
      command: userConfig.home?.command,
      readme: userConfig.home?.readme,
      actions: userConfig.home?.actions ?? [],
    },
    nav: userConfig.nav ?? defaultNav,
    sections,
    blog,
    examples: userConfig.examples ?? [],
    search: userConfig.search ?? true,
    sitemap: userConfig.sitemap ?? Boolean(url),
    llms: userConfig.llms ?? true,
    mdx: {
      codeTheme: userConfig.mdx?.codeTheme ?? {
        dark: 'material-theme-palenight',
        light: 'github-light',
      },
      remarkPlugins: userConfig.mdx?.remarkPlugins ?? [],
      rehypePlugins: userConfig.mdx?.rehypePlugins ?? [],
      components: userConfig.mdx?.components,
    },
    theme: {
      defaultMode: userConfig.theme?.defaultMode ?? 'dark',
      styles: userConfig.theme?.styles ?? [],
      layoutSlot: userConfig.theme?.layoutSlot,
    },
    sendary: userConfig.sendary,
    vite: userConfig.vite,
  };
}

export function serializeClientConfig(resolved: ResolvedDocsConfig): ClientDocsConfig {
  return {
    name: resolved.name,
    badge: resolved.badge,
    description: resolved.description,
    url: resolved.url,
    github: resolved.github,
    changelog: resolved.changelog,
    title: resolved.title,
    home: {
      heading: resolved.home.heading,
      description: resolved.home.description,
      badge: resolved.home.badge,
      command: resolved.home.command,
      actions: resolved.home.actions ?? [],
    },
    nav: resolved.nav,
    sections: resolved.sections,
    blog: {
      enabled: resolved.blog.enabled,
      title: resolved.blog.title,
      description: resolved.blog.description,
      searchPlaceholder: resolved.blog.searchPlaceholder,
      defaultAuthor: resolved.blog.defaultAuthor,
    },
    search: resolved.search,
    theme: {
      defaultMode: resolved.theme.defaultMode,
    },
  };
}
