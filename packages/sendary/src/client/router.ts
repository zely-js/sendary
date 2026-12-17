import { PAGES_MANIFEST as manifest, PageManifest } from '$sendary-manifest';
import pages from '$sendary-pages';
import React from 'react';
import { isSamePathClient, removeExtension } from '~/utils/clientPath';
import { normalizeRouteKey } from '~/utils/url';
import { matchUrlToRoute } from '~/utils/params';
import { findPage as findPageDev } from '~/utils/find';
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
  const raw = (import.meta as any).env?.BASE_URL || '/';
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

export function useRouter() {
  const location = useLocation();
  return {
    location,
    push: (path: string) => router.push(path),
    replace: (path: string) => router.replace(path),
  };
}

export function useParams() {
  if (isServerSide) {
    return getSSRData()?.params || {};
  }

  const location = usePathname();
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

  inFlightData: Map<string, Promise<any>> = new Map();

  loadedModules: Map<string, any> = new Map();

  hook: EventTarget;

  viewTransitions = false;

  private navigationId = 0;

  private scrollPositions = new Map<string, { x: number; y: number }>();

  private lastNavigationType: 'push' | 'replace' | 'pop' = 'push';

  private inlineHydrationKey: string | null = null;

  constructor(routes: PageManifest[]) {
    this.hook = new EventTarget();
    this.routes = routes;

    const inlineData = readInlinePageData();
    if (inlineData && typeof inlineData.path === 'string') {
      const normalized = normalizeRouteKey(inlineData.path);
      this.inlineHydrationKey = normalized;
      this.data.set(normalized, {
        props: inlineData.props ?? {},
        ...(inlineData.status !== undefined ? { status: inlineData.status } : {}),
      });
    }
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

  async push(path: string, options?: { viewTransition?: boolean }): Promise<void> {
    if (isServerSide) return;

    const useVT = options?.viewTransition ?? this.viewTransitions;
    this.saveScrollPosition();
    this.lastNavigationType = 'push';

    if (path.startsWith('#')) {
      historyStore.push(path, useVT);
      return;
    }

    const navId = ++this.navigationId;
    await this.goto(path);
    if (navId !== this.navigationId) return;

    historyStore.push(path, useVT);
  }

  async replace(path: string, options?: { viewTransition?: boolean }): Promise<void> {
    if (isServerSide) return;

    const useVT = options?.viewTransition ?? this.viewTransitions;
    this.lastNavigationType = 'replace';

    if (path.startsWith('#')) {
      historyStore.replace(path, useVT);
      return;
    }

    const navId = ++this.navigationId;
    await this.goto(path);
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
  ): Promise<any> {
    const isSSR = pageManifest?.renderMode === 'ssr';

    if (isSSR) {
      if (this.inlineHydrationKey === key && this.data.has(key)) {
        this.inlineHydrationKey = null;
        return Promise.resolve(this.data.get(key));
      }
    } else if (this.data.has(key)) {
      return Promise.resolve(this.data.get(key));
    }

    const requestKey = fullTarget ?? key;
    const existing = this.inFlightData.get(requestKey);
    if (existing) {
      return existing;
    }

    const promise = loadPageData(requestKey, pageManifest)
      .then((pageData) => {
        this.data.set(key, pageData);
        return pageData;
      })
      .finally(() => {
        this.inFlightData.delete(requestKey);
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

  findPage(url: string) {
    return findPageDev(normalizeRouteKey(stripBase(url)), this.routes);
  }

  async goto(href: string) {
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
    const data = this.fetchPageDataDeduped(key, fullTarget, page);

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

export const router = new Router(manifest);

if (!isServerSide) {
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
