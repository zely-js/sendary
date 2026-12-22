import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { Link } from '../Link';

describe('<Link /> SSR', () => {
  it('renders an anchor tag with href and children', () => {
    const html = renderToStaticMarkup(<Link href="/about">About Us</Link>);
    expect(html).toContain('<a href="/about">About Us</a>');
  });

  it('pushes preload entry when preload is true during SSR', () => {
    (global as any).__SENDARY_SSR_DATA__ = {
      head: [],
    };

    renderToStaticMarkup(
      <Link href="/about" preload>
        About
      </Link>,
    );

    expect((global as any).__SENDARY_SSR_DATA__.head).toContainEqual({
      type: 'preload-data-link',
      data: '/about',
    });

    delete (global as any).__SENDARY_SSR_DATA__;
  });
});

describe('<Link /> Client Navigation', () => {
  let mockSendaryRouter: any;
  let mockUseRouter: any;

  beforeEach(() => {
    mockUseRouter = vi.fn(() => {
      throw new Error(
        'Invalid hook call. Hooks can only be called inside of the body of a function component.',
      );
    });
    mockSendaryRouter = {
      findPage: vi.fn(),
      goto: vi.fn().mockResolvedValue({}),
      push: vi.fn().mockResolvedValue(undefined),
      prefetch: vi.fn().mockResolvedValue(undefined),
    };

    // Set up mock window
    (global as any).window = {
      location: {
        href: 'http://localhost:3000/',
        origin: 'http://localhost:3000',
        pathname: '/',
        search: '',
        hash: '',
      },
      _sendary_useRouter: mockUseRouter,
      _sendary_router: mockSendaryRouter,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (global as any).window;
  });

  it('navigates via sendary router without calling _sendary_useRouter hook', async () => {
    mockSendaryRouter.findPage.mockReturnValue({
      path: '/about/index.tsx',
      regexp: /^\/about$/,
      params: [],
    });

    const element = Link({
      href: '/about',
      children: 'About',
    });

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();

    await element.props.onClick({
      defaultPrevented: false,
      preventDefault,
      stopPropagation,
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(mockUseRouter).not.toHaveBeenCalled();
    expect(mockSendaryRouter.push).toHaveBeenCalledWith('/about');
    expect(mockSendaryRouter.goto).not.toHaveBeenCalled();
  });

  it('navigates directly if external domain', async () => {
    const element = Link({
      href: 'https://example.com/other',
      children: 'External',
    });

    const preventDefault = vi.fn();

    await element.props.onClick({
      defaultPrevented: false,
      preventDefault,
      stopPropagation: vi.fn(),
    });

    expect(preventDefault).not.toHaveBeenCalled();
    expect(global.window.location.href).toBe('https://example.com/other');
    expect(mockSendaryRouter.push).not.toHaveBeenCalled();
    expect(mockSendaryRouter.goto).not.toHaveBeenCalled();
  });

  it('fetches asset when page does not exist; if 200, navigates to asset', async () => {
    mockSendaryRouter.findPage.mockReturnValue(null);

    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
    });
    (global as any).fetch = mockFetch;

    const element = Link({
      href: '/assets/sample.pdf',
      children: 'Download PDF',
    });

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();

    await element.props.onClick({
      defaultPrevented: false,
      preventDefault,
      stopPropagation,
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:3000/assets/sample.pdf');
    expect(global.window.location.href).toBe('/assets/sample.pdf');
    expect(mockSendaryRouter.push).not.toHaveBeenCalled();
    expect(mockSendaryRouter.goto).not.toHaveBeenCalled();
  });

  it('fetches asset when page does not exist; if 404, shows 404 page', async () => {
    mockSendaryRouter.findPage.mockReturnValue(null);

    const mockFetch = vi.fn().mockResolvedValue({
      status: 404,
      ok: false,
    });
    (global as any).fetch = mockFetch;

    const element = Link({
      href: '/non-existent',
      children: 'Broken Link',
    });

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();

    await element.props.onClick({
      defaultPrevented: false,
      preventDefault,
      stopPropagation,
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:3000/non-existent');
    expect(mockUseRouter).not.toHaveBeenCalled();
    expect(mockSendaryRouter.push).toHaveBeenCalledWith('/non-existent');
  });

  it('fetches asset when page does not exist; if fetch fails, shows 404 page', async () => {
    mockSendaryRouter.findPage.mockReturnValue(null);

    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
    (global as any).fetch = mockFetch;

    const element = Link({
      href: '/error-page',
      children: 'Error Link',
    });

    await element.props.onClick({
      defaultPrevented: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });

    expect(mockUseRouter).not.toHaveBeenCalled();
    expect(mockSendaryRouter.push).toHaveBeenCalledWith('/error-page');
  });

  it('does not prefetch during render; prefetches on hover/focus and ignores middle-click or download (PERF-03)', async () => {
    mockSendaryRouter.findPage.mockReturnValue({
      path: '/about.tsx',
      regexp: /^\/about$/,
      params: [],
    });

    const element = Link({
      href: '/about',
      children: 'About',
    });

    // No prefetch storm during render
    expect(mockSendaryRouter.prefetch).not.toHaveBeenCalled();

    // Hover triggers prefetch
    element.props.onMouseEnter({});
    expect(mockSendaryRouter.prefetch).toHaveBeenCalledWith('/about');

    // Middle-click is ignored
    const preventDefault = vi.fn();
    await element.props.onClick({
      button: 1,
      defaultPrevented: false,
      preventDefault,
      stopPropagation: vi.fn(),
    });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(mockSendaryRouter.push).not.toHaveBeenCalled();

    // Download links are ignored
    const downloadEl = Link({
      href: '/about',
      download: true,
      children: 'Download',
    });
    await downloadEl.props.onClick({
      button: 0,
      defaultPrevented: false,
      preventDefault,
      stopPropagation: vi.fn(),
    });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('uses a single shared IntersectionObserver for viewport prefetching across re-renders', () => {
    const observeMock = vi.fn();
    const unobserveMock = vi.fn();
    let observerCtorCount = 0;

    (global as any).IntersectionObserver = vi.fn(() => {
      observerCtorCount += 1;
      return {
        observe: observeMock,
        unobserve: unobserveMock,
        disconnect: vi.fn(),
      };
    });

    try {
      mockSendaryRouter.findPage.mockReturnValue({
        path: '/about.tsx',
        regexp: /^\/about$/,
        params: [],
      });

      const fakeEl = {} as HTMLAnchorElement;
      const el1 = Link({ href: '/about', prefetch: 'viewport', children: 'About' });
      const el2 = Link({ href: '/about', prefetch: 'viewport', children: 'About' });

      el1.props.ref(fakeEl);
      el2.props.ref(fakeEl);

      expect(observerCtorCount).toBe(1);
      expect(observeMock).toHaveBeenCalledTimes(2);
    } finally {
      delete (global as any).IntersectionObserver;
    }
  });
});
