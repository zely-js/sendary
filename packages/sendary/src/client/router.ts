import * as sendaryManifest from '$sendary-manifest';
import type { PageManifest, SSRCacheConfig } from '$sendary-manifest';
import pages from '$sendary-pages';
import React from 'react';
import { isSamePathClient, removeExtension } from '~/utils/clientPath';
import { normalizeRouteKey } from '~/utils/url';
import { matchUrlToRoute } from '~/utils/params';
import { findPage as findPageDev, getRouteScore } from '~/utils/find';
import { DefaultLayout } from './components/_layout';
import { DefaultError } from './components/_error';

const isServerSide = typeof window === 'undefined';

function getSSRData(): { pathname?: string; params?: Record<string, any> } | undefined {
  const getCtx = (globalThis as any).__SENDARY_GET_SSR_CONTEXT__;
  return (
    (typeof getCtx === 'function' ? getCtx() : undefined) ??
    globalThis.__SENDARY_SSR_DATA__
  );
}

function getBaseUrl(): string {
  const raw =
    (globalThis as any).__SENDARY_BASE_URL__ ??
    ((import.meta as any).env?.BASE_URL || '/');
  if (!raw || raw === '/' || raw === './') return '/';
  const cleaned = raw.replace(/^\/+|\/+$/g, '');
  return cleaned ? `/${cleaned}/` : '/';
}

function joinBase(path: string): string {
  return `${getBaseUrl()}${path.replace(/^\/+/, '')}`;
}

function stripBase(pathname: string): string {
  const base = getBaseUrl();
  if (base === '/') return pathname;
  const prefix = base.slice(0, -1);
  if (pathname === prefix || pathname === base) return '/';
  if (pathname.startsWith(base)) return pathname.slice(prefix.length);
  return pathname;
}

let staticManifestCache: Record<string, string | null> | null = null;
let staticManifestPromise: Promise<Record<string, string | null>> | null = null;

function readInlinePageData(): { path: string; props: any; status?: number } | null {
  if (isServerSide) return null;
  const el = document.getElementById('__SENDARY_DATA__');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

async function getStaticManifest(): Promise<Record<string, string | null>> {
  if (staticManifestCache) return staticManifestCache;

  if (!isServerSide) {
    const legacyEl = document.getElementById('__STATIC_MANIFEST__');
    if (legacyEl?.textContent) {
      try {
        staticManifestCache = JSON.parse(legacyEl.textContent);
        return staticManifestCache!;
      } catch {
        // Fall through to fetch
      }
    }
  }

  if (!staticManifestPromise) {
    staticManifestPromise = fetch(joinBase('data/manifest.json'))
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => {
        staticManifestCache = data || {};
        return staticManifestCache!;
      })
      .catch(() => {
        staticManifestCache = {};
        return staticManifestCache;
      });
  }

  return staticManifestPromise;
}

declare global {
  interface Window {
    __SENDARY_PAGEMAP__: Record<string, string>;
  }
}

export async function loadPageData(
  page: string,
  pageManifest?: PageManifest | null,
): Promise<any> {
  const parsed = new URL(
    page,
    isServerSide ? 'http://localhost' : window.location.origin,
  );
  const key = normalizeRouteKey(stripBase(parsed.pathname));
  const fullTarget = `${key}${parsed.search}`;

  if (pageManifest?.renderMode === 'spa') {
    return { props: {} };
  }

  if (import.meta.env.DEV) {
    const res = await fetch(
      `${joinBase('.sendary/__page_data')}?page=${encodeURIComponent(fullTarget)}`,
    );
    return await res.json();
  }

  if (pageManifest?.renderMode === 'ssr') {
    const target = `${joinBase('_sendary/data')}?path=${encodeURIComponent(fullTarget)}`;
    try {
      const res = await fetch(target, {
        headers: { accept: 'application/json' },
      });
      return await res.json();
    } catch (error) {
      console.error(
        `Cannot load SSR page data (fetching ${target}) - ${(error as Error).message}`,
      );
      return { props: {}, status: 500 };
    }
  }

  const staticManifest = await getStaticManifest();
  const id = staticManifest[key];

  if (id === null) {
    return { props: {} };
  }

  if (id === undefined) {
    return { props: {}, status: 404 };
  }

  const target = joinBase(`data/${id}.json`);

  try {
    const res = await fetch(target);
    return { props: await res.json() };
  } catch (error) {
    console.error(`Cannot find page (fetching ${target}) - ${(error as Error).message}`);
    return { props: {}, status: 404 };
  }
}

function readWindowLocation() {
  return decodeURIComponent(
    window.location.pathname + window.location.search + window.location.hash,
  );
}

function createHistoryStore() {
  if (isServerSide) {
    return {
      subscribe() {
        return () => {};
      },
      getSnapshot() {
        return getSSRData()?.pathname ?? '/.sendary/ssr:unknown';
      },
      push() {},
      replace() {},
      commit() {},
      setPopStateHandler() {},
    };
  }

  let currentLocation = readWindowLocation();
  let popStateHandler: ((href: string) => void) | null = null;
  const listeners = new Set<() => void>();
  let nextScrollKey = 1;

  const ensureStateKey = (state: any) => {
    if (state && typeof state === 'object' && state.__sendaryKey) {
      return state;
    }
    return {
      ...(state && typeof state === 'object' ? state : {}),
      __sendaryKey: `k${nextScrollKey++}`,
    };
  };

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const commit = (url?: string, useViewTransition?: boolean) => {
    const run = () => {
      currentLocation = url ?? readWindowLocation();
      notify();
    };
    const doc = typeof document !== 'undefined' ? (document as any) : null;
    if (useViewTransition && doc && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(run);
    } else {
      run();
    }
  };

  const wrap = (method: 'pushState' | 'replaceState') => {
    const original = history[method];
    return function (state: any, title: string, url?: string | URL | null) {
      original.call(history, ensureStateKey(state), title, url);
      commit();
    };
  };

  history.pushState = wrap('pushState');
  history.replaceState = wrap('replaceState');

  window.addEventListener('popstate', () => {
    if (popStateHandler) {
      popStateHandler(window.location.href);
    } else {
      commit();
    }
  });

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return currentLocation;
    },
    push(path: string, useViewTransition?: boolean) {
      if (path.startsWith('#')) {
        location.hash = path;
        commit(undefined, useViewTransition);
        return;
      }

      if (
        useViewTransition &&
        typeof (document as any)?.startViewTransition === 'function'
      ) {
        (document as any).startViewTransition(() => {
          history.pushState({}, '', path);
        });
        return;
      }

      history.pushState({}, '', path);
    },
    replace(path: string, useViewTransition?: boolean) {
      if (path.startsWith('#')) {
        location.hash = path;
        commit(undefined, useViewTransition);
        return;
      }

      if (
        useViewTransition &&
        typeof (document as any)?.startViewTransition === 'function'
      ) {
        (document as any).startViewTransition(() => {
          history.replaceState({}, '', path);
        });
        return;
      }

      history.replaceState({}, '', path);
    },
    commit,
    setPopStateHandler(handler: (href: string) => void) {
      popStateHandler = handler;
    },
  };
}

const historyStore = createHistoryStore();

const getSSRPathname = () => {
  if (!isServerSide) {
    return window.location.pathname;
  }
  return getSSRData()?.pathname ?? undefined;
};

function useLocationSelector<T>(selector: (url: string) => T) {
  return React.useSyncExternalStore(
    historyStore.subscribe,
    () => selector(historyStore.getSnapshot()),
    () => selector(getSSRPathname() ?? '/.sendary/ssr:unknown'),
  );
}

/**
 * Returns the current pathname, search query, and hash.
 * https://sendary.vercel.app/docs/sendary-router
 */
export function useLocation() {
  return useLocationSelector((url) => url);
}

export function useURL() {
  const url = useLocation();
  return React.useMemo(() => new URL(url, 'http://localhost'), [url]);
}

export function usePathname() {
  return useLocationSelector((url) => new URL(url, 'http://localhost').pathname);
}

export function useSearchQuery() {
  const search = useLocationSelector((url) => new URL(url, 'http://localhost').search);

  return React.useMemo(() => new URLSearchParams(search), [search]);
}

export function useHash() {
  return useLocationSelector((url) => new URL(url, 'http://localhost').hash);
}

export interface SSRCacheEntry {
  data: any;
  timestamp: number;
}

export interface ResolvedSSRCacheOptions {
  enabled: boolean;
  ttl: number;
  maxEntries: number;
  staleWhileRevalidate: boolean;
  prefetch: boolean;
  clientNavigation: 'fetch' | 'skip' | 'background';
}

export interface RouterNavigationOptions {
  viewTransition?: boolean;
  bypassCache?: boolean;
  skipData?: boolean;
}

const DEFAULT_SSR_CACHE_TTL = 30_000;
const DEFAULT_SSR_CACHE_MAX_ENTRIES = 50;

export function resolveSSRCacheConfig(config?: SSRCacheConfig): ResolvedSSRCacheOptions {
  if (!config) {
    return {
      enabled: false,
      ttl: DEFAULT_SSR_CACHE_TTL,
      maxEntries: DEFAULT_SSR_CACHE_MAX_ENTRIES,
      staleWhileRevalidate: false,
      prefetch: false,
      clientNavigation: 'fetch',
    };
  }

  if (config === true) {
    return {
      enabled: true,
      ttl: DEFAULT_SSR_CACHE_TTL,
      maxEntries: DEFAULT_SSR_CACHE_MAX_ENTRIES,
      staleWhileRevalidate: false,
      prefetch: false,
      clientNavigation: 'fetch',
    };
  }

  const clientNavigation =
    config.clientNavigation === 'skip' || config.clientNavigation === 'background'
      ? config.clientNavigation
      : 'fetch';

  return {
    enabled: config.enabled ?? true,
    ttl:
      typeof config.ttl === 'number' && !Number.isNaN(config.ttl) && config.ttl >= 0
        ? config.ttl
        : DEFAULT_SSR_CACHE_TTL,
    maxEntries:
      typeof config.maxEntries === 'number' &&
      !Number.isNaN(config.maxEntries) &&
      config.maxEntries >= 0
        ? config.maxEntries === Infinity
          ? Infinity
          : Math.floor(config.maxEntries)
        : DEFAULT_SSR_CACHE_MAX_ENTRIES,
    staleWhileRevalidate: config.staleWhileRevalidate ?? false,
    prefetch: config.prefetch ?? false,
    clientNavigation,
  };
}

function isCacheableSSRData(pageData: any): boolean {
  if (!pageData || typeof pageData !== 'object') return false;
  if (pageData.redirect) return false;
  if (
    typeof pageData.status === 'number' &&
    (pageData.status < 200 || pageData.status >= 300)
  ) {
    return false;
  }
  return true;
}

export function useRouter() {
  const location = useLocation();
  return {
    location,
    push: (path: string, options?: RouterNavigationOptions) => router.push(path, options),
    replace: (path: string, options?: RouterNavigationOptions) =>
      router.replace(path, options),
    invalidateCache: (target?: string | RegExp | ((key: string) => boolean)) =>
      router.invalidateCache(target),
  };
}

export function useParams() {
  if (isServerSide) {
    return getSSRData()?.params || {};
  }

  const location = stripBase(usePathname());
  const page = window._sendary_router.findPage(location);

  if (!page) {
    throw new Error(
      `[sendary-router] Cannot generate params: Route match for "${location}" is missing required data.`,
    );
  }

  return matchUrlToRoute(location, {
    params: page.params,
    regex: page.regexp,
    catchAllParams: page.catchAllParams,
    optionalCatchAllParams: page.optionalCatchAllParams,
  });
}

/**
 * Loads page modules and static data for client-side navigation.
 * https://sendary.vercel.app/docs/sendary-router
 */
export class Router {
  routes: PageManifest[];

  layout: any;

  layouts: Record<string, any> = {};

  error: any;

  modules: Record<string, any> = {};

  data: Map<string, any> = new Map();

  ssrCache: Map<string, SSRCacheEntry> = new Map();

  inFlightData: Map<string, Promise<any>> = new Map();

  loadedModules: Map<string, any> = new Map();

  hook: EventTarget;

  viewTransitions = false;

  private navigationId = 0;

  private scrollPositions = new Map<string, { x: number; y: number }>();

  private lastNavigationType: 'push' | 'replace' | 'pop' = 'push';

  private inlineHydrationKey: string | null = null;

  private ssrCacheConfig: ResolvedSSRCacheOptions;

  private dataVersion = 0;

  private dataListeners = new Set<() => void>();

  constructor(routes: PageManifest[], ssrCacheConfig?: SSRCacheConfig) {
    this.hook = new EventTarget();
    this.routes = [...routes].sort((a, b) => getRouteScore(b) - getRouteScore(a));
    this.ssrCacheConfig = resolveSSRCacheConfig(ssrCacheConfig);

    const inlineData = readInlinePageData();
    if (inlineData && typeof inlineData.path === 'string') {
      const normalized = normalizeRouteKey(inlineData.path);
      const initialSearch = !isServerSide ? window.location.search : '';
      const hydratedPayload = {
        props: inlineData.props ?? {},
        ...(inlineData.status !== undefined ? { status: inlineData.status } : {}),
      };
      this.inlineHydrationKey = `${normalized}${initialSearch}`;
      this.data.set(normalized, hydratedPayload);
    }
  }

  subscribeData = (listener: () => void): (() => void) => {
    this.dataListeners.add(listener);
    return () => {
      this.dataListeners.delete(listener);
    };
  };

  getDataVersion = (): number => this.dataVersion;

  private notifyDataUpdate() {
    this.dataVersion += 1;
    for (const listener of this.dataListeners) {
      listener();
    }
  }

  configureSSRCache(config: SSRCacheConfig) {
    this.ssrCacheConfig = resolveSSRCacheConfig(config);
    if (!this.ssrCacheConfig.enabled || this.ssrCacheConfig.maxEntries <= 0) {
      this.ssrCache.clear();
      return;
    }
    while (this.ssrCache.size > this.ssrCacheConfig.maxEntries) {
      const oldestKey = this.ssrCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.ssrCache.delete(oldestKey);
    }
  }

  clearCache() {
    this.ssrCache.clear();
  }

  invalidateCache(target?: string | RegExp | ((key: string) => boolean)) {
    if (target === undefined) {
      this.ssrCache.clear();
      return;
    }

    if (typeof target === 'function') {
      for (const key of Array.from(this.ssrCache.keys())) {
        if (target(key)) {
          this.ssrCache.delete(key);
        }
      }
      return;
    }

    if (target instanceof RegExp) {
      for (const key of Array.from(this.ssrCache.keys())) {
        if (target.test(key)) {
          this.ssrCache.delete(key);
        }
      }
      return;
    }

    const parsed = new URL(
      target,
      isServerSide ? 'http://localhost' : window.location.origin,
    );
    const normalizedPath = normalizeRouteKey(stripBase(parsed.pathname));
    if (parsed.search) {
      this.ssrCache.delete(`${normalizedPath}${parsed.search}`);
      return;
    }

    this.ssrCache.delete(normalizedPath);
    const prefix = `${normalizedPath}?`;
    for (const key of Array.from(this.ssrCache.keys())) {
      if (key.startsWith(prefix)) {
        this.ssrCache.delete(key);
      }
    }
  }

  private setSSRCacheEntry(requestKey: string, pageData: any) {
    if (
      !this.ssrCacheConfig.enabled ||
      this.ssrCacheConfig.maxEntries <= 0 ||
      !isCacheableSSRData(pageData)
    ) {
      return;
    }

    this.ssrCache.delete(requestKey);
    this.ssrCache.set(requestKey, {
      data: pageData,
      timestamp: Date.now(),
    });

    while (this.ssrCache.size > this.ssrCacheConfig.maxEntries) {
      const oldestKey = this.ssrCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.ssrCache.delete(oldestKey);
    }
  }

  private getCurrentFullTarget(): string | null {
    if (isServerSide) return null;
    const key = normalizeRouteKey(stripBase(window.location.pathname));
    return `${key}${window.location.search}`;
  }

  private getCurrentHistoryKey(): string {
    if (isServerSide) return 'initial';
    const state = typeof history !== 'undefined' ? (history as any).state : null;
    return (
      state?.__sendaryKey || `url:${window.location.pathname}${window.location.search}`
    );
  }

  saveScrollPosition() {
    if (isServerSide) return;
    const key = this.getCurrentHistoryKey();
    this.scrollPositions.set(key, {
      x: typeof window.scrollX === 'number' ? window.scrollX : 0,
      y: typeof window.scrollY === 'number' ? window.scrollY : 0,
    });
  }

  restoreScrollPosition(hash?: string, rootElement?: HTMLElement | null) {
    if (isServerSide) return;

    if (this.lastNavigationType === 'pop') {
      const saved = this.scrollPositions.get(this.getCurrentHistoryKey());
      if (saved) {
        window.scrollTo?.({ left: saved.x, top: saved.y, behavior: 'instant' });
        return;
      }
    }

    const activeHash = hash ?? window.location.hash;
    if (activeHash && activeHash.startsWith('#')) {
      const target = document.getElementById?.(activeHash.slice(1));
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView();
        return;
      }
    }

    window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });
    if (rootElement && typeof rootElement.scrollTo === 'function') {
      rootElement.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }

  async push(path: string, options?: RouterNavigationOptions): Promise<void> {
    if (isServerSide) return;

    const useVT = options?.viewTransition ?? this.viewTransitions;
    this.saveScrollPosition();
    this.lastNavigationType = 'push';

    if (path.startsWith('#')) {
      historyStore.push(path, useVT);
      return;
    }

    const navId = ++this.navigationId;
    await this.goto(path, {
      bypassCache: options?.bypassCache,
      skipData: options?.skipData,
    });
    if (navId !== this.navigationId) return;

    historyStore.push(path, useVT);
  }

  async replace(path: string, options?: RouterNavigationOptions): Promise<void> {
    if (isServerSide) return;

    const useVT = options?.viewTransition ?? this.viewTransitions;
    this.lastNavigationType = 'replace';

    if (path.startsWith('#')) {
      historyStore.replace(path, useVT);
      return;
    }

    const navId = ++this.navigationId;
    await this.goto(path, {
      bypassCache: options?.bypassCache,
      skipData: options?.skipData,
    });
    if (navId !== this.navigationId) return;

    historyStore.replace(path, useVT);
  }

  async handlePopState(href: string): Promise<void> {
    if (isServerSide) return;

    this.lastNavigationType = 'pop';
    const navId = ++this.navigationId;
    try {
      await this.goto(href);
    } catch (error) {
      console.error(error);
    }
    if (navId !== this.navigationId) return;

    historyStore.commit(undefined, this.viewTransitions);
  }

  private fetchPageDataDeduped(
    key: string,
    fullTarget?: string,
    pageManifest?: PageManifest | null,
    options?: {
      bypassCache?: boolean;
      updateActiveData?: boolean;
      skipData?: boolean;
      isInitialNavigation?: boolean;
    },
  ): Promise<any> {
    const isSSR = pageManifest?.renderMode === 'ssr';
    const requestKey = fullTarget ?? key;
    const bypassCache = options?.bypassCache === true;
    const updateActiveData = options?.updateActiveData !== false;
    const skipData = options?.skipData === true;

    if (skipData) {
      const existingData = (isSSR ? this.ssrCache.get(requestKey)?.data : undefined) ??
        this.data.get(key) ?? { props: {} };
      if (updateActiveData) {
        this.data.set(key, existingData);
      }
      return Promise.resolve(existingData);
    }

    if (isSSR) {
      if (
        !bypassCache &&
        this.inlineHydrationKey &&
        (this.inlineHydrationKey === requestKey || this.inlineHydrationKey === key) &&
        this.data.has(key)
      ) {
        this.inlineHydrationKey = null;
        const hydrated = this.data.get(key);
        if (this.ssrCacheConfig.enabled) {
          this.setSSRCacheEntry(requestKey, hydrated);
        }
        return Promise.resolve(hydrated);
      }

      if (this.ssrCacheConfig.enabled && !bypassCache) {
        const cached = this.ssrCache.get(requestKey);
        if (cached) {
          const isFresh = Date.now() - cached.timestamp < this.ssrCacheConfig.ttl;
          if (isFresh) {
            this.ssrCache.delete(requestKey);
            this.ssrCache.set(requestKey, cached);
            if (updateActiveData) {
              this.data.set(key, cached.data);
            }
            return Promise.resolve(cached.data);
          }

          if (this.ssrCacheConfig.staleWhileRevalidate) {
            this.ssrCache.delete(requestKey);
            this.ssrCache.set(requestKey, cached);
            if (updateActiveData) {
              this.data.set(key, cached.data);
            }
            if (!this.inFlightData.has(requestKey)) {
              const bgPromise = loadPageData(requestKey, pageManifest)
                .then((freshData) => {
                  if (isCacheableSSRData(freshData)) {
                    this.setSSRCacheEntry(requestKey, freshData);
                  } else {
                    this.ssrCache.delete(requestKey);
                  }
                  if (this.getCurrentFullTarget() === requestKey) {
                    this.data.set(key, freshData);
                    this.notifyDataUpdate();
                  }
                  return freshData;
                })
                .catch(() => cached.data)
                .finally(() => {
                  if (this.inFlightData.get(requestKey) === bgPromise) {
                    this.inFlightData.delete(requestKey);
                  }
                });
              this.inFlightData.set(requestKey, bgPromise);
            }
            return Promise.resolve(cached.data);
          }

          this.ssrCache.delete(requestKey);
        }
      }

      if (!bypassCache && !options?.isInitialNavigation) {
        if (this.ssrCacheConfig.clientNavigation === 'skip') {
          const fallback = this.data.get(key) ?? { props: {} };
          if (updateActiveData) {
            this.data.set(key, fallback);
          }
          return Promise.resolve(fallback);
        }

        if (this.ssrCacheConfig.clientNavigation === 'background') {
          const fallback = this.data.get(key) ?? { props: {} };
          if (updateActiveData) {
            this.data.set(key, fallback);
          }
          if (!this.inFlightData.has(requestKey)) {
            const bgPromise = loadPageData(requestKey, pageManifest)
              .then((freshData) => {
                if (this.ssrCacheConfig.enabled && isCacheableSSRData(freshData)) {
                  this.setSSRCacheEntry(requestKey, freshData);
                }
                if (this.getCurrentFullTarget() === requestKey) {
                  this.data.set(key, freshData);
                  this.notifyDataUpdate();
                }
                return freshData;
              })
              .catch(() => fallback)
              .finally(() => {
                if (this.inFlightData.get(requestKey) === bgPromise) {
                  this.inFlightData.delete(requestKey);
                }
              });
            this.inFlightData.set(requestKey, bgPromise);
          }
          return Promise.resolve(fallback);
        }
      }
    } else if (!bypassCache && this.data.has(key)) {
      return Promise.resolve(this.data.get(key));
    }

    const existing = this.inFlightData.get(requestKey);
    if (existing && !bypassCache) {
      if (updateActiveData) {
        return existing.then((pageData) => {
          this.data.set(key, pageData);
          return pageData;
        });
      }
      return existing;
    }

    const promise = loadPageData(requestKey, pageManifest)
      .then((pageData) => {
        if (isSSR) {
          if (this.ssrCacheConfig.enabled) {
            if (isCacheableSSRData(pageData)) {
              this.setSSRCacheEntry(requestKey, pageData);
            } else {
              this.ssrCache.delete(requestKey);
            }
          }
          if (updateActiveData) {
            this.data.set(key, pageData);
          }
        } else {
          this.data.set(key, pageData);
        }
        return pageData;
      })
      .finally(() => {
        if (this.inFlightData.get(requestKey) === promise) {
          this.inFlightData.delete(requestKey);
        }
      });

    this.inFlightData.set(requestKey, promise);
    return promise;
  }

  async prefetch(url: string) {
    const parsed = new URL(
      url,
      isServerSide ? 'http://localhost' : window.location.origin,
    );
    const key = normalizeRouteKey(stripBase(parsed.pathname));
    const page = this.findPage(key);
    if (page?.renderMode === 'ssr') {
      this.preload(page);
      if (this.ssrCacheConfig.enabled && this.ssrCacheConfig.prefetch) {
        await this.fetchPageDataDeduped(key, `${key}${parsed.search}`, page, {
          updateActiveData: false,
        });
      }
      return;
    }
    await this.fetchPageDataDeduped(key, `${key}${parsed.search}`, page);
  }

  getHref(page: PageManifest): string | undefined {
    if (import.meta.env.DEV) {
      return joinBase(`.sendary/${page.buildPath.replace(/\\/g, '/')}`);
    }

    const pageMap = window.__SENDARY_PAGEMAP__;

    for (const pageMapKey in pageMap) {
      if (
        isSamePathClient(removeExtension(pageMapKey), removeExtension(page.originalPath))
      ) {
        return joinBase(pageMap[pageMapKey]);
      }
    }
  }

  preload(page: PageManifest) {
    const href = this.getHref(page);

    if (!href) return;

    const existingLinks = document.getElementsByTagName('link');

    for (const link of [...existingLinks]) {
      if (link.href === new URL(href, window.location.origin).href) return;
    }

    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = href;
    document.head.appendChild(link);
  }

  preloadAllPages() {
    for (const route of this.routes) {
      this.preload(route);
    }
  }

  async loadLayout(layoutKey: string = '[layout]') {
    if (layoutKey === '[layout]' && this.layout) return this.layout;
    if (this.layouts[layoutKey]) return this.layouts[layoutKey];

    const loaded = pages[layoutKey] ? await pages[layoutKey]() : { _page: DefaultLayout };

    this.layouts[layoutKey] = loaded;
    if (layoutKey === '[layout]') {
      this.layout = loaded;
    }

    return loaded;
  }

  async loadLayouts(layoutKeys: string[] = []) {
    await this.loadLayout('[layout]');
    await Promise.all(layoutKeys.map((key) => this.loadLayout(key)));
  }

  async loadError() {
    if (this.error) return this.error;

    this.error = pages['[error]'] ? await pages['[error]']() : { _page: DefaultError };

    return this.error;
  }

  stripBase(url: string) {
    return stripBase(url);
  }

  findPage(url: string) {
    return findPageDev(normalizeRouteKey(stripBase(url)), this.routes);
  }

  async goto(
    href: string,
    options?: {
      bypassCache?: boolean;
      skipData?: boolean;
      isInitialNavigation?: boolean;
    },
  ) {
    this.hook.dispatchEvent(new Event('load:start'));

    const parsed = new URL(href, window.location.origin);
    const key = normalizeRouteKey(stripBase(parsed.pathname));
    const fullTarget = `${key}${parsed.search}`;
    const page = this.findPage(key);

    if (!page) {
      await Promise.all([this.loadLayout(), this.loadError()]);
      this.hook.dispatchEvent(new Event('load:end'));
      return;
    }

    const pageModule = this.loadedModules.has(page.path)
      ? Promise.resolve(this.loadedModules.get(page.path))
      : pages[page.path]().then((module) => {
          this.loadedModules.set(page.path, module);
          return module;
        });
    const data = this.fetchPageDataDeduped(key, fullTarget, page, {
      bypassCache: options?.bypassCache,
      skipData: options?.skipData,
      isInitialNavigation: options?.isInitialNavigation,
    });

    const [, , loadedModule, loadedData] = await Promise.all([
      this.loadLayouts(page.layouts ?? []),
      this.loadError(),
      pageModule,
      data,
    ]);

    this.modules[page.path] = loadedModule;
    this.hook.dispatchEvent(new Event('load:end'));

    if (loadedData?.redirect && typeof window !== 'undefined') {
      if (typeof window.location?.assign === 'function') {
        window.location.assign(loadedData.redirect);
      }
      return { modules: this.modules, data: loadedData };
    }

    if (loadedData?.status === 404) {
      return;
    }

    return { modules: this.modules, data: loadedData };
  }
}

const existingBrowserRouter =
  !isServerSide && (window as any)._sendary_router
    ? ((window as any)._sendary_router as unknown as Router)
    : null;

export const router: Router =
  existingBrowserRouter ??
  new Router(sendaryManifest.PAGES_MANIFEST, sendaryManifest.SSR_CACHE_CONFIG);

export function preloadAllPages() {
  if (!isServerSide) {
    router.preloadAllPages();
  }
}

if (!isServerSide && !existingBrowserRouter) {
  historyStore.setPopStateHandler((href) => {
    void router.handlePopState(href);
  });
  window._sendary_router = router as any as import('$sendary-router').Router;
  window._sendary_useRouter =
    useRouter as any as typeof import('$sendary-router').useRouter;
}

declare global {
  interface Window {
    _sendary_router: import('$sendary-router').Router;
    _sendary_useRouter: typeof import('$sendary-router').useRouter;
  }
}
