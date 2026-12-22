import React from 'react';

export type LinkPrefetchStrategy = boolean | 'hover' | 'viewport' | 'eager';

type AnchorBaseProps = Omit<React.ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> & {
  href: string;

  /**
   * Controls when the target page's data is prefetched.
   * - `'hover'` / `true` (default): prefetch on mouse enter or focus
   * - `'viewport'`: prefetch when link enters the viewport
   * - `'eager'`: prefetch on mount
   * - `false`: disable prefetching
   */
  prefetch?: LinkPrefetchStrategy;
  /**
   * Preload the target page's data during SSR.
   */
  preload?: boolean;
  /**
   * Skip fetching `/_sendary/data` (or static data JSON) during this SPA navigation.
   */
  skipData?: boolean;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void | Promise<void>;
};

let sharedViewportObserver: IntersectionObserver | null = null;
const viewportCallbacks = new WeakMap<Element, () => void>();

function getViewportObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null;
  if (!sharedViewportObserver) {
    sharedViewportObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const cb = viewportCallbacks.get(entry.target);
          viewportCallbacks.delete(entry.target);
          sharedViewportObserver?.unobserve(entry.target);
          cb?.();
        }
      },
      { rootMargin: '200px' },
    );
  }
  return sharedViewportObserver;
}

function isExternal(url: string): boolean {
  try {
    const target = new URL(url, window.location.href);
    return target.origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Anchor that navigates between pages without a full reload.
 * https://sendary.vercel.app/docs/link
 */
export function Link({
  href,
  onClick,
  onMouseEnter,
  onFocus,
  prefetch = 'hover',
  preload,
  skipData,
  children,
  ...props
}: AnchorBaseProps) {
  if (typeof window === 'undefined') {
    if (preload) {
      const ssrData =
        (globalThis as any).__SENDARY_GET_SSR_CONTEXT__?.() ??
        (globalThis as any).__SENDARY_SSR_DATA__;
      ssrData?.head.push({ type: 'preload-data-link', data: href });
    }

    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }

  const strategy = prefetch === true ? 'hover' : prefetch;

  const triggerPrefetch = () => {
    if (strategy === false || isExternal(href)) return;
    const sendaryRouter = window._sendary_router;
    const url = new URL(href, window.location.origin);
    if (!sendaryRouter?.findPage || sendaryRouter.findPage(url.pathname)) {
      sendaryRouter?.prefetch?.(url.pathname + url.search);
    }
  };

  const attachRef =
    strategy === 'viewport' || strategy === 'eager'
      ? (el: HTMLAnchorElement | null) => {
          if (!el || isExternal(href)) return;

          if (strategy === 'eager') {
            triggerPrefetch();
            return;
          }

          const observer = getViewportObserver();
          if (!observer) {
            triggerPrefetch();
            return;
          }

          viewportCallbacks.set(el, triggerPrefetch);
          observer.observe(el);
        }
      : undefined;

  const handleMouseEnter = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onMouseEnter?.(e);
    if (strategy === 'hover') {
      triggerPrefetch();
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLAnchorElement>) => {
    onFocus?.(e);
    if (strategy === 'hover') {
      triggerPrefetch();
    }
  };

  const handleClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented) return;

    if (
      (typeof e.button === 'number' && e.button !== 0) ||
      props.download ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      props.target === '_blank'
    ) {
      return;
    }

    const current = window.location;
    const target = new URL(href, current.href);

    const isHashOnly = href.startsWith('#');
    const isSamePath = target.pathname === current.pathname;
    const isHashChange = target.hash && target.hash !== current.hash;

    if (isHashOnly || (isSamePath && isHashChange)) {
      return;
    }

    if (isExternal(href)) {
      if (onClick) {
        await onClick(e);
        if (e.defaultPrevented) return;
      }
      window.location.href = href;
      return;
    }

    // Prevent native navigation synchronously before awaiting any async work
    let onClickPromise: Promise<void> | void;
    if (onClick) {
      onClickPromise = onClick(e);
      if (e.defaultPrevented) return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (onClickPromise instanceof Promise) {
      await onClickPromise;
      if (e.defaultPrevented) return;
    }

    const sendaryRouter = window._sendary_router;
    const targetPath = target.pathname + target.search + target.hash;
    const navigatePush = async (path: string) => {
      if (sendaryRouter?.push) {
        if (skipData) {
          await sendaryRouter.push(path, { skipData: true });
        } else {
          await sendaryRouter.push(path);
        }
        return;
      }
      if (sendaryRouter?.goto) {
        if (skipData) {
          await sendaryRouter.goto(target.pathname, { skipData: true });
        } else {
          await sendaryRouter.goto(target.pathname);
        }
      }
    };

    const page = sendaryRouter?.findPage?.(target.pathname);

    if (!page) {
      try {
        const res = await fetch(target.href);
        if (res.status === 404) {
          await navigatePush(targetPath);
          return;
        }
      } catch {
        await navigatePush(targetPath);
        return;
      }

      window.location.href = href;
      return;
    }

    await navigatePush(targetPath);
  };

  return (
    <a
      {...props}
      ref={attachRef}
      href={href}
      onClick={handleClick}
      onMouseEnter={handleMouseEnter}
      onFocus={handleFocus}
    >
      {children}
    </a>
  );
}

export default Link;
