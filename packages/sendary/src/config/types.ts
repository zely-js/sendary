/**
 * Options accepted by the `sendary()` Vite plugin.
 */
export interface BaseConfig {
  compileOptions?: CompileOptions;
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
