export { defineConfig, resolveDocsConfig, serializeClientConfig } from './config/resolve';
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
  BlogPost,
  BlogPostDetail,
  BlogProvider,
} from './config/types';
