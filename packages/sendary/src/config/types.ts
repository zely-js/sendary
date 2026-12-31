export type TrailingSlashPolicy = 'always' | 'never' | 'preserve';

export interface SendaryI18nConfig {
  /**
   * Default locale code (e.g. `'en'`).
   */
  defaultLocale: string;
  /**
   * All supported locale codes (e.g. `['en', 'ko']`).
   */
  locales: string[];
  /**
   * When `true`, the default locale is also prefixed with `/<defaultLocale>`.
   * @default false
   */
  prefixDefaultLocale?: boolean;
  /**
   * Route paths (e.g. `'/admin'` or `/^\/api\//`) excluded from locale expansion.
   */
  exclude?: Array<string | RegExp>;
  /**
   * Optional mapping of locale code to `<html lang="...">` attribute value.
   */
  htmlLangs?: Record<string, string>;
  /**
   * Optional mapping of locale code to text direction (`'ltr' | 'rtl'`).
   */
  dirs?: Record<string, 'ltr' | 'rtl'>;
  /**
   * Emit `<link rel="alternate" hreflang="..." />` tags when `site` is configured.
   * @default true
   */
  hreflang?: boolean;
  /**
   * Optional canonical site origin used for `hreflang` links when `BaseConfig.site` is omitted.
   */
  site?: string;
}

export type BuiltinServerAdapter = 'node' | 'cloudflare' | 'vercel' | 'netlify' | 'none';

export interface VercelAdapterOptions {
  /**
   * Auto-emit a Vercel Serverless Function wrapper entrypoint (e.g. `'api/ssr.mjs'`)
   * re-exporting the generated `dist/server/vercel.mjs` handlers.
   * Pass `true` to write `'api/ssr.mjs'`, or a custom relative/absolute file path.
   * @default false
   */
  entry?: boolean | string;
  /**
   * Warn during `vite build` when `vercel.json` `rewrites` are missing any generated
   * SSR, API, or `/_sendary/data` routes.
   * @default true (when `adapter: 'vercel'`)
   */
  checkRewrites?: boolean;
}

export interface NetlifyAdapterOptions {
  /**
   * Auto-emit a Netlify Functions v2 wrapper entrypoint (e.g. `'netlify/functions/ssr.mjs'`)
   * re-exporting the generated `netlify.mjs` handler and `config`.
   * Pass `true` to write `'netlify/functions/ssr.mjs'`, or a custom relative/absolute file path.
   * @default false
   */
  entry?: boolean | string;
  /**
   * Warn during `vite build` when `_redirects` is missing dynamic SPA rewrite rules.
   * @default true (when `adapter: 'netlify'`)
   */
  checkRedirects?: boolean;
}

export interface CloudflareBuildAdapterOptions {
  /**
   * Warn during `vite build` when `_redirects` is missing dynamic SPA rewrite rules.
   * @default true (when `adapter: 'cloudflare'`)
   */
  checkRedirects?: boolean;
}

export interface CustomServerAdapterContext {
  entryImport: string;
  outDir: string;
  serverOutDir: string;
  base?: string;
  routes: string[];
  apiRoutes?: string[];
}

export interface CustomServerAdapter {
  /**
   * Output filename written inside `serverOutDir` (e.g. `'server.mjs'`, `'worker.mjs'`).
   */
  filename: string;
  /**
   * Generates the ESM source code for the adapter entrypoint.
   */
  generate: (ctx: CustomServerAdapterContext) => string;
}

export type ServerAdapterOption = BuiltinServerAdapter | CustomServerAdapter;

export interface SitemapOptions {
  changefreq?: string;
  priority?: number;
  exclude?: Array<string | RegExp>;
}

export interface RobotsOptions {
  allow?: string[];
  disallow?: string[];
}

export type SSRClientNavigationMode = 'fetch' | 'skip' | 'background';

export interface SSRCacheOptions {
  /**
   * Enable or disable client-side SSR page data caching.
   * @default true (when passing an options object)
   */
  enabled?: boolean;
  /**
   * Time-to-live in milliseconds for cached SSR page entries.
   * @default 30000
   */
  ttl?: number;
  /**
   * Maximum number of cached SSR page entries kept in memory (LRU eviction).
   * @default 50
   */
  maxEntries?: number;
  /**
   * Serve expired cache entries immediately while refreshing in the background.
   * @default false
   */
  staleWhileRevalidate?: boolean;
  /**
   * Allow `router.prefetch()` (and `<Link prefetch>`) to fetch and cache SSR page data.
   * @default false
   */
  prefetch?: boolean;
  /**
   * Controls how SPA navigation handles `/_sendary/data` requests for SSR routes:
   * - `'fetch'` (default): wait for `/_sendary/data` unless a fresh cache entry exists.
   * - `'skip'`: skip `/_sendary/data` during client-side navigation and reuse cached/empty props.
   * - `'background'`: navigate immediately with cached/empty props and revalidate in the background.
   * @default 'fetch'
   */
  clientNavigation?: SSRClientNavigationMode;
}

export type SSRCacheConfig = boolean | SSRCacheOptions;

export interface PageRenderedHookContext {
  route: string;
  html: string;
  filePath: string;
}

export interface BuildEndHookContext {
  outDir: string;
  routes: string[];
  ssrRoutes?: string[];
  spaRoutes?: string[];
  apiRoutes?: string[];
  serverOutDir?: string;
  serverEntry?: string;
  serverFile?: string;
  staticManifest: Record<string, string | null>;
}

/**
 * Options accepted by the `sendary()` Vite plugin.
 */
export interface BaseConfig {
  compileOptions?: CompileOptions;
  /**
   * Directory or layered directories containing page files (relative to project root or absolute).
   * Later directories override earlier ones when routes collide.
   * @default 'pages'
   */
  pagesDir?: string | string[];
  /**
   * Custom HTML template used when `<cwd>/index.html` does not exist.
   * Supports `%head%` and `%body%` placeholders.
   */
  html?: string | (() => string);
  /**
   * File extensions treated as pages.
   * @default ['.tsx', '.jsx', '.ts', '.js']
   */
  extensions?: string[];
  /**
   * Patterns of files under `pagesDir` to ignore.
   */
  ignore?: Array<string | RegExp>;
  /**
   * Canonical site origin (e.g. `'https://example.com'`), used for sitemap.xml and robots.txt.
   */
  site?: string;
  /**
   * Controls trailing slash and HTML output naming policy.
   * @default 'preserve'
   */
  trailingSlash?: TrailingSlashPolicy;
  /**
   * Generate `sitemap.xml` when `site` is configured.
   * @default true (when `site` is set)
   */
  sitemap?: boolean | SitemapOptions;
  /**
   * Generate `robots.txt` during production build.
   */
  robots?: boolean | RobotsOptions;
  /**
   * Target runtime adapter for the auto-generated SSR server entrypoint.
   * @default 'node'
   */
  adapter?: ServerAdapterOption;
  /**
   * Output directory for SSR server files (`entry.mjs`, adapter entrypoint, `manifest.json`),
   * resolved relative to project root or as an absolute path.
   * @default '<outDir>/server'
   */
  serverOutDir?: string;
  /**
   * Default HTTP response headers applied to all generated SSR and API responses
   * (e.g. `Cache-Control`, `Vary`, security headers).
   */
  serverHeaders?: Record<string, string>;
  /**
   * Extra options for `adapter: 'vercel'` (auto-emitting `api/ssr.mjs` and validating `vercel.json` rewrites).
   */
  vercel?: VercelAdapterOptions;
  /**
   * Extra options for `adapter: 'netlify'` (auto-emitting `netlify/functions/ssr.mjs` and validating `_redirects`).
   */
  netlify?: NetlifyAdapterOptions;
  /**
   * Extra options for `adapter: 'cloudflare'` (validating `_redirects` for dynamic SPA routes).
   */
  cloudflare?: CloudflareBuildAdapterOptions;
  /**
   * Controls automatic background preloading of page chunks in the browser.
   * - `'idle'`: preload all page chunks via `requestIdleCallback` after initial hydration.
   * - `false` (default): only preload on `<Link>` interaction or explicit `preloadAllPages()`.
   * @default false
   */
  preload?: false | 'idle';
  /**
   * Client-side cache configuration for SSR pages (`getServerSideProps` / `dynamic = true`).
   * Disabled by default to keep SSR pages always fresh unless opted in.
   * @default false
   */
  ssrCache?: SSRCacheConfig;
  /**
   * Optional built-in i18n routing and HTML metadata configuration.
   */
  i18n?: SendaryI18nConfig;
  /**
   * Called after all static routes have been resolved before rendering.
   */
  onRoutesResolved?: (routes: string[]) => void | Promise<void>;
  /**
   * Called after each static HTML page is rendered; may return modified HTML.
   */
  onPageRendered?: (
    ctx: PageRenderedHookContext,
  ) => string | void | Promise<string | void>;
  /**
   * Called once after static build output and SEO files have been written.
   */
  onBuildEnd?: (ctx: BuildEndHookContext) => void | Promise<void>;
}

/**
 * Options passed to the page compiler.
 * https://sendary.vercel.app/docs/build-app
 */
export interface CompileOptions {
  /**
   * Directory or layered directories containing page files.
   * @default 'pages'
   */
  pagesDir?: string | string[];
  /**
   * File extensions treated as pages.
   */
  extensions?: string[];
  /**
   * Ignore patterns for page discovery.
   */
  ignore?: Array<string | RegExp>;
  /**
   * Mark external modules as side-effect free unless listed in `preserveSideEffects`.
   */
  ignoreSideEffects?: boolean;
  /**
   * Modules that keep their side effects when `ignoreSideEffects` is enabled.
   */
  preserveSideEffects?: string[];
  /**
   * Output directory for compiled modules.
   * @default '.sendary'
   */
  outdir?: string;
  /**
   * Extra file extensions handled as assets.
   */
  assetsExtensions?: string[];
  /**
   * Emit inline sourcemaps during page compilation. Defaults to true in dev, false in build.
   */
  sourcemap?: boolean;
  /**
   * Maximum concurrency for static props and HTML generation.
   */
  buildConcurrency?: number;
  /**
   * Path aliases forwarded from Vite's `resolve.alias`.
   */
  aliases?: Array<{ find: string | RegExp; replacement: string }>;
  /**
   * Additional module specifiers marked external in page/API esbuild bundles.
   */
  external?: string[];
  /**
   * Additional esbuild plugins appended to page/API compilation builds.
   */
  esbuildPlugins?: import('esbuild').Plugin[];
  /**
   * Optional i18n configuration used during route expansion.
   */
  i18n?: SendaryI18nConfig;
}
