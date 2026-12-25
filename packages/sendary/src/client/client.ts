import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import ReactDOM from 'react-dom/client';

import * as sendaryManifest from '$sendary-manifest';
import { router, usePathname, useSearchQuery } from '$sendary-router';
import { matchUrlToRoute } from '~/utils/params';
import { normalizeRouteKey } from '~/utils/url';
import { hide, show } from './overlay';
import ErrorBoundary, { ErrorBoundaryProps } from './components/error';
import { RouterProvider } from './RouterContext';

const noopSubscribe = () => () => {};
const zeroVersion = () => 0;

function App() {
  const isFirstRender = useRef(true);
  const location = usePathname();
  const search = useSearchQuery();
  useSyncExternalStore(
    router.subscribeData ?? noopSubscribe,
    router.getDataVersion ?? zeroVersion,
    zeroVersion,
  );
  const rawPathname = new URL(location, window.location.origin).pathname;
  const url = normalizeRouteKey(
    router.stripBase ? router.stripBase(rawPathname) : rawPathname,
  );
  const pageData = router.data.get(url);
  const page = router.findPage(url);
  const Layout = router.layout._page;
  const rootElement = document.getElementById('_app');

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    router.restoreScrollPosition?.(window.location.hash, rootElement);
  }, [location, search]);

  const createError = (props: any) =>
    React.createElement(
      Layout,
      null,
      React.createElement(router.error._page, {
        key: location,
        ...props,
      }),
    );

  if (!page || pageData?.status === 404) {
    return createError({
      key: location,
      status: 404,
      message: 'Page not found',
      detail: `page: ${JSON.stringify(page)}, loc: ${url}`,
    });
  }

  if (pageData?.status === 500) {
    show(pageData.detail || 'Internal Server Error', true, {
      title: 'Server Error',
      stack: pageData.stack,
    });
    return createError({
      key: location,
      status: 500,
      message: 'Internal Server Error',
    });
  }

  const Page = router.modules[page.path]?._page;

  if (!Page) {
    console.error(`Cannot find page module (path: ${page.path})`);
    return createError({
      key: location,
      status: 500,
      message: 'Page module not found',
    });
  }

  const params = matchUrlToRoute(url, {
    params: page.params,
    regex: page.regexp,
    catchAllParams: page.catchAllParams,
    optionalCatchAllParams: page.optionalCatchAllParams,
  });
  const pageElement = React.createElement(Page, { key: location, ...pageData, params });

  const layoutKeys = page.layouts?.length ? page.layouts : ['[layout]'];
  return layoutKeys.reduceRight<React.ReactElement>((acc, layoutKey) => {
    const LayoutComp: any = router.layouts?.[layoutKey]?._page ?? Layout;
    return React.createElement(LayoutComp, { key: layoutKey }, acc);
  }, pageElement);
}

if (import.meta.env.DEV) {
  show('Compiling');

  if (typeof window !== 'undefined') {
    window.addEventListener('error', (event) => {
      if (event.message?.includes('ResizeObserver loop')) return;
      show(
        event.error instanceof Error ? event.error : event.message || 'Unknown error',
        true,
        {
          title: 'Runtime Error',
        },
      );
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      show(
        reason instanceof Error
          ? reason
          : String(reason ?? 'Unhandled promise rejection'),
        true,
        {
          title: 'Unhandled Rejection',
        },
      );
    });
  }

  (import.meta as any).hot?.on('vite:beforeUpdate', () => {
    hide();
    router.clearCache?.();
  });
}

function scheduleIdlePreload() {
  if (typeof window === 'undefined') return;
  if (sendaryManifest.PRELOAD_STRATEGY !== 'idle') return;
  const run = () => {
    router.preloadAllPages?.();
  };
  if (typeof (window as any).requestIdleCallback === 'function') {
    (window as any).requestIdleCallback(run);
  } else {
    window.setTimeout(run, 1);
  }
}

router
  .goto(window.location.href, { isInitialNavigation: true })
  .then(() => {
    const mainComponent = React.createElement(
      ErrorBoundary,
      {
        errorComponent: router.error._page,
        onError(error, info) {
          console.error(error);
          if (import.meta.env.PROD) {
            show(`An internal client error occurred. See the console for details.`, true);
          } else {
            const stack = [error.stack, info?.componentStack].filter(Boolean).join('\n');
            show(error, true, {
              title: error.name || 'Runtime Error',
              stack: stack || undefined,
            });
          }
        },
      } as ErrorBoundaryProps,
      React.createElement(RouterProvider, { router }, React.createElement(App, null)),
    );

    const container = document.getElementById('_app');
    if (import.meta.env.PROD && container?.hasChildNodes()) {
      ReactDOM.hydrateRoot(container, mainComponent);
    } else if (container) {
      const root = ReactDOM.createRoot(container);
      root.render(mainComponent);

      if (import.meta.env.DEV) {
        hide();
      }
    }

    scheduleIdlePreload();
  })
  .catch((error) => {
    console.error(error);
    if (import.meta.env.PROD) {
      show('An internal client error occurred. See the console for details.', true);
    } else {
      show(error instanceof Error ? error : String(error), true, {
        title: 'Navigation Error',
      });
    }
  });
