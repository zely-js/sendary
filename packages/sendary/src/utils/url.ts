export function escapeJsonForHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function normalizeRouteKey(input: string): string {
  if (!input || input === '.' || input === '/') {
    return '/';
  }

  let pathname = input;
  try {
    pathname = new URL(input, 'http://localhost').pathname;
  } catch {
    pathname = input.split('?')[0].split('#')[0];
  }

  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Keep original pathname if malformed percent-encoding
  }

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }

  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  return pathname || '/';
}

export function prettyURL(path: string): string {
  if (path === '.') {
    path = '';
  }
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  if (path.endsWith('/')) {
    path = path.slice(0, -1);
  }

  return path;
}

export function encodeJSON<T>(input: T): T {
  if (typeof input === 'string') {
    try {
      return encodeURIComponent(input) as unknown as T;
    } catch {
      return input;
    }
  } else if (Array.isArray(input)) {
    return input.map((item) => encodeJSON(item)) as unknown as T;
  } else if (input && typeof input === 'object') {
    const result: any = {};
    for (const [key, value] of Object.entries(input)) {
      result[key] = encodeJSON(value);
    }
    return result;
  }
  return input;
}
