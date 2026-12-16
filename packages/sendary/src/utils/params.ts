interface RouteResult {
  regex: RegExp;
  params: string[];
  catchAllParams?: string[];
  optionalCatchAllParams?: string[];
}

export function matchUrlToRoute(
  url: string,
  routeResult: RouteResult,
): { [key: string]: any } | null {
  const { regex, params, catchAllParams = [], optionalCatchAllParams = [] } = routeResult;
  const match = regex.exec(url);

  if (!match) {
    return null;
  }

  const catchAllSet = new Set([...catchAllParams, ...optionalCatchAllParams]);
  const result: { [key: string]: any } = {};

  for (let i = 0; i < params.length; i++) {
    const paramName = params[i];
    const capturedValue = match[i + 1];

    if (catchAllSet.has(paramName)) {
      const cleaned = (capturedValue ?? '').replace(/^\/+|\/+$/g, '');
      result[paramName] = cleaned ? cleaned.split('/') : [];
    } else {
      result[paramName] = capturedValue;
    }
  }

  return result;
}
