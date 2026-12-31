import type { UserConfig as ViteUserConfig } from 'vite';
import type { BaseConfig as SendaryConfig } from 'sendary';

export type DocsPostEntry = Record<string, string> | { slug: string; title: string };

export interface DocsCategoryConfig {
  name: string;
  /** Optional directory name override on disk (useful when `name` is translated). */
  dir?: string;
  posts: DocsPostEntry[];
  hidden?: boolean;
}

export interface DocsSectionConfig {
  /** Route prefix and identifier (e.g. `'docs'`, `'sendary-docs'`, `'changelog'`). */
  title: string;
  /** Optional display label shown in sidebar switcher, breadcrumbs, and search metadata. */
  label?: string;
  /** Remixicon name without the `ri-` prefix (e.g. `'book-open-line'`). */
  icon?: string;
  /** Directory containing markdown/MDX files. Defaults to `title.toLowerCase()`. */
  directory?: string;
  /** Default document slug navigated to from the section switcher. */
  target: string;
  /** Categories in this section. */
  categories?: DocsCategoryConfig[];
  /** Alias for `categories` (compatible with legacy `sendary-docs/config.ts`). */
  category?: DocsCategoryConfig[];
  /** Whether to show this section in the left sidebar section switcher. */
  showInSwitcher?: boolean;
}

export interface NormalizedDocsPost {
  slug: string;
  title: string;
}

export interface NormalizedDocsCategory {
  name: string;
  dir?: string;
  posts: NormalizedDocsPost[];
  hidden?: boolean;
}

export interface NormalizedDocsSection {
  title: string;
  label: string;
  icon?: string;
  directory: string;
  target: string;
  category: NormalizedDocsCategory[];
  showInSwitcher: boolean;
}

export interface DocsNavMenuItem {
  title: string;
  href: string;
  icon: string;
  description?: string;
}

export interface DocsNavPopover {
  type: 'popover';
  title: string;
  children: DocsNavMenuItem[];
}

export interface DocsNavLink {
  type: 'link';
  title: string;
  href: string;
}

export type DocsNavItem = DocsNavPopover | DocsNavLink;

export interface DocsLink {
  label: string;
  href: string;
}

export interface DocsAuthor {
  name: string;
  role?: string;
  avatar?: string;
}

export interface BlogPost {
  title: string;
  description: string;
  category?: string;
  date: string;
  slug: string;
  directory?: string;
  position?: number;
  updatedAt?: string;
  tags?: string[];
  author?: DocsAuthor;
  readTime?: string;
  pinned?: boolean;
  featured?: boolean;
}

export interface BlogPostDetail {
  post: BlogPost | null;
  content: string | null;
  previousPost: BlogPost | null;
  nextPost: BlogPost | null;
}

export interface BlogProvider {
  listPosts: () => Promise<BlogPost[]> | BlogPost[];
  getPost: (slug: string) => Promise<BlogPostDetail> | BlogPostDetail;
}

export interface DocsBlogConfig {
  /** Enable or disable blog pages. @default true when object provided */
  enabled?: boolean;
  /** Local directory for Markdown/MDX blog posts. @default 'blog' */
  dir?: string;
  title?: string;
  description?: string;
  searchPlaceholder?: string;
  defaultAuthor?: DocsAuthor;
  /** Custom blog data provider (e.g. headless CMS, Supabase). */
  provider?: BlogProvider;
}

export interface DocsHomeConfig {
  heading: string;
  description?: string;
  badge?: string;
  command?: string;
  /** Raw Markdown/MDX URL or local file path relative to project root. */
  readme?: string;
  actions?: DocsLink[];
}

export interface DocsMdxConfig {
  /** Shiki theme configuration passed to `rehype-pretty-code`. */
  codeTheme?: {
    dark: string;
    light: string;
  };
  remarkPlugins?: any[];
  rehypePlugins?: any[];
  /** Path to a module exporting `components` (or default) merged into MDX components. */
  components?: string;
}

export interface DocsThemeConfig {
  defaultMode?: 'dark' | 'white';
  /** Additional CSS/SCSS file paths (relative to project root or package specifiers). */
  styles?: string[];
  /** Path to a module exporting a default React component mounted inside `DocsLayout`. */
  layoutSlot?: string;
}

export interface DocsUiMessages {
  searchDocs: string;
  searchPlaceholder: string;
  searchEmpty: string;
  searchEmptyHint: string;
  searchLoading: string;
  searchError: string;
  searchRetry: string;
  searchNavigate: string;
  searchOpen: string;
  searchClose: string;
  searchLabel: string;
  clearSearch: string;
  menu: string;
  onThisPage: string;
  navigation: string;
  closeMenu: string;
  noHeadings: string;
  noHeadingsMobile: string;
  feedbackOnGithub: string;
  appearance: string;
  toggleTheme: string;
  switchToLight: string;
  switchToDark: string;
  githubRepo: string;
  language: string;
  previous: string;
  next: string;
  blogAll: string;
  blogNotFound: string;
  blogNoPosts: string;
  blogResetFilters: string;
  blogShowing: string;
  blogIn: string;
  blogMatching: string;
  blogPinned: string;
  blogFilterPlaceholder: string;
}

export interface DocsLocaleConfig {
  /** Display label shown in the language switcher (e.g. `'English'`, `'한국어'`). */
  label: string;
  /** HTML `lang` attribute (defaults to locale key). */
  lang?: string;
  /** Text direction (`'ltr'` or `'rtl'`). */
  dir?: 'ltr' | 'rtl';
  description?: string;
  title?: {
    default?: string;
    template?: string;
  };
  changelog?: DocsLink;
  home?: Partial<DocsHomeConfig>;
  nav?: DocsNavItem[];
  sections?: DocsSectionConfig[];
  blog?: Partial<Omit<DocsBlogConfig, 'enabled' | 'provider'>>;
  ui?: Partial<DocsUiMessages>;
}

export interface DocsI18nConfig {
  /** Default locale key (e.g. `'en'`). */
  defaultLocale: string;
  /** Prefix default locale routes with `/<defaultLocale>`. @default false */
  prefixDefaultLocale?: boolean;
  /** Fall back to default locale markdown when a localized file is missing. @default true */
  fallbackToDefault?: boolean;
  /** Per-locale metadata, navigation, sections, home, blog, and UI string overrides. */
  locales: Record<string, DocsLocaleConfig>;
}

export interface ResolvedDocsLocaleConfig {
  locale: string;
  label: string;
  lang: string;
  dir: 'ltr' | 'rtl';
  description?: string;
  title?: {
    default?: string;
    template?: string;
  };
  changelog?: DocsLink;
  home?: Partial<DocsHomeConfig>;
  nav?: DocsNavItem[];
  sections?: NormalizedDocsSection[];
  blog?: Partial<Omit<DocsBlogConfig, 'enabled' | 'provider'>>;
  ui: DocsUiMessages;
}

export interface ResolvedDocsI18nConfig {
  defaultLocale: string;
  localeKeys: string[];
  prefixDefaultLocale: boolean;
  fallbackToDefault: boolean;
  locales: Record<string, ResolvedDocsLocaleConfig>;
}

export interface ClientDocsLocaleConfig {
  locale: string;
  label: string;
  lang: string;
  dir: 'ltr' | 'rtl';
  description?: string;
  title?: {
    default?: string;
    template?: string;
  };
  changelog?: DocsLink;
  home?: Omit<Partial<DocsHomeConfig>, 'readme'>;
  nav?: DocsNavItem[];
  sections?: NormalizedDocsSection[];
  blog?: {
    title?: string;
    description?: string;
    searchPlaceholder?: string;
    defaultAuthor?: DocsAuthor;
  };
  ui: DocsUiMessages;
}

export interface ClientDocsI18nConfig {
  defaultLocale: string;
  localeKeys: string[];
  prefixDefaultLocale: boolean;
  fallbackToDefault: boolean;
  locales: Record<string, ClientDocsLocaleConfig>;
}

export interface DocsConfig {
  /** Brand name shown in the header and browser title. */
  name: string;
  /** Small badge shown next to the brand name in the header. */
  badge?: string;
  /** Site description used in metadata and `llms.txt`. */
  description?: string;
  /** Canonical production URL without a trailing slash. */
  url?: string;
  /** HTML lang attribute. @default 'en' */
  lang?: string;
  /** Repository URL used in header and feedback links. */
  github?: string;
  /** Optional changelog shortcut shown in the header. */
  changelog?: DocsLink;
  /** Browser title options. */
  title?: {
    default?: string;
    template?: string;
  };
  /** Extra raw HTML tags injected inside `<head>`. */
  head?: string[];
  /** Home page configuration. */
  home?: DocsHomeConfig;
  /** Top navigation bar items. */
  nav?: DocsNavItem[];
  /** Documentation sections and sidebar structure. */
  sections: DocsSectionConfig[];
  /** Optional blog support (local Markdown/MDX by default, or custom `provider`). */
  blog?: boolean | DocsBlogConfig;
  /** Extra markdown entries appended to generated `llms.txt`. */
  examples?: string[];
  /** Enable built-in BM25 search index & modal. @default true */
  search?: boolean;
  /** Generate `sitemap.xml`. Defaults to `true` when `url` is set. */
  sitemap?: boolean;
  /** Generate `llms.txt`. @default true */
  llms?: boolean;
  /** MDX compilation and custom components. */
  mdx?: DocsMdxConfig;
  /** Theme defaults and user customization hooks. */
  theme?: DocsThemeConfig;
  /** Optional internationalization configuration powered by `@sendary/i18n`. */
  i18n?: DocsI18nConfig;
  /** Extra Sendary plugin options. */
  sendary?: Partial<Omit<SendaryConfig, 'pagesDir' | 'html'>>;
  /** Extra Vite configuration merged when running via CLI. */
  vite?: ViteUserConfig;
}

export interface ResolvedBlogConfig {
  enabled: boolean;
  dir: string;
  title: string;
  description: string;
  searchPlaceholder: string;
  defaultAuthor?: DocsAuthor;
  provider?: BlogProvider;
}

export interface ResolvedDocsConfig {
  rootDir: string;
  name: string;
  badge?: string;
  description: string;
  url: string;
  lang: string;
  github?: string;
  changelog?: DocsLink;
  title: {
    default: string;
    template: string;
  };
  head: string[];
  home: DocsHomeConfig;
  nav: DocsNavItem[];
  sections: NormalizedDocsSection[];
  blog: ResolvedBlogConfig;
  examples: string[];
  search: boolean;
  sitemap: boolean;
  llms: boolean;
  mdx: {
    codeTheme: {
      dark: string;
      light: string;
    };
    remarkPlugins: any[];
    rehypePlugins: any[];
    components?: string;
  };
  theme: {
    defaultMode: 'dark' | 'white';
    styles: string[];
    layoutSlot?: string;
  };
  i18n?: ResolvedDocsI18nConfig;
  sendary?: Partial<Omit<SendaryConfig, 'pagesDir' | 'html'>>;
  vite?: ViteUserConfig;
}

export interface ClientDocsConfig {
  name: string;
  badge?: string;
  description: string;
  url: string;
  lang: string;
  github?: string;
  changelog?: DocsLink;
  title: {
    default: string;
    template: string;
  };
  home: Omit<DocsHomeConfig, 'readme'>;
  nav: DocsNavItem[];
  sections: NormalizedDocsSection[];
  blog: {
    enabled: boolean;
    title: string;
    description: string;
    searchPlaceholder: string;
    defaultAuthor?: DocsAuthor;
  };
  search: boolean;
  theme: {
    defaultMode: 'dark' | 'white';
  };
  ui: DocsUiMessages;
  i18n?: ClientDocsI18nConfig;
}
