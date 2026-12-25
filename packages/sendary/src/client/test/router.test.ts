import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockPages: Record<string, () => Promise<any>> = {};
const mockManifest: any[] = [];
let mockSSRCacheConfig: any = undefined;

vi.mock('$sendary-manifest', () => ({
  get PAGES_MANIFEST() {
    return mockManifest;
  },
  get SSR_CACHE_CONFIG() {
    return mockSSRCacheConfig;
  },
}));

vi.mock('$sendary-pages', () => ({
  default: mockPages,
}));

describe('client router navigation (IMP-02)', () => {
  let popstateListeners: Array<() => void>;
  let pushStateSpy: ReturnType<typeof vi.fn>;
  let replaceStateSpy: ReturnType<typeof vi.fn>;
  let currentPath: string;

  beforeEach(() => {
    vi.resetModules();
    popstateListeners = [];
    currentPath = '/';

    pushStateSpy = vi.fn((_state: any, _title: string, url?: string | URL | null) => {
      if (typeof url === 'string') {
        currentPath = url;
      }
    });
    replaceStateSpy = vi.fn((_state: any, _title: string, url?: string | URL | null) => {
      if (typeof url === 'string') {
        currentPath = url;
      }
    });

    (global as any).document = {
      getElementById: () => null,
      getElementsByTagName: () => [],
      createElement: () => ({}),
      head: { appendChild: vi.fn() },
    };

    (global as any).history = {
      pushState: pushStateSpy,
      replaceState: replaceStateSpy,
    };

    (global as any).location = {
      hash: '',
    };

    (global as any).window = {
      location: {
        get origin() {
          return 'http://localhost:3000';
        },
        get href() {
          return `http://localhost:3000${currentPath}`;
        },
        get pathname() {
          return currentPath.split('?')[0].split('#')[0];
        },
        get search() {
          const q = currentPath.indexOf('?');
          return q === -1 ? '' : currentPath.slice(q).split('#')[0];
        },
        get hash() {
          const h = currentPath.indexOf('#');
          return h === -1 ? '' : currentPath.slice(h);
        },
      },
      addEventListener: (event: string, listener: () => void) => {
        if (event === 'popstate') popstateListeners.push(listener);
      },
    };

    mockManifest.length = 0;
    mockSSRCacheConfig = undefined;
    for (const k of Object.keys(mockPages)) delete mockPages[k];
  });

  afterEach(() => {
    delete (global as any).window;
    delete (global as any).document;
    delete (global as any).history;
    delete (global as any).location;
    vi.restoreAllMocks();
  });

  it('loads route module and data via goto() before committing router.push() and router.replace()', async () => {
    const order: string[] = [];
    mockManifest.push({
      path: '/about.tsx',
      originalPath: '/about.tsx',
      regexp: /^\/about$/,
      params: [],
      buildPath: 'client/about.js',
      buildServerPath: 'server/about.mjs',
    });
    mockPages['/about.tsx'] = async () => {
      order.push('load-module');
      return { _page: () => null };
    };
    (global as any).fetch = vi.fn().mockResolvedValue({
      json: async () => {
        order.push('load-data');
        return { props: { ok: true }, status: 200 };
      },
    });

    const { router } = await import('../router');

    const origPush = history.pushState;
    history.pushState = function (...args: any[]) {
      order.push('pushState');
      return origPush.apply(history, args as any);
    };

    await router.push('/about');

    expect(router.modules['/about.tsx']).toBeDefined();
    expect(order.indexOf('load-module')).toBeLessThan(order.indexOf('pushState'));
    expect(pushStateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ __sendaryKey: expect.any(String) }),
      '',
      '/about',
    );

    await router.replace('/about?tab=1');
    expect(replaceStateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ __sendaryKey: expect.any(String) }),
      '',
      '/about?tab=1',
    );
  });

  it('cancels stale in-flight navigation when a newer push starts', async () => {
    let resolveSlow!: () => void;
    const slowReady = new Promise<void>((r) => {
      resolveSlow = r;
    });

    mockManifest.push(
      {
        path: '/slow.tsx',
        originalPath: '/slow.tsx',
        regexp: /^\/slow$/,
        params: [],
        buildPath: 'client/slow.js',
        buildServerPath: 'server/slow.mjs',
      },
      {
        path: '/fast.tsx',
        originalPath: '/fast.tsx',
        regexp: /^\/fast$/,
        params: [],
        buildPath: 'client/fast.js',
        buildServerPath: 'server/fast.mjs',
      },
    );

    mockPages['/slow.tsx'] = async () => {
      await slowReady;
      return { _page: () => 'slow' };
    };
    mockPages['/fast.tsx'] = async () => ({ _page: () => 'fast' });

    (global as any).fetch = vi.fn().mockResolvedValue({
      json: async () => ({ props: {}, status: 200 }),
    });

    const { router } = await import('../router');

    const slowNav = router.push('/slow');
    const fastNav = router.push('/fast');

    await fastNav;
    expect(currentPath).toBe('/fast');

    resolveSlow();
    await slowNav;

    // Stale /slow navigation must not overwrite /fast
    expect(currentPath).toBe('/fast');
    expect(pushStateSpy).toHaveBeenCalledTimes(1);
    expect(pushStateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ __sendaryKey: expect.any(String) }),
      '',
      '/fast',
    );
  });

  it('loads target route on popstate before committing the new location', async () => {
    let resolveBack!: () => void;
    const backReady = new Promise<void>((r) => {
      resolveBack = r;
    });

    mockManifest.push({
      path: '/back.tsx',
      originalPath: '/back.tsx',
      regexp: /^\/back$/,
      params: [],
      buildPath: 'client/back.js',
      buildServerPath: 'server/back.mjs',
    });
    mockPages['/back.tsx'] = async () => {
      await backReady;
      return { _page: () => 'back' };
    };
    (global as any).fetch = vi.fn().mockResolvedValue({
      json: async () => ({ props: {}, status: 200 }),
    });

    const { router } = await import('../router');

    // Simulate browser back button changing window.location before popstate fires
    currentPath = '/back';
    expect(popstateListeners.length).toBeGreaterThan(0);

    for (const listener of popstateListeners) listener();

    // Module not yet loaded
    expect(router.modules['/back.tsx']).toBeUndefined();

    resolveBack();
    await new Promise((r) => setTimeout(r, 10));

    expect(router.modules['/back.tsx']).toBeDefined();
  });

  it('deduplicates concurrent in-flight prefetch requests for the same URL (PERF-03)', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ json: async () => ({ props: { ok: true }, status: 200 }) }),
              10,
            ),
          ),
      );
    (global as any).fetch = fetchMock;

    const { router } = await import('../router');

    await Promise.all([
      router.prefetch('/dedupe'),
      router.prefetch('/dedupe/'),
      router.prefetch('/dedupe'),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(router.data.get('/dedupe')).toEqual({ props: { ok: true }, status: 200 });
  });

  it('restores scroll position on popstate and invokes View Transitions API when enabled (FEAT-10)', async () => {
    const scrollToSpy = vi.fn();
    const startViewTransitionSpy = vi.fn((cb: () => void) => cb());
    const scrollIntoViewSpy = vi.fn();

    (global as any).window.scrollX = 0;
    (global as any).window.scrollY = 420;
    (global as any).window.scrollTo = scrollToSpy;
    (global as any).document.startViewTransition = startViewTransitionSpy;
    (global as any).document.getElementById = (id: string) =>
      id === 'section-2' ? { scrollIntoView: scrollIntoViewSpy } : null;

    mockManifest.push({
      path: '/next.tsx',
      originalPath: '/next.tsx',
      regexp: /^\/next$/,
      params: [],
      buildPath: 'client/next.js',
      buildServerPath: 'server/next.mjs',
    });
    mockPages['/next.tsx'] = async () => ({ _page: () => null });
    (global as any).fetch = vi.fn().mockResolvedValue({
      json: async () => ({ props: {}, status: 200 }),
    });

    const { router } = await import('../router');

    // Push with viewTransition enabled saves scrollY=420 for '/'
    await router.push('/next', { viewTransition: true });
    expect(startViewTransitionSpy).toHaveBeenCalledTimes(1);

    // Hash scroll target works
    router.restoreScrollPosition('#section-2');
    expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);

    // Simulate popstate back to '/'
    currentPath = '/';
    await router.handlePopState('http://localhost:3000/');
    router.restoreScrollPosition('');
    expect(scrollToSpy).toHaveBeenCalledWith({ left: 0, top: 420, behavior: 'instant' });
  });

  it('refetches SSR routes on navigation, reuses initial inline hydration data once, and skips SSR data on prefetch', async () => {
    mockManifest.push({
      path: '/users/[id].tsx',
      originalPath: '/users/[id].tsx',
      regexp: /^\/users\/([^/]+)\/?$/,
      params: ['id'],
      buildPath: 'client/users/[id].js',
      buildServerPath: 'server/users/[id].mjs',
      renderMode: 'ssr',
    });
    mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });

    let fetchCount = 0;
    const fetchMock = vi.fn(async () => {
      fetchCount += 1;
      return {
        json: async () => ({ props: { visit: fetchCount }, status: 200 }),
      };
    });
    (global as any).fetch = fetchMock;

    // Seed inline SSR hydration payload for /users/1
    (global as any).document.getElementById = (id: string) =>
      id === '__SENDARY_DATA__'
        ? { textContent: JSON.stringify({ path: '/users/1', props: { visit: 0 } }) }
        : null;

    const { router } = await import('../router');

    // First hydration goto consumes inline data without hitting network
    await router.goto('http://localhost:3000/users/1');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.data.get('/users/1')).toEqual({ props: { visit: 0 } });

    // Prefetching an SSR route does NOT invoke data fetch
    await router.prefetch('/users/1');
    expect(fetchMock).not.toHaveBeenCalled();

    // Navigating again to the SSR route fetches fresh data
    await router.push('/users/1?tab=activity');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(router.data.get('/users/1')).toEqual({ props: { visit: 1 }, status: 200 });

    await router.push('/users/1?tab=posts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(router.data.get('/users/1')).toEqual({ props: { visit: 2 }, status: 200 });
  });

  it('caches SSR pages by pathname + query string within TTL and seeds initial inline hydration data', async () => {
    mockSSRCacheConfig = { ttl: 10_000 };
    mockManifest.push(
      {
        path: '/users/[id].tsx',
        originalPath: '/users/[id].tsx',
        regexp: /^\/users\/([^/]+)\/?$/,
        params: ['id'],
        buildPath: 'client/users/[id].js',
        buildServerPath: 'server/users/[id].mjs',
        renderMode: 'ssr',
      },
      {
        path: '/about.tsx',
        originalPath: '/about.tsx',
        regexp: /^\/about$/,
        params: [],
        buildPath: 'client/about.js',
        buildServerPath: 'server/about.mjs',
      },
    );
    mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });
    mockPages['/about.tsx'] = async () => ({ _page: () => 'about' });

    let fetchCount = 0;
    const fetchMock = vi.fn(async (url: string) => {
      fetchCount += 1;
      return {
        json: async () => ({ props: { visit: fetchCount, url }, status: 200 }),
      };
    });
    (global as any).fetch = fetchMock;

    currentPath = '/users/1';
    (global as any).document.getElementById = (id: string) =>
      id === '__SENDARY_DATA__'
        ? { textContent: JSON.stringify({ path: '/users/1', props: { visit: 0 } }) }
        : null;

    const { router } = await import('../router');

    // Initial hydration seeds SSR cache for /users/1
    await router.goto('http://localhost:3000/users/1');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.ssrCache.has('/users/1')).toBe(true);

    // Navigate away and back to /users/1 -> served from SSR cache
    await router.push('/about');
    const fetchesAfterAbout = fetchMock.mock.calls.length;
    await router.push('/users/1');
    expect(fetchMock).toHaveBeenCalledTimes(fetchesAfterAbout);
    expect(router.data.get('/users/1')).toEqual({ props: { visit: 0 } });

    // Different query strings are cached independently
    await router.push('/users/1?tab=activity');
    expect(fetchMock).toHaveBeenCalledTimes(fetchesAfterAbout + 1);
    const activityData = router.data.get('/users/1');

    await router.push('/users/1?tab=posts');
    expect(fetchMock).toHaveBeenCalledTimes(fetchesAfterAbout + 2);
    const postsData = router.data.get('/users/1');
    expect(postsData).not.toEqual(activityData);

    // Returning to ?tab=activity hits cache and restores its props
    await router.push('/users/1?tab=activity');
    expect(fetchMock).toHaveBeenCalledTimes(fetchesAfterAbout + 2);
    expect(router.data.get('/users/1')).toEqual(activityData);
  });

  it('expires SSR cache entries after TTL and evicts least-recently-used entries beyond maxEntries', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      mockSSRCacheConfig = { ttl: 5_000, maxEntries: 2 };
      mockManifest.push({
        path: '/users/[id].tsx',
        originalPath: '/users/[id].tsx',
        regexp: /^\/users\/([^/]+)\/?$/,
        params: ['id'],
        buildPath: 'client/users/[id].js',
        buildServerPath: 'server/users/[id].mjs',
        renderMode: 'ssr',
      });
      mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });

      let fetchCount = 0;
      const fetchMock = vi.fn(async () => {
        fetchCount += 1;
        return {
          json: async () => ({ props: { visit: fetchCount }, status: 200 }),
        };
      });
      (global as any).fetch = fetchMock;

      const { router } = await import('../router');

      await router.push('/users/1');
      await router.push('/users/2');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // Access /users/1 to refresh its LRU recency before inserting /users/3
      await router.push('/users/1');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // /users/3 evicts /users/2 (least recently used)
      await router.push('/users/3');
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(router.ssrCache.has('/users/1')).toBe(true);
      expect(router.ssrCache.has('/users/2')).toBe(false);
      expect(router.ssrCache.has('/users/3')).toBe(true);

      // Advance past TTL -> /users/1 must refetch
      vi.advanceTimersByTime(6_000);
      await router.push('/users/1');
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(router.data.get('/users/1')).toEqual({ props: { visit: 4 }, status: 200 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports staleWhileRevalidate background refresh and notifies data subscribers', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      mockSSRCacheConfig = { ttl: 1_000, staleWhileRevalidate: true };
      mockManifest.push({
        path: '/users/[id].tsx',
        originalPath: '/users/[id].tsx',
        regexp: /^\/users\/([^/]+)\/?$/,
        params: ['id'],
        buildPath: 'client/users/[id].js',
        buildServerPath: 'server/users/[id].mjs',
        renderMode: 'ssr',
      });
      mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });

      let resolveBg!: (value: any) => void;
      let call = 0;
      const fetchMock = vi.fn(() => {
        call += 1;
        if (call === 1) {
          return Promise.resolve({
            json: async () => ({ props: { version: 1 }, status: 200 }),
          });
        }
        return new Promise((resolve) => {
          resolveBg = resolve;
        });
      });
      (global as any).fetch = fetchMock;

      const { router } = await import('../router');
      const dataListener = vi.fn();
      const unsubscribe = router.subscribeData(dataListener);

      await router.push('/users/1');
      expect(router.data.get('/users/1')).toEqual({ props: { version: 1 }, status: 200 });

      // Expire the entry
      vi.advanceTimersByTime(2_000);

      // Push resolves immediately with stale data while revalidating in background
      await router.push('/users/1');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(router.data.get('/users/1')).toEqual({ props: { version: 1 }, status: 200 });

      // Complete background revalidation
      resolveBg({
        json: async () => ({ props: { version: 2 }, status: 200 }),
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(router.data.get('/users/1')).toEqual({ props: { version: 2 }, status: 200 });
      expect(dataListener).toHaveBeenCalledTimes(1);
      expect(router.getDataVersion()).toBe(1);
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it('prefetches SSR data into cache when ssrCache.prefetch is true without mutating active page data', async () => {
    mockSSRCacheConfig = { enabled: true, prefetch: true, ttl: 10_000 };
    mockManifest.push({
      path: '/users/[id].tsx',
      originalPath: '/users/[id].tsx',
      regexp: /^\/users\/([^/]+)\/?$/,
      params: ['id'],
      buildPath: 'client/users/[id].js',
      buildServerPath: 'server/users/[id].mjs',
      renderMode: 'ssr',
    });
    mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });

    const fetchMock = vi.fn(async (url: string) => ({
      json: async () => ({
        props: { tab: url.includes('posts') ? 'posts' : 'overview' },
        status: 200,
      }),
    }));
    (global as any).fetch = fetchMock;

    const { router } = await import('../router');

    await router.push('/users/1?tab=overview');
    expect(router.data.get('/users/1')).toEqual({
      props: { tab: 'overview' },
      status: 200,
    });

    // Prefetch another query variant of the same route
    await router.prefetch('/users/1?tab=posts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Active page data for /users/1 must remain 'overview'
    expect(router.data.get('/users/1')).toEqual({
      props: { tab: 'overview' },
      status: 200,
    });
    expect(router.ssrCache.has('/users/1?tab=posts')).toBe(true);

    // Navigating to the prefetched URL hits cache with zero new fetches
    await router.push('/users/1?tab=posts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(router.data.get('/users/1')).toEqual({
      props: { tab: 'posts' },
      status: 200,
    });
  });

  it('supports invalidateCache, clearCache, bypassCache, and never caches redirects or error statuses', async () => {
    mockSSRCacheConfig = true;
    mockManifest.push({
      path: '/users/[id].tsx',
      originalPath: '/users/[id].tsx',
      regexp: /^\/users\/([^/]+)\/?$/,
      params: ['id'],
      buildPath: 'client/users/[id].js',
      buildServerPath: 'server/users/[id].mjs',
      renderMode: 'ssr',
    });
    mockPages['/users/[id].tsx'] = async () => ({ _page: () => 'user' });

    let responseMode: 'ok' | '404' | '500' | 'redirect' = 'ok';
    let fetchCount = 0;
    const fetchMock = vi.fn(async () => {
      fetchCount += 1;
      if (responseMode === '404') {
        return { json: async () => ({ props: {}, status: 404 }) };
      }
      if (responseMode === '500') {
        return { json: async () => ({ props: {}, status: 500 }) };
      }
      if (responseMode === 'redirect') {
        return { json: async () => ({ props: {}, status: 302, redirect: '/login' }) };
      }
      return { json: async () => ({ props: { visit: fetchCount }, status: 200 }) };
    });
    (global as any).fetch = fetchMock;

    const { router } = await import('../router');

    await router.push('/users/1');
    await router.push('/users/1?tab=a');
    await router.push('/users/1?tab=b');
    await router.push('/users/2');
    expect(router.ssrCache.size).toBe(4);

    // Exact query invalidation
    router.invalidateCache('/users/1?tab=a');
    expect(router.ssrCache.has('/users/1?tab=a')).toBe(false);
    expect(router.ssrCache.has('/users/1?tab=b')).toBe(true);
    expect(router.ssrCache.has('/users/1')).toBe(true);

    // Pathname invalidation removes base path and all query variants
    router.invalidateCache('/users/1');
    expect(router.ssrCache.has('/users/1')).toBe(false);
    expect(router.ssrCache.has('/users/1?tab=b')).toBe(false);
    expect(router.ssrCache.has('/users/2')).toBe(true);

    // bypassCache forces refetch and refreshes cached entry
    const beforeBypass = fetchMock.mock.calls.length;
    await router.push('/users/2', { bypassCache: true });
    expect(fetchMock).toHaveBeenCalledTimes(beforeBypass + 1);
    expect(router.ssrCache.get('/users/2')?.data).toEqual({
      props: { visit: beforeBypass + 1 },
      status: 200,
    });

    // RegExp invalidation
    router.invalidateCache(/^\/users\/2/);
    expect(router.ssrCache.size).toBe(0);

    // Non-cacheable responses (404, 500, redirect) must not be cached
    responseMode = '404';
    await router.push('/users/404');
    expect(router.ssrCache.has('/users/404')).toBe(false);

    responseMode = '500';
    await router.push('/users/500');
    expect(router.ssrCache.has('/users/500')).toBe(false);

    responseMode = 'redirect';
    await router.push('/users/redir');
    expect(router.ssrCache.has('/users/redir')).toBe(false);
  });

  it('supports skipData navigation option and ssrCache.clientNavigation skip/background modes', async () => {
    mockManifest.push({
      path: '/c/[id].tsx',
      originalPath: '/c/[id].tsx',
      regexp: /^\/c\/([^/]+)\/?$/,
      params: ['id'],
      buildPath: 'client/c/[id].js',
      buildServerPath: 'server/c/[id].mjs',
      renderMode: 'ssr',
    });
    mockPages['/c/[id].tsx'] = async () => ({ _page: () => 'chat' });

    let resolveBg!: (value: any) => void;
    const fetchMock = vi.fn(() => {
      return new Promise((resolve) => {
        resolveBg = resolve;
      });
    });
    (global as any).fetch = fetchMock;

    const { router } = await import('../router');

    // Explicit skipData avoids network fetch entirely
    await router.push('/c/1', { skipData: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.data.get('/c/1')).toEqual({ props: {} });

    // clientNavigation: 'skip' avoids /_sendary/data on SPA push
    router.configureSSRCache({ clientNavigation: 'skip' });
    await router.push('/c/2');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.data.get('/c/2')).toEqual({ props: {} });

    // clientNavigation: 'background' resolves navigation immediately and updates in background
    router.configureSSRCache({ clientNavigation: 'background' });
    const listener = vi.fn();
    const unsub = router.subscribeData(listener);
    await router.push('/c/3');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(router.data.get('/c/3')).toEqual({ props: {} });

    resolveBg({ json: async () => ({ props: { loaded: true }, status: 200 }) });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(router.data.get('/c/3')).toEqual({ props: { loaded: true }, status: 200 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('reuses existing window._sendary_router singleton instead of creating a duplicate instance', async () => {
    const firstMod = await import('../router');
    const firstRouter = firstMod.router;
    expect((global as any).window._sendary_router).toBe(firstRouter);

    vi.resetModules();
    const secondMod = await import('../router');
    expect(secondMod.router).toBe(firstRouter);
    expect((global as any).window._sendary_router).toBe(firstRouter);
  });

  it('strips configured BASE_URL in router.stripBase and useParams()', async () => {
    (globalThis as any).__SENDARY_BASE_URL__ = '/docs/';
    delete (global as any).window._sendary_router;

    try {
      mockManifest.push({
        path: '/users/[id].tsx',
        originalPath: '/users/[id].tsx',
        regexp: /^\/users\/([^/]+)\/?$/,
        params: ['id'],
        buildPath: 'client/users/[id].js',
        buildServerPath: 'server/users/[id].mjs',
      });

      currentPath = '/docs/users/42';
      const { router, useParams } = await import('../router');

      expect(router.stripBase('/docs/users/42')).toBe('/users/42');
      expect(router.findPage('/docs/users/42')?.path).toBe('/users/[id].tsx');

      const React = await import('react');
      const { renderToString } = await import('react-dom/server');
      function Probe() {
        const params = useParams();
        return React.createElement('div', null, params.id);
      }
      const html = renderToString(React.createElement(Probe));
      expect(html).toContain('42');
    } finally {
      delete (globalThis as any).__SENDARY_BASE_URL__;
    }
  });
});

describe('client router SSR context fallback', () => {
  afterEach(() => {
    vi.resetModules();
    delete (globalThis as any).__SENDARY_GET_SSR_CONTEXT__;
    delete (globalThis as any).__SENDARY_SSR_DATA__;
  });

  it('reads pathname and params from AsyncLocalStorage SSR context during SSR', async () => {
    vi.resetModules();
    const prevWindow = (globalThis as any).window;
    delete (globalThis as any).window;

    try {
      const React = await import('react');
      const { renderToString } = await import('react-dom/server');
      const { runWithSSRContext } = await import('~/ssr/context');
      const { usePathname, useParams } = await import('../router');

      function Probe() {
        const pathname = usePathname();
        const params = useParams();
        return React.createElement(
          'div',
          null,
          `${pathname}|${params.category}/${params.slug}`,
        );
      }

      const html = runWithSSRContext(
        {
          pathname: '/docs/why-sendary',
          params: { category: 'docs', slug: 'why-sendary' },
          preload: [],
          head: [],
        },
        () => renderToString(React.createElement(Probe)),
      );

      expect(html).toContain('/docs/why-sendary|docs/why-sendary');
    } finally {
      (globalThis as any).window = prevWindow;
    }
  });

  it('skips network fetches in loadPageData for renderMode === "spa"', async () => {
    const fetchSpy = vi.fn();
    (global as any).fetch = fetchSpy;
    const { loadPageData } = await import('../router');

    const result = await loadPageData('/default/settings', {
      path: '/[project]/settings',
      originalPath: '/[project]/settings',
      regexp: /^\/([^/]+)\/settings$/,
      params: ['project'],
      buildPath: 'client/[project]/settings.js',
      buildServerPath: 'server/[project]/settings.mjs',
      renderMode: 'spa',
    });

    expect(result).toEqual({ props: {} });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
