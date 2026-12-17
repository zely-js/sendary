import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockPages: Record<string, () => Promise<any>> = {};
const mockManifest: any[] = [];

vi.mock('$sendary-manifest', () => ({
  get PAGES_MANIFEST() {
    return mockManifest;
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
});
