'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from '$sendary-router';
import { Link } from 'sendary/Link';

import { findSectionByPath } from '../../config/docs-helpers';
import {
  getCachedSearchIndex,
  getSearchTerms,
  loadSearchIndex,
  searchDocs,
  type LoadedSearchIndex,
} from '../lib/docs-search';
import { dispatchSendaryEvent, SENDARY_EVENTS } from '../lib/events';
import { useDocsLocale } from '../lib/i18n';
import { useBodyScrollLock } from '../lib/use-body-scroll-lock';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0 || !text) return <>{text}</>;

  const sortedTerms = [...terms].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${sortedTerms.map(escapeRegExp).join('|')})`, 'gi');

  return (
    <>
      {text
        .split(pattern)
        .map((part, index) =>
          terms.includes(part.toLowerCase()) ? (
            <mark key={`${part}-${index}`}>{part}</mark>
          ) : (
            part
          ),
        )}
    </>
  );
}

export function DocsSearch() {
  const {
    locale,
    defaultLocale,
    pathname,
    config: localizedConfig,
    ui,
  } = useDocsLocale();
  const locationRouter = useRouter();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchIndex, setSearchIndex] = useState<LoadedSearchIndex | null>(() =>
    getCachedSearchIndex(locale, defaultLocale),
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    setSearchIndex(getCachedSearchIndex(locale, defaultLocale));
  }, [locale, defaultLocale]);

  const fetchIndex = useCallback(() => {
    const cached = getCachedSearchIndex(locale, defaultLocale);
    if (cached) {
      setSearchIndex(cached);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    loadSearchIndex(locale, defaultLocale)
      .then((loaded) => {
        setSearchIndex(loaded);
      })
      .catch(() => {
        setLoadError(ui.searchError);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [locale, defaultLocale, ui.searchError]);

  const results = useMemo(() => searchDocs(query, searchIndex), [query, searchIndex]);
  const terms = useMemo(() => getSearchTerms(query), [query]);

  useBodyScrollLock(open);

  const openSearch = useCallback(() => {
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
    dispatchSendaryEvent(SENDARY_EVENTS.closeSidebar);
  }, []);

  const closeSearch = useCallback(() => setOpen(false), []);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;

    fetchIndex();
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, fetchIndex]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const handleOpen = () => openSearch();

    window.addEventListener(SENDARY_EVENTS.openSearch, handleOpen);
    return () => window.removeEventListener(SENDARY_EVENTS.openSearch, handleOpen);
  }, [openSearch]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) setOpen(false);
        else openSearch();
        return;
      }

      if (event.key === 'Escape' && open) {
        event.preventDefault();
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, openSearch]);

  useEffect(() => {
    if (activeIndex >= results.length) {
      setActiveIndex(Math.max(0, results.length - 1));
    }
  }, [activeIndex, results.length]);

  useEffect(() => {
    if (!open || !resultsRef.current) return;
    const activeEl = resultsRef.current.querySelector<HTMLElement>(
      `[data-search-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleInputKeyDown = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((index) => (index + 1) % results.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length > 0) {
        setActiveIndex((index) => (index - 1 + results.length) % results.length);
      }
      return;
    }

    if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      locationRouter.push(results[activeIndex].entry.href);
      closeSearch();
    }
  };

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="docs-search-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSearch();
      }}
    >
      <div
        className="docs-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={ui.searchLabel}
      >
        <div className="docs-search-input-row">
          <i className="ri-search-line" aria-hidden="true"></i>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={ui.searchPlaceholder}
            aria-label={ui.searchLabel}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              results.length > 0 ? `${listId}-${activeIndex}` : undefined
            }
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="docs-search-close no-btn"
            onClick={closeSearch}
            aria-label={ui.searchClose}
          >
            <i className="ri-close-line" aria-hidden="true"></i>
          </button>
        </div>

        <div
          className="docs-search-results"
          id={listId}
          role="listbox"
          aria-label={ui.searchLabel}
          ref={resultsRef}
        >
          {loading && !searchIndex ? (
            <div className="docs-search-empty" role="status">
              <i className="ri-loader-4-line docs-search-spinner" aria-hidden="true"></i>
              <p>{ui.searchLoading}</p>
            </div>
          ) : loadError && !searchIndex ? (
            <div className="docs-search-empty" role="alert">
              <i className="ri-error-warning-line" aria-hidden="true"></i>
              <p>{loadError}</p>
              <button type="button" className="docs-search-retry" onClick={fetchIndex}>
                {ui.searchRetry}
              </button>
            </div>
          ) : results.length > 0 ? (
            results.map(({ entry, snippet }, index) => (
              <Link
                key={entry.href}
                href={entry.href}
                id={`${listId}-${index}`}
                data-search-index={index}
                role="option"
                aria-selected={index === activeIndex}
                className={`docs-search-result ${index === activeIndex ? 'active' : ''}`}
                onClick={closeSearch}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <div className="docs-search-result-icon" aria-hidden="true">
                  <i
                    className={
                      entry.heading
                        ? 'ri-hashtag'
                        : (() => {
                            const sectionIcon = findSectionByPath(
                              localizedConfig.sections,
                              entry.section,
                            )?.icon;
                            if (sectionIcon) return `ri-${sectionIcon}`;
                            return entry.section === 'changelog'
                              ? 'ri-receipt-line'
                              : 'ri-book-open-line';
                          })()
                    }
                  ></i>
                </div>

                <div className="docs-search-result-body">
                  <div className="docs-search-result-title">
                    <Highlighted text={entry.heading || entry.title} terms={terms} />
                  </div>
                  <div className="docs-search-result-meta">
                    {entry.heading ? (
                      <>
                        <span className="docs-search-result-page">
                          <Highlighted text={entry.title} terms={terms} />
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    ) : null}
                    {entry.sectionLabel}
                    <span aria-hidden="true">·</span>
                    {entry.category}
                  </div>
                  {snippet && (
                    <p className="docs-search-result-snippet">
                      <Highlighted text={snippet} terms={terms} />
                    </p>
                  )}
                </div>

                <i
                  className="ri-arrow-right-line docs-search-result-arrow"
                  aria-hidden="true"
                ></i>
              </Link>
            ))
          ) : (
            <div className="docs-search-empty">
              <i className="ri-file-search-line" aria-hidden="true"></i>
              <p>
                {ui.searchEmpty}
                {query.trim() ? ` “${query.trim()}”` : ''}.
              </p>
              <span>{ui.searchEmptyHint}</span>
            </div>
          )}
        </div>

        <div className="docs-search-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {ui.searchNavigate}
          </span>
          <span>
            <kbd>↵</kbd> {ui.searchOpen}
          </span>
          <span>
            <kbd>Esc</kbd> {ui.searchClose}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
