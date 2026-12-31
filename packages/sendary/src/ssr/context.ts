import { AsyncLocalStorage } from 'node:async_hooks';

export interface SSRHeadEntry {
  type: 'html' | 'preload-data-link';
  data: string;
}

export interface SSRRenderContext {
  pathname: string;
  params: Record<string, any>;
  preload: string[];
  head: SSRHeadEntry[];
  islandCounter: number;
  locale?: string;
}

const ssrStorage = new AsyncLocalStorage<SSRRenderContext>();

export function getSSRContext(): SSRRenderContext | undefined {
  return ssrStorage.getStore() ?? (globalThis as any).__SENDARY_SSR_DATA__;
}

export function runWithSSRContext<T>(
  initial: Omit<SSRRenderContext, 'islandCounter'> & { islandCounter?: number },
  fn: () => T,
): T {
  const ctx: SSRRenderContext = {
    pathname: initial.pathname,
    params: initial.params,
    preload: initial.preload,
    head: initial.head,
    islandCounter: initial.islandCounter ?? 0,
    locale: initial.locale,
  };

  (globalThis as any).__SENDARY_GET_SSR_CONTEXT__ = getSSRContext;
  return ssrStorage.run(ctx, fn);
}
