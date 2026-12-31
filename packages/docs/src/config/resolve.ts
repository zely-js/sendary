import type {
  ClientDocsConfig,
  ClientDocsI18nConfig,
  ClientDocsLocaleConfig,
  DocsCategoryConfig,
  DocsConfig,
  DocsI18nConfig,
  DocsPostEntry,
  DocsSectionConfig,
  DocsUiMessages,
  NormalizedDocsCategory,
  NormalizedDocsPost,
  NormalizedDocsSection,
  ResolvedBlogConfig,
  ResolvedDocsConfig,
  ResolvedDocsI18nConfig,
  ResolvedDocsLocaleConfig,
} from './types';

export const DEFAULT_UI_MESSAGES: DocsUiMessages = {
  searchDocs: 'Search docs...',
  searchPlaceholder: 'Search documentation...',
  searchEmpty: 'No documentation found for',
  searchEmptyHint: 'Try a different keyword.',
  searchLoading: 'Loading search index…',
  searchError: 'Unable to load the search index.',
  searchRetry: 'Try again',
  searchNavigate: 'Navigate',
  searchOpen: 'Open',
  searchClose: 'Close',
  searchLabel: 'Search documentation',
  clearSearch: 'Clear search',
  menu: 'Menu',
  onThisPage: 'On this page',
  navigation: 'Navigation',
  closeMenu: 'Close menu',
  noHeadings: 'No headings',
  noHeadingsMobile: 'No headings on this page',
  feedbackOnGithub: 'Feedback on GitHub',
  appearance: 'Appearance',
  toggleTheme: 'Toggle Theme',
  switchToLight: 'Switch to light theme',
  switchToDark: 'Switch to dark theme',
  githubRepo: 'GitHub Repository',
  language: 'Language',
  previous: 'Previous',
  next: 'Next',
  blogAll: 'All',
  blogNotFound: 'Post not found',
  blogNoPosts: 'No posts found',
  blogResetFilters: 'Reset filters',
  blogShowing: 'Showing {count} of {total}',
  blogIn: 'in',
  blogMatching: 'matching',
  blogPinned: 'Pinned',
  blogFilterPlaceholder: 'Filter posts...',
};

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
    dir: cat.dir,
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

function resolveI18n(
  i18n: DocsI18nConfig | undefined,
  baseLang: string,
): ResolvedDocsI18nConfig | undefined {
  if (!i18n || !i18n.locales) return undefined;
  const keys = Object.keys(i18n.locales);
  if (keys.length === 0) return undefined;

  const defaultLocale = i18n.locales[i18n.defaultLocale] ? i18n.defaultLocale : keys[0];
  const localeKeys = Array.from(new Set([defaultLocale, ...keys]));
  const locales: Record<string, ResolvedDocsLocaleConfig> = {};

  for (const key of localeKeys) {
    const raw = i18n.locales[key];
    locales[key] = {
      locale: key,
      label: raw.label || key.toUpperCase(),
      lang: raw.lang || (key === defaultLocale ? baseLang : key),
      dir: raw.dir || 'ltr',
      description: raw.description,
      title: raw.title,
      changelog: raw.changelog,
      home: raw.home,
      nav: raw.nav,
      sections: raw.sections?.map(normalizeSection),
      blog: raw.blog,
      ui: {
        ...DEFAULT_UI_MESSAGES,
        ...(raw.ui ?? {}),
      },
    };
  }

  return {
    defaultLocale,
    localeKeys,
    prefixDefaultLocale: i18n.prefixDefaultLocale ?? false,
    fallbackToDefault: i18n.fallbackToDefault ?? true,
    locales,
  };
}

export function getLocalizedDocsConfig<T extends ResolvedDocsConfig | ClientDocsConfig>(
  config: T,
  locale?: string,
) {
  const i18n = config.i18n;
  const defaultLocale = i18n?.defaultLocale ?? config.lang ?? 'en';
  const activeLocale = locale && i18n?.locales[locale] ? locale : defaultLocale;
  const override = i18n?.locales[activeLocale];

  return {
    locale: activeLocale,
    defaultLocale,
    isDefault: activeLocale === defaultLocale,
    name: config.name,
    badge: config.badge,
    description: override?.description ?? config.description,
    lang: override?.lang ?? config.lang ?? activeLocale,
    dir: override?.dir ?? 'ltr',
    title: {
      default: override?.title?.default ?? config.title.default,
      template: override?.title?.template ?? config.title.template,
    },
    changelog: override?.changelog ?? config.changelog,
    home: {
      ...config.home,
      ...(override?.home ?? {}),
    },
    nav: override?.nav ?? config.nav,
    sections: override?.sections ?? config.sections,
    blog: {
      ...config.blog,
      ...(override?.blog ?? {}),
      searchPlaceholder:
        override?.blog?.searchPlaceholder ?? config.blog.searchPlaceholder,
    },
    ui: override?.ui ?? DEFAULT_UI_MESSAGES,
  };
}

export function resolveDocsConfig(
  userConfig: DocsConfig,
  rootDir: string = process.cwd(),
): ResolvedDocsConfig {
  const name = userConfig.name;
  const description = userConfig.description ?? '';
  const url = (userConfig.url ?? '').replace(/\/$/, '');
  const lang = userConfig.lang ?? 'en';
  const sections = (userConfig.sections ?? []).map(normalizeSection);
  const blog = resolveBlogConfig(userConfig.blog);
  const i18n = resolveI18n(userConfig.i18n, lang);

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
    lang,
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
    i18n,
    sendary: userConfig.sendary,
    vite: userConfig.vite,
  };
}

function serializeClientI18n(
  i18n: ResolvedDocsI18nConfig | undefined,
): ClientDocsI18nConfig | undefined {
  if (!i18n) return undefined;
  const locales: Record<string, ClientDocsLocaleConfig> = {};
  for (const key of i18n.localeKeys) {
    const loc = i18n.locales[key];
    const homeWithoutReadme = loc.home
      ? (() => {
          const rest = { ...loc.home };
          delete rest.readme;
          return rest;
        })()
      : undefined;
    locales[key] = {
      locale: loc.locale,
      label: loc.label,
      lang: loc.lang,
      dir: loc.dir,
      description: loc.description,
      title: loc.title,
      changelog: loc.changelog,
      home: homeWithoutReadme,
      nav: loc.nav,
      sections: loc.sections,
      blog: loc.blog
        ? {
            title: loc.blog.title,
            description: loc.blog.description,
            searchPlaceholder: loc.blog.searchPlaceholder,
            defaultAuthor: loc.blog.defaultAuthor,
          }
        : undefined,
      ui: loc.ui,
    };
  }
  return {
    defaultLocale: i18n.defaultLocale,
    localeKeys: i18n.localeKeys,
    prefixDefaultLocale: i18n.prefixDefaultLocale,
    fallbackToDefault: i18n.fallbackToDefault,
    locales,
  };
}

export function serializeClientConfig(resolved: ResolvedDocsConfig): ClientDocsConfig {
  const clientI18n = serializeClientI18n(resolved.i18n);
  return {
    name: resolved.name,
    badge: resolved.badge,
    description: resolved.description,
    url: resolved.url,
    lang: resolved.lang,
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
    ui: DEFAULT_UI_MESSAGES,
    ...(clientI18n ? { i18n: clientI18n } : {}),
  };
}
