export type TrailingSlashPolicy = 'always' | 'never' | 'preserve';

export type BuiltinServerAdapter = 'node' | 'cloudflare' | 'vercel' | 'netlify' | 'none';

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

export interface PageRenderedHookContext {
  route: string;
  html: string;
  filePath: string;
}

export interface BuildEndHookContext {
  outDir: string;
  routes: string[];
  ssrRoutes?: string[];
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
   * Directory containing page files (relative to project root or absolute).
   * @default 'pages'
   */
  pagesDir?: string;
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
   * Directory containing page files.
   * @default 'pages'
   */
  pagesDir?: string;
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
}
