import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

let cache: { cwd: string; mtimeMs: number | null; html: string } | null = null;

export function invalidateIndexHtmlCache() {
  cache = null;
}

export function getIndexHtml(customHtml?: string | (() => string)): string {
  const cwd = process.cwd();
  const path = join(cwd, 'index.html');
  const exists = existsSync(path);
  const mtimeMs = exists ? statSync(path).mtimeMs : null;

  if (exists) {
    if (cache && cache.cwd === cwd && cache.mtimeMs === mtimeMs) {
      return cache.html;
    }

    const html = readFileSync(path, 'utf-8');
    cache = { cwd, mtimeMs, html };
    return html;
  }

  if (customHtml !== undefined) {
    return typeof customHtml === 'function' ? customHtml() : customHtml;
  }

  if (cache && cache.cwd === cwd && cache.mtimeMs === null) {
    return cache.html;
  }

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    %head%
  </head>
  <body>
    %body%
  </body>
</html>`;

  cache = { cwd, mtimeMs: null, html };

  return html;
}
