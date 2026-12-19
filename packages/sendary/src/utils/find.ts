import { PageManifest } from '$sendary-manifest';

export interface RouteMatchTarget {
  path: string;
  regexp: RegExp;
  params: string[];
  catchAllParams?: string[];
  optionalCatchAllParams?: string[];
}

export function getRouteScore(route: RouteMatchTarget): number {
  const path = route.path.replace(/\.[^/.]+$/, '').replace(/\/index$/, '');
  const segments = path.split('/').filter((s) => s && !/^\([^)]+\)$/.test(s));

  let score = 0;
  for (const seg of segments) {
    if (seg.startsWith('[[...') && seg.endsWith(']]')) {
      score += 1;
    } else if (seg.startsWith('[...') && seg.endsWith(']')) {
      score += 10;
    } else if (seg.startsWith('[') && seg.endsWith(']')) {
      score += 100;
    } else {
      score += 1000;
    }
  }

  // Prefer routes with fewer catch-all / dynamic params on tie
  const optionalCount = route.optionalCatchAllParams?.length ?? 0;
  const catchAllCount = route.catchAllParams?.length ?? 0;
  score -= optionalCount * 5000 + catchAllCount * 2000 + route.params.length * 50;

  return score;
}

export function findMatchingRoute<T extends RouteMatchTarget>(
  url: string,
  routes: T[],
): T | null {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // Keep original url if percent-encoding is malformed
  }

  const sorted = [...routes].sort((a, b) => getRouteScore(b) - getRouteScore(a));
  for (const route of sorted) {
    if (route.regexp.test(decoded)) {
      return route;
    }
  }

  return null;
}

export const findPage = (url: string, manifest: PageManifest[]): PageManifest | null => {
  const sortedManifest = [...manifest].sort(
    (a, b) => getRouteScore(b) - getRouteScore(a),
  );

  for (const route of sortedManifest) {
    if (
      route.regexp.test(decodeURIComponent(url)) &&
      !route.path.startsWith('[') &&
      !route.path.endsWith(']')
    ) {
      return route;
    }
  }

  return null;
};
