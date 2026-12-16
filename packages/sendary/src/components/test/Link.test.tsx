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
  let mockRouter: any;
  let mockSendaryRouter: any;

  beforeEach(() => {
    mockRouter = {
      push: vi.fn(),
      replace: vi.fn(),
    };
    mockSendaryRouter = {
      findPage: vi.fn(),
      goto: vi.fn().mockResolvedValue({}),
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
      _sendary_useRouter: () => mockRouter,
      _sendary_router: mockSendaryRouter,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (global as any).window;
  });

  it('navigates via sendary router when target page exists', async () => {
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
    expect(mockSendaryRouter.goto).toHaveBeenCalledWith('/about');
    expect(mockRouter.push).toHaveBeenCalledWith('/about');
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
    expect(mockSendaryRouter.goto).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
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
    expect(mockSendaryRouter.goto).toHaveBeenCalledWith('/non-existent');
    expect(mockRouter.push).toHaveBeenCalledWith('/non-existent');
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

    expect(mockSendaryRouter.goto).toHaveBeenCalledWith('/error-page');
    expect(mockRouter.push).toHaveBeenCalledWith('/error-page');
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
    expect(mockSendaryRouter.goto).not.toHaveBeenCalled();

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
});
