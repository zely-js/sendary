export const SEARCH_INDEX_VERSION = 1;
export const SEARCH_INDEX_PATH = '/search-index.json';

export function getSearchIndexFilename(locale?: string, defaultLocale?: string): string {
  if (!locale || (defaultLocale && locale === defaultLocale)) {
    return 'search-index.json';
  }
  return `search-index.${locale}.json`;
}

export function getSearchIndexPath(locale?: string, defaultLocale?: string): string {
  return `/${getSearchIndexFilename(locale, defaultLocale)}`;
}

export const FIELD_TITLE = 1;
export const FIELD_HEADING = 2;
export const FIELD_META = 4;
export const FIELD_BODY = 8;

export interface SearchDocument {
  id: number;
  title: string;
  href: string;
  section: string;
  sectionLabel: string;
  category: string;
  order: number;
}

export interface SearchSection {
  docId: number;
  heading: string;
  anchor: string;
  excerpt: string;
  length: number;
}

/**
 * Compact pre-built inverted index emitted as static JSON.
 *
 * Each value in `index` is a flat array of `[sectionId, packed, ...]` pairs
 * where `packed = (tf << 4) | fieldMask`.
 */
export interface SearchIndexPayload {
  version: number;
  documents: SearchDocument[];
  sections: SearchSection[];
  avgSectionLength: number;
  index: Record<string, number[]>;
}

export function packPosting(tf: number, fieldMask: number): number {
  const clampedTf = Math.min(Math.max(1, tf), 0x0fffffff);
  return (clampedTf << 4) | (fieldMask & 0xf);
}

export function unpackPosting(packed: number): {
  tf: number;
  fieldMask: number;
} {
  return {
    tf: packed >>> 4,
    fieldMask: packed & 0xf,
  };
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const CAMEL_BOUNDARY = /([a-z0-9])([A-Z])|([A-Z]+)([A-Z][a-z])/g;
const RAW_TOKEN = /[\p{L}\p{N}]+/gu;

export function tokenize(
  value: string,
  options?: { includeSubtokens?: boolean; minLength?: number },
): string[] {
  const includeSubtokens = options?.includeSubtokens ?? true;
  const minLength = options?.minLength ?? 2;

  const stripped = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');

  const rawMatches = stripped.match(RAW_TOKEN);
  if (!rawMatches) return [];

  const tokens: string[] = [];

  for (const raw of rawMatches) {
    const lower = raw.toLowerCase();
    if (lower.length >= minLength) {
      tokens.push(lower);
    }

    if (includeSubtokens && /[A-Z]/.test(raw) && /[a-z]/.test(raw)) {
      const split = raw.replace(CAMEL_BOUNDARY, '$1$3 $2$4').toLowerCase();
      for (const part of split.split(' ')) {
        if (part.length >= minLength && part !== lower) {
          tokens.push(part);
        }
      }
    }
  }

  return tokens;
}
