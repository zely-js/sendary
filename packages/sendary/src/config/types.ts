export type TrailingSlashPolicy = 'always' | 'never' | 'preserve';

export interface SitemapOptions {
  changefreq?: string;
  priority?: number;
  exclude?: Array<string | RegExp>;
}

export interface RobotsOptions {
  allow?: string[];
  disallow?: string[];
}

/**
 * Options accepted by the `sendary()` Vite plugin.
 */
export interface BaseConfig {
  compileOptions?: CompileOptions;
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
}

/**
 * Options passed to the page compiler.
 * https://sendary.vercel.app/docs/build-app
 */
export interface CompileOptions {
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
