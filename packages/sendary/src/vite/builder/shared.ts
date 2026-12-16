import { availableParallelism, cpus } from 'node:os';
import { PAGE_STATIC_PARAMS_FUNCTION } from '~/compiler/constants';

export function getDefaultConcurrency(): number {
  if (typeof availableParallelism === 'function') {
    return Math.max(1, availableParallelism());
  }
  return Math.max(1, cpus().length || 4);
}

export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  let index = 0;

  const workers = Array.from({ length: limit }, async () => {
    while (index < items.length) {
      const current = index++;
      await worker(items[current]);
    }
  });

  await Promise.all(workers);
}

export function replaceParamsInRoute(
  route: string,
  params: { [key: string]: string },
): string {
  // Strip file extension, route group segments (e.g. (marketing)), and trailing /index
  // BEFORE substituting param values so dots inside param values are preserved.
  let result = route.replace(/\.[^/.]+$/, '');
  result =
    '/' +
    result
      .split('/')
      .filter((seg) => seg !== '' && !/^\([^)]+\)$/.test(seg))
      .join('/');
  result = result.replace(/\/index$/, '') || '/';

  const paramRegex = /\[([^\]]+)\]/g;

  result = result.replace(paramRegex, (match, paramName) => {
    const value = params[paramName];
    return value !== undefined && value !== '' ? value : match;
  });

  return result || '/';
}

export async function getStaticParams(
  pageName: string,
  module: Record<string, any>,
  message: string,
): Promise<Record<string, string>[] | null> {
  if (!module[PAGE_STATIC_PARAMS_FUNCTION]) {
    return null;
  }

  const params = await module[PAGE_STATIC_PARAMS_FUNCTION]();

  if (!Array.isArray(params)) {
    throw new Error(`${message} (in ${pageName})`);
  }

  return params;
}
