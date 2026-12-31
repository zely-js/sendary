export {
  DEFAULT_UI_MESSAGES,
  defineConfig,
  getLocalizedDocsConfig,
  resolveDocsConfig,
  serializeClientConfig,
} from './config/resolve';
export { loadDocsConfig, findConfigFile, DEFAULT_CONFIG_FILES } from './config/loader';
export { sendaryDocs, type SendaryDocsPluginOptions } from './vite/plugin';
export { buildSearchIndexPayload, createSearchIndexPlugin } from './vite/search-index';
export { buildSitemapAndLlms, createSitemapAndLlmsPlugin } from './vite/sitemap-llms';
export type {
  DocsConfig,
  ResolvedDocsConfig,
  ClientDocsConfig,
  DocsSectionConfig,
  DocsCategoryConfig,
  DocsPostEntry,
  NormalizedDocsSection,
  NormalizedDocsCategory,
  NormalizedDocsPost,
  DocsNavItem,
  DocsNavLink,
  DocsNavPopover,
  DocsNavMenuItem,
  DocsLink,
  DocsAuthor,
  DocsHomeConfig,
  DocsBlogConfig,
  ResolvedBlogConfig,
  DocsMdxConfig,
  DocsThemeConfig,
  DocsUiMessages,
  DocsLocaleConfig,
  DocsI18nConfig,
  ResolvedDocsLocaleConfig,
  ResolvedDocsI18nConfig,
  ClientDocsLocaleConfig,
  ClientDocsI18nConfig,
  BlogPost,
  BlogPostDetail,
  BlogProvider,
} from './config/types';
