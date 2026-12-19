import * as fs from 'node:fs';
import * as path from 'node:path';

const DEFAULT_PAGE_EXTENSIONS = ['.tsx', '.jsx', '.ts', '.js'];
const DEFAULT_API_EXTENSIONS = ['.ts', '.js', '.tsx', '.jsx', '.mts', '.mjs'];

export interface ScanPageOptions {
  extensions?: string[];
  ignore?: (string | RegExp)[];
}

export function isApiFile(
  fullPath: string,
  baseDir: string,
  options?: ScanPageOptions,
): boolean {
  const extensions = options?.extensions ?? DEFAULT_API_EXTENSIONS;
  const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
  const segments = rel.split('/');

  if (segments[0] !== 'api' || segments.length < 2) {
    return false;
  }

  for (let i = 1; i < segments.length - 1; i++) {
    const seg = segments[i];
    if (seg.startsWith('.') || seg.startsWith('_')) {
      return false;
    }
  }

  const filename = segments[segments.length - 1];
  if (filename.startsWith('.') || filename.startsWith('_')) return false;
  if (/\.d\.[cm]?ts$/i.test(filename)) return false;
  if (/\.(test|spec)\.[^.]+$/i.test(filename)) return false;

  const ext = path.extname(filename).toLowerCase();
  if (!extensions.includes(ext)) return false;

  if (options?.ignore) {
    for (const pattern of options.ignore) {
      if (typeof pattern === 'string' && rel.includes(pattern)) return false;
      if (pattern instanceof RegExp && pattern.test(rel)) return false;
    }
  }

  return true;
}

export function isPageFile(
  fullPath: string,
  baseDir: string,
  options?: ScanPageOptions,
): boolean {
  const extensions = options?.extensions ?? DEFAULT_PAGE_EXTENSIONS;
  const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
  const segments = rel.split('/');

  // Exclude API routes under `<pagesDir>/api/**` from React page compilation
  if (segments[0] === 'api' && segments.length >= 2) {
    return false;
  }

  // Ignore dotfiles/dotdirs and _-prefixed directories
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    if (seg.startsWith('.') || seg.startsWith('_')) {
      return false;
    }
  }

  const filename = segments[segments.length - 1];
  if (filename.startsWith('.')) return false;
  if (/\.d\.[cm]?ts$/i.test(filename)) return false;
  if (/\.(test|spec)\.[^.]+$/i.test(filename)) return false;

  const ext = path.extname(filename).toLowerCase();
  if (!extensions.includes(ext)) return false;

  const baseName = path.basename(filename, ext);
  if (baseName.startsWith('_') && baseName !== '_layout' && baseName !== '_error') {
    return false;
  }

  if (options?.ignore) {
    for (const pattern of options.ignore) {
      if (typeof pattern === 'string' && rel.includes(pattern)) return false;
      if (pattern instanceof RegExp && pattern.test(rel)) return false;
    }
  }

  return true;
}

export function scanApiFiles(directoryPath: string, options?: ScanPageOptions): string[] {
  const apiDir = path.join(directoryPath, 'api');
  if (!fs.existsSync(apiDir)) return [];
  return scanDirectory(apiDir).filter((file) => isApiFile(file, directoryPath, options));
}

export function scanPageFiles(
  directoryPath: string,
  options?: ScanPageOptions,
): string[] {
  if (!fs.existsSync(directoryPath)) return [];
  return scanDirectory(directoryPath).filter((file) =>
    isPageFile(file, directoryPath, options),
  );
}

export function scanDirectory(directoryPath: string, fileList: string[] = []): string[] {
  const items = fs.readdirSync(directoryPath);

  items.forEach((item) => {
    const fullPath = path.join(directoryPath, item);
    const stats = fs.statSync(fullPath);

    if (stats.isDirectory()) {
      scanDirectory(fullPath, fileList);
    } else {
      fileList.push(fullPath);
    }
  });

  return fileList;
}
