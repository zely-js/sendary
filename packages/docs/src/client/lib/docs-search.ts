import {
  FIELD_BODY,
  FIELD_HEADING,
  FIELD_META,
  FIELD_TITLE,
  SEARCH_INDEX_VERSION,
  getSearchIndexPath,
  normalizeText,
  tokenize,
  unpackPosting,
  type SearchDocument,
  type SearchIndexPayload,
  type SearchSection,
} from './search-shared';

export interface DocsSearchEntry {
  title: string;
  heading: string;
  href: string;
  section: string;
  sectionLabel: string;
  category: string;
  order: number;
}

export interface DocsSearchResult {
  entry: DocsSearchEntry;
  score: number;
  snippet: string;
}

export interface LoadedSearchIndex {
  payload: SearchIndexPayload;
  vocabulary: string[];
  titleLower: string[];
  headingLower: string[];
  excerptLower: string[];
  introSectionByDoc: Map<number, SearchSection>;
}

const BM25_K1 = 1.2;
const BM25_B = 0.75;
const MAX_PREFIX_EXPANSIONS = 24;
const MAX_RESULTS_PER_DOC = 2;

const cachedIndexes = new Map<string, LoadedSearchIndex>();
const inFlightLoads = new Map<string, Promise<LoadedSearchIndex>>();

function resolveIndexCacheKey(locale?: string, defaultLocale?: string): string {
  return getSearchIndexPath(locale, defaultLocale);
}

function prepareLoadedIndex(payload: SearchIndexPayload): LoadedSearchIndex {
  const vocabulary = Object.keys(payload.index).sort();
  const titleLower = payload.documents.map((doc) => normalizeText(doc.title));
  const headingLower = payload.sections.map((sec) => normalizeText(sec.heading));
  const excerptLower = payload.sections.map((sec) => normalizeText(sec.excerpt));
  const introSectionByDoc = new Map<number, SearchSection>();

  for (const sec of payload.sections) {
    if (!sec.heading && !introSectionByDoc.has(sec.docId)) {
      introSectionByDoc.set(sec.docId, sec);
    }
  }

  return {
    payload,
    vocabulary,
    titleLower,
    headingLower,
    excerptLower,
    introSectionByDoc,
  };
}

export function getCachedSearchIndex(
  locale?: string,
  defaultLocale?: string,
): LoadedSearchIndex | null {
  return cachedIndexes.get(resolveIndexCacheKey(locale, defaultLocale)) ?? null;
}

export async function loadSearchIndex(
  locale?: string,
  defaultLocale?: string,
): Promise<LoadedSearchIndex> {
  const indexPath = resolveIndexCacheKey(locale, defaultLocale);
  const cached = cachedIndexes.get(indexPath);
  if (cached) return cached;
  const inFlight = inFlightLoads.get(indexPath);
  if (inFlight) return inFlight;

  const promise = fetch(indexPath)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`Failed to load search index (${response.status})`);
      }

      const payload = (await response.json()) as SearchIndexPayload;
      if (
        !payload ||
        payload.version !== SEARCH_INDEX_VERSION ||
        !Array.isArray(payload.documents) ||
        !Array.isArray(payload.sections)
      ) {
        throw new Error('Invalid search index payload');
      }

      const loaded = prepareLoadedIndex(payload);
      cachedIndexes.set(indexPath, loaded);
      return loaded;
    })
    .finally(() => {
      inFlightLoads.delete(indexPath);
    });

  inFlightLoads.set(indexPath, promise);
  return promise;
}

export function prefetchSearchIndex(locale?: string, defaultLocale?: string): void {
  const indexPath = resolveIndexCacheKey(locale, defaultLocale);
  if (
    cachedIndexes.has(indexPath) ||
    inFlightLoads.has(indexPath) ||
    typeof window === 'undefined'
  ) {
    return;
  }
  void loadSearchIndex(locale, defaultLocale).catch(() => {
    // Silent prefetch failure; modal handles retry on open.
  });
}

export function getSearchTerms(query: string): string[] {
  const tokens = tokenize(query, { includeSubtokens: false, minLength: 1 });
  return Array.from(new Set(tokens));
}

function lowerBound(sorted: string[], prefix: string): number {
  let lo = 0;
  let hi = sorted.length;

  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }

  return lo;
}

function boundedEditDistance(a: string, b: string, maxDistance: number): number {
  const lenA = a.length;
  const lenB = b.length;

  if (Math.abs(lenA - lenB) > maxDistance) return maxDistance + 1;
  if (a === b) return 0;

  let prevPrev = new Int32Array(lenB + 1);
  let prev = new Int32Array(lenB + 1);
  let curr = new Int32Array(lenB + 1);

  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = i;
    const chA = a.charCodeAt(i - 1);

    for (let j = 1; j <= lenB; j++) {
      const chB = b.charCodeAt(j - 1);
      const cost = chA === chB ? 0 : 1;

      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);

      if (i > 1 && j > 1 && chA === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === chB) {
        val = Math.min(val, prevPrev[j - 2] + 1);
      }

      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDistance) return maxDistance + 1;

    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB];
}

function getFieldBoost(fieldMask: number): number {
  let boost = 1.0;

  if (fieldMask & FIELD_TITLE) boost = Math.max(boost, 4.5);
  if (fieldMask & FIELD_HEADING) boost = Math.max(boost, 3.2);
  if (fieldMask & FIELD_META) boost = Math.max(boost, 1.7);

  if (fieldMask & (FIELD_TITLE | FIELD_HEADING) && fieldMask & FIELD_BODY) {
    boost += 0.35;
  }

  return boost;
}

function createSnippet(excerpt: string, excerptLower: string, terms: string[]): string {
  if (!excerpt) return '';
  if (excerpt.length <= 180) return excerpt;

  let matchIndex = -1;
  for (const term of terms) {
    const idx = excerptLower.indexOf(term);
    if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
      matchIndex = idx;
    }
  }

  if (matchIndex === -1 || matchIndex < 60) {
    const cut = excerpt.slice(0, 170).trimEnd();
    return `${cut}${cut.endsWith('…') ? '' : '…'}`;
  }

  const start = Math.max(0, matchIndex - 50);
  const end = Math.min(excerpt.length, start + 170);
  const slice = excerpt.slice(start, end).trim();

  return `${start > 0 ? '…' : ''}${slice}${
    end < excerpt.length && !slice.endsWith('…') ? '…' : ''
  }`;
}

function toSearchEntry(doc: SearchDocument, sec: SearchSection): DocsSearchEntry {
  return {
    title: doc.title,
    heading: sec.heading,
    href: sec.anchor ? `${doc.href}#${sec.anchor}` : doc.href,
    section: doc.section,
    sectionLabel: doc.sectionLabel,
    category: doc.category,
    order: doc.order,
  };
}

interface CandidateMatch {
  key: string;
  weight: number;
}

function collectCandidateKeys(term: string, loaded: LoadedSearchIndex): CandidateMatch[] {
  const { vocabulary, payload } = loaded;
  const matches: CandidateMatch[] = [];
  const seen = new Set<string>();

  if (payload.index[term]) {
    matches.push({ key: term, weight: 1.0 });
    seen.add(term);
  }

  if (term.length >= 2) {
    let idx = lowerBound(vocabulary, term);
    let prefixCount = 0;

    while (idx < vocabulary.length && prefixCount < MAX_PREFIX_EXPANSIONS) {
      const candidate = vocabulary[idx];
      if (!candidate.startsWith(term)) break;

      if (!seen.has(candidate)) {
        const ratio = term.length / candidate.length;
        const weight = 0.78 * Math.pow(ratio, 0.35);
        matches.push({ key: candidate, weight });
        seen.add(candidate);
        prefixCount++;
      }

      idx++;
    }
  }

  if (term.length >= 4 && !payload.index[term]) {
    const maxDist = term.length >= 7 ? 2 : 1;

    for (let i = 0; i < vocabulary.length; i++) {
      const candidate = vocabulary[i];
      if (seen.has(candidate)) continue;
      if (Math.abs(candidate.length - term.length) > maxDist) continue;

      const dist = boundedEditDistance(term, candidate, maxDist);
      if (dist <= maxDist) {
        matches.push({
          key: candidate,
          weight: dist === 1 ? 0.55 : 0.32,
        });
        seen.add(candidate);
      }
    }
  }

  return matches;
}

export function searchDocs(
  query: string,
  loaded: LoadedSearchIndex | null,
  limit = 8,
): DocsSearchResult[] {
  if (!loaded) return [];

  const { payload, titleLower, headingLower, excerptLower, introSectionByDoc } = loaded;
  const normalizedQuery = normalizeText(query);
  const terms = getSearchTerms(query);

  if (terms.length === 0) {
    return payload.documents.slice(0, limit).map((doc) => {
      const intro = introSectionByDoc.get(doc.id);
      const sec: SearchSection = intro ?? {
        docId: doc.id,
        heading: '',
        anchor: '',
        excerpt: '',
        length: 1,
      };
      return {
        entry: toSearchEntry(doc, sec),
        score: 0,
        snippet: sec.excerpt,
      };
    });
  }

  const totalSections = payload.sections.length;
  const avgLen = payload.avgSectionLength || 1;
  const docTitleMatchScore = new Map<number, number[]>();

  const sectionScores = new Map<
    number,
    { score: number; matchedTerms: number; hasSpecificMatch: boolean; termMask: number }
  >();

  for (let t = 0; t < terms.length; t++) {
    const term = terms[t];
    const candidates = collectCandidateKeys(term, loaded);
    if (candidates.length === 0) continue;

    const termBestBySection = new Map<
      number,
      { score: number; hasSpecificMatch: boolean }
    >();

    for (const { key, weight } of candidates) {
      const postings = payload.index[key];
      if (!postings) continue;

      const df = postings.length >>> 1;
      const idf = Math.log(1 + (totalSections - df + 0.5) / (df + 0.5));

      for (let i = 0; i < postings.length; i += 2) {
        const secId = postings[i];
        const { tf, fieldMask } = unpackPosting(postings[i + 1]);
        const sec = payload.sections[secId];
        if (!sec) continue;

        const norm = 1 - BM25_B + BM25_B * (sec.length / avgLen);
        const bm25 = idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm));
        const score = bm25 * getFieldBoost(fieldMask) * weight;
        const hasSpecificMatch = Boolean(fieldMask & (FIELD_HEADING | FIELD_BODY));

        const prev = termBestBySection.get(secId);
        if (!prev || score > prev.score) {
          termBestBySection.set(secId, { score, hasSpecificMatch });
        }

        if (fieldMask & (FIELD_TITLE | FIELD_META)) {
          let docTerms = docTitleMatchScore.get(sec.docId);
          if (!docTerms) {
            docTerms = new Array(terms.length).fill(0);
            docTitleMatchScore.set(sec.docId, docTerms);
          }
          const inherited = score * 0.7;
          if (inherited > docTerms[t]) docTerms[t] = inherited;
        }
      }
    }

    const bit = 1 << Math.min(t, 30);
    for (const [secId, best] of termBestBySection) {
      const acc = sectionScores.get(secId);
      if (acc) {
        acc.score += best.score;
        acc.matchedTerms += 1;
        acc.hasSpecificMatch = acc.hasSpecificMatch || best.hasSpecificMatch;
        acc.termMask |= bit;
      } else {
        sectionScores.set(secId, {
          score: best.score,
          matchedTerms: 1,
          hasSpecificMatch: best.hasSpecificMatch,
          termMask: bit,
        });
      }
    }
  }

  if (terms.length > 1 && docTitleMatchScore.size > 0) {
    for (const [secId, acc] of sectionScores) {
      const sec = payload.sections[secId];
      if (!sec || !sec.heading) continue;

      const docTerms = docTitleMatchScore.get(sec.docId);
      if (!docTerms) continue;

      for (let t = 0; t < terms.length; t++) {
        const bit = 1 << Math.min(t, 30);
        if (!(acc.termMask & bit) && docTerms[t] > 0) {
          acc.score += docTerms[t];
          acc.matchedTerms += 1;
          acc.termMask |= bit;
        }
      }
    }
  }

  if (sectionScores.size === 0) return [];

  let hasFullMatch = false;
  for (const acc of sectionScores.values()) {
    if (acc.matchedTerms === terms.length) {
      hasFullMatch = true;
      break;
    }
  }

  const ranked: Array<{ secId: number; docId: number; score: number }> = [];

  for (const [secId, acc] of sectionScores) {
    if (hasFullMatch && acc.matchedTerms < terms.length) continue;

    const sec = payload.sections[secId];
    const doc = payload.documents[sec.docId];
    if (!doc) continue;

    let finalScore = acc.score;

    if (!hasFullMatch && terms.length > 1) {
      const coverage = acc.matchedTerms / terms.length;
      finalScore *= coverage * coverage;
    }

    const docTitle = titleLower[doc.id];
    const secHeading = headingLower[secId];
    const secExcerpt = excerptLower[secId];

    if (docTitle === normalizedQuery) {
      finalScore += sec.heading ? 12 : 40;
    } else if (docTitle.startsWith(normalizedQuery)) {
      finalScore += sec.heading ? 6 : 18;
    } else if (terms.length > 1 && docTitle.includes(normalizedQuery)) {
      finalScore += sec.heading ? 4 : 12;
    }

    if (secHeading) {
      if (secHeading === normalizedQuery) finalScore += 28;
      else if (secHeading.startsWith(normalizedQuery)) finalScore += 14;
      else if (terms.length > 1 && secHeading.includes(normalizedQuery)) {
        finalScore += 10;
      }
    } else if (!acc.hasSpecificMatch) {
      finalScore += 3;
    }

    if (terms.length > 1 && secExcerpt.includes(normalizedQuery)) {
      finalScore += 6;
    }

    ranked.push({ secId, docId: doc.id, score: finalScore });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const docDiff = payload.documents[a.docId].order - payload.documents[b.docId].order;
    if (docDiff !== 0) return docDiff;
    return a.secId - b.secId;
  });

  const results: DocsSearchResult[] = [];
  const perDocCount = new Map<number, number>();

  for (const item of ranked) {
    if (results.length >= limit) break;

    const count = perDocCount.get(item.docId) ?? 0;
    if (count >= MAX_RESULTS_PER_DOC) continue;

    const sec = payload.sections[item.secId];
    const doc = payload.documents[item.docId];

    perDocCount.set(item.docId, count + 1);
    results.push({
      entry: toSearchEntry(doc, sec),
      score: item.score,
      snippet: createSnippet(sec.excerpt, excerptLower[item.secId], terms),
    });
  }

  return results;
}
