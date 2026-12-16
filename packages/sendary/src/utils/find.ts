import { PageManifest } from '$sendary-manifest';

function getRouteScore(route: PageManifest): number {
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
