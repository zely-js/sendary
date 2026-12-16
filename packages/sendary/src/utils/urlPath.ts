import { RouteResult } from '$sendary-router';

function escapeRegExp(segment: string): string {
  return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isRouteGroupSegment(segment: string): boolean {
  return /^\([^)]+\)$/.test(segment);
}

export function isSpecialRouteKey(routeKey: string): boolean {
  return (
    routeKey === '[layout]' || routeKey === '[error]' || routeKey.startsWith('[layout]:')
  );
}

export function resolveLayoutChain(pagePath: string, allKeys: string[]): string[] {
  const keySet = new Set(allKeys);
  const chain: string[] = [];

  if (keySet.has('[layout]')) {
    chain.push('[layout]');
  }

  const normalized = pagePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  // Drop the filename segment
  segments.pop();

  let prefix = '';
  for (const seg of segments) {
    if (!seg) continue;
    prefix += `/${seg}`;
    const layoutKey = `[layout]:${prefix}`;
    if (keySet.has(layoutKey)) {
      chain.push(layoutKey);
    }
  }

  return chain;
}

export function convertToRegex(path: string): RouteResult {
  const params: string[] = [];
  const catchAllParams: string[] = [];
  const optionalCatchAllParams: string[] = [];

  let processedPath = path.replace(/\.[^/.]+$/, '');
  if (processedPath.endsWith('/index')) {
    processedPath = processedPath.slice(0, -6);
  }

  const parts = processedPath
    .split('/')
    .filter((part) => part !== '' && !isRouteGroupSegment(part));

  let regexBody = '';

  for (const part of parts) {
    if (part.startsWith('[[...') && part.endsWith(']]')) {
      const paramName = part.slice(5, -2);
      params.push(paramName);
      optionalCatchAllParams.push(paramName);
      regexBody += '(?:/(.*))?';
      continue;
    }
    if (part.startsWith('[...') && part.endsWith(']')) {
      const paramName = part.slice(4, -1);
      params.push(paramName);
      catchAllParams.push(paramName);
      regexBody += '/(.+)';
      continue;
    }
    if (part.startsWith('[') && part.endsWith(']')) {
      const paramName = part.slice(1, -1);
      params.push(paramName);
      regexBody += '/([^/]+)';
      continue;
    }
    regexBody += `/${escapeRegExp(part)}`;
  }

  const regexString = regexBody ? `^${regexBody}/?$` : '^/$';
  const regex = new RegExp(regexString);

  return { regex, params, catchAllParams, optionalCatchAllParams };
}
