/* eslint-disable @typescript-eslint/no-misused-new */

interface SendaryRouteRegistry {}

type SendaryRegisteredRoute = keyof SendaryRouteRegistry extends never
  ? string
  : keyof SendaryRouteRegistry | (string & {});

// $sendary-manifest module is page map for internal core routing.
declare module '$sendary-manifest' {
  export interface PageManifest {
    regexp: RegExp;
    path: string;
    originalPath: string;
    params: string[];
    catchAllParams?: string[];
    optionalCatchAllParams?: string[];
    buildPath: string;
    buildServerPath: string;
    renderMode?: 'ssg' | 'ssr' | 'spa';
    layouts?: string[];
    allowedParams?: Record<string, string[]>;
    locale?: string;
    baseRoute?: string;
  }

  export interface SSRCacheOptions {
    enabled?: boolean;
    ttl?: number;
    maxEntries?: number;
    staleWhileRevalidate?: boolean;
    prefetch?: boolean;
    clientNavigation?: 'fetch' | 'skip' | 'background';
  }

  export type SSRCacheConfig = boolean | SSRCacheOptions;

  export type PreloadStrategy = false | 'idle';

  export const PAGES_MANIFEST: PageManifest[];
  export const SSR_CACHE_CONFIG: SSRCacheConfig | undefined;
  export const PRELOAD_STRATEGY: PreloadStrategy | undefined;
}

declare module '$sendary-pages' {
  const pages: Record<string, () => Promise<any>>;
  export = pages;
}

declare module '$sendary-router' {
  import { PageManifest, SSRCacheConfig } from '$sendary-manifest';

  type SendaryLayout = (props: { children: React.ReactNode }) => React.ReactNode;
  type SendaryErrorComponent = (props: ErrorProps) => React.ReactNode;

  interface RouteResult {
    regex: RegExp;
    params: string[];
    catchAllParams?: string[];
    optionalCatchAllParams?: string[];
  }

  interface LoaderEventMap {
    'load:start': void;
    'load:end': void;
  }

  declare class LoaderHook extends EventTarget {
    addEventListener<K extends keyof LoaderEventMap>(
      type: K,
      listener: (ev: CustomEvent<void>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;

    removeEventListener<K extends keyof LoaderEventMap>(
      type: K,
      listener: (ev: CustomEvent<void>) => void,
      options?: boolean | EventListenerOptions,
    ): void;
  }

  /**
   * Returns the current location.
   * https://sendary.vercel.app/docs/sendary-router
   */
  export function useLocation(): string;

  export interface SSRCacheEntry {
    data: any;
    timestamp: number;
  }

  export interface RouterNavigationOptions {
    viewTransition?: boolean;
    bypassCache?: boolean;
    skipData?: boolean;
  }

  export function useRouter(): {
    location: string;
    push: (
      path: SendaryRegisteredRoute,
      options?: RouterNavigationOptions,
    ) => Promise<void> | void;
    replace: (
      path: SendaryRegisteredRoute,
      options?: RouterNavigationOptions,
    ) => Promise<void> | void;
    invalidateCache: (target?: string | RegExp | ((key: string) => boolean)) => void;
  };

  export function useParams<
    T extends keyof SendaryRouteRegistry = never,
  >(): [T] extends [never]
    ? { [key: string]: string | string[] }
    : SendaryRouteRegistry[T];

  /**
   * Returns `url.pathname`.
   */
  export function usePathname(): string;

  export function useHash(): string;

  /**
   * Returns `url.search` as `URLSearchParams`.
   */
  export function useSearchQuery(): URLSearchParams;

  /**
   * Client router used by `<Link>` for navigation and data loading.
   * https://sendary.vercel.app/docs/sendary-router
   */
  export interface Router {
    routes: PageManifest[];

    layout: { _page: SendaryLayout };

    layouts: Record<string, { _page: SendaryLayout }>;

    error: { _page: SendaryErrorComponent };

    /**
     * Loaded page components.
     */
    modules: Record<string, any>;

    /**
     * Loaded page data.
     */
    data: Map<string, any>;

    /**
     * Client-side cache for SSR page data, keyed by normalized pathname + query string.
     */
    ssrCache: Map<string, SSRCacheEntry>;

    hook: LoaderHook;

    constructor(routes: PageManifest[], ssrCacheConfig?: SSRCacheConfig);

    /**
     * Configure client-side SSR page caching at runtime.
     */
    configureSSRCache(config: SSRCacheConfig): void;

    /**
     * Invalidate matching SSR cache entries (or all entries when omitted).
     */
    invalidateCache(target?: string | RegExp | ((key: string) => boolean)): void;

    /**
     * Clear all cached SSR page entries.
     */
    clearCache(): void;

    /**
     * Subscribe to client-side page data updates (e.g. stale-while-revalidate refreshes).
     */
    subscribeData?(listener: () => void): () => void;

    /**
     * Returns the current monotonic revision of page data updates.
     */
    getDataVersion?(): number;

    /**
     * Preload a page module.
     */
    preload(page: PageManifest): void;

    /**
     * Preload every page module.
     */
    preloadAllPages(): void;

    /**
     * Load the layout component.
     */
    loadLayout(): Promise<any>;

    /**
     * Load the error component.
     */
    loadError(): Promise<any>;

    /**
     * Find the page that matches a URL.
     */
    findPage(url: string): PageManifest | null;

    /**
     * Strip configured Vite `BASE_URL` prefix from a pathname.
     */
    stripBase?(url: string): string;

    /**
     * Load the layout, error page, page module, and static data for a URL.
     */
    goto(
      href: string,
      options?: {
        bypassCache?: boolean;
        skipData?: boolean;
        isInitialNavigation?: boolean;
      },
    ): Promise<{ modules: any; data: any } | undefined>;

    /**
     * Load the target route and push a new history entry.
     */
    push(path: string, options?: RouterNavigationOptions): Promise<void>;

    /**
     * Load the target route and replace the current history entry.
     */
    replace(path: string, options?: RouterNavigationOptions): Promise<void>;

    /**
     * Enable View Transitions API wrapping for route commits.
     */
    viewTransitions?: boolean;

    /**
     * Save or restore scroll position for history entries.
     */
    saveScrollPosition?(): void;
    restoreScrollPosition?(hash?: string, rootElement?: HTMLElement | null): void;

    /**
     * Fetch and cache static data for a URL.
     */
    prefetch(url: string): Promise<void>;
  }

  export function preloadAllPages(): void;

  export const router: Router;
}

interface OverlayOptions {
  title?: string;
  stack?: string;
  loading?: boolean;
}

interface Window {
  __overlay__: {
    show(text: string | Error, error?: boolean, options?: OverlayOptions): void;
    hide(): void;
    setText(text: string): void;
    clear?(): void;
  };
}
