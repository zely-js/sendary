import React, { createContext, useContext } from 'react';

export interface RouterContextValue {
  findPage?: (url: string) => any;
  goto: (href: string, options?: { bypassCache?: boolean }) => Promise<any>;
  push: (
    path: string,
    options?: { viewTransition?: boolean; bypassCache?: boolean },
  ) => Promise<void> | void;
  replace: (
    path: string,
    options?: { viewTransition?: boolean; bypassCache?: boolean },
  ) => Promise<void> | void;
  prefetch?: (url: string) => Promise<void>;
  invalidateCache?: (target?: string | RegExp | ((key: string) => boolean)) => void;
  clearCache?: () => void;
}

const CONTEXT_KEY = '__SENDARY_ROUTER_CONTEXT__';

export function getRouterContext(): React.Context<RouterContextValue | null> {
  const g = globalThis as any;
  if (!g[CONTEXT_KEY]) {
    g[CONTEXT_KEY] = createContext<RouterContextValue | null>(null);
  }
  return g[CONTEXT_KEY];
}

export const RouterContext = getRouterContext();

export function RouterProvider({
  router,
  children,
}: {
  router: RouterContextValue;
  children?: React.ReactNode;
}) {
  return React.createElement(RouterContext.Provider, { value: router }, children);
}

export function useRouterContext(): RouterContextValue | null {
  return useContext(RouterContext);
}
