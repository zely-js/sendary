'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'sendary/Link';
import config from '$sendary-docs-config';
import { LayoutSlot } from '$sendary-docs-theme';

import { findSectionByPath } from '../config/docs-helpers';
import { CategoryMenu } from './components/category';
import { DocsSearch } from './components/docs-search';
import { Header } from './components/header';
import { TopProgressBar } from './components/progress';
import { prefetchSearchIndex } from './lib/docs-search';
import { dispatchSendaryEvent, SENDARY_EVENTS } from './lib/events';
import { useDocsLocale } from './lib/i18n';
import { applyTheme, readStoredTheme } from './lib/theme';
import { useBodyScrollLock } from './lib/use-body-scroll-lock';

export function DocsLayout({ children }: { children: ReactNode }) {
  const {
    locale,
    defaultLocale,
    barePathname,
    config: localizedConfig,
    ui,
    localizePath,
  } = useDocsLocale();
  const path = barePathname.split('/')[1] ?? '';

  const target = findSectionByPath(localizedConfig.sections, path);
  const isDocs = Boolean(target);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useBodyScrollLock(mobileSidebarOpen);

  useEffect(() => {
    applyTheme(readStoredTheme(config.theme.defaultMode));
  }, []);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [barePathname]);

  useEffect(() => {
    const closeSidebar = () => setMobileSidebarOpen(false);
    window.addEventListener(SENDARY_EVENTS.closeSidebar, closeSidebar);
    return () => window.removeEventListener(SENDARY_EVENTS.closeSidebar, closeSidebar);
  }, []);

  const openToc = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SENDARY_EVENTS.openToc));
    }
  };

  const switcherSections = localizedConfig.sections.filter(
    (section) => section.showInSwitcher,
  );
  const handlePrefetchSearch = () => prefetchSearchIndex(locale, defaultLocale);

  return (
    <>
      <Header />
      {config.search && <DocsSearch />}
      <TopProgressBar />
      {LayoutSlot ? <LayoutSlot /> : null}

      {isDocs ? (
        <>
          <div className="mobile-docs-bar">
            <button
              className="mobile-docs-bar-btn"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label={ui.navigation}
            >
              <i className="ri-menu-2-line"></i>
              <span>{ui.menu}</span>
              <span className="mobile-docs-bar-badge">{target?.label ?? path}</span>
            </button>

            <button
              className="mobile-docs-bar-btn"
              onClick={openToc}
              aria-label={ui.onThisPage}
            >
              <i className="ri-list-check-2"></i>
              <span>{ui.onThisPage}</span>
            </button>
          </div>

          <div className="documentation">
            <aside className={`menu ${mobileSidebarOpen ? 'menu-open' : ''}`}>
              <div className="menu-header-mobile">
                <h3>
                  {target?.label ?? path} {ui.navigation}
                </h3>
                <button
                  className="no-btn close-sidebar-btn"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label={ui.closeMenu}
                >
                  <i className="ri-close-line"></i>
                </button>
              </div>

              {config.search && (
                <button
                  className="docs-sidebar-search"
                  onClick={() => dispatchSendaryEvent(SENDARY_EVENTS.openSearch)}
                  onMouseEnter={handlePrefetchSearch}
                  onFocus={handlePrefetchSearch}
                  aria-label={ui.searchLabel}
                >
                  <i className="ri-search-line"></i>
                  <span>{ui.searchDocs}</span>
                  <kbd>Ctrl K</kbd>
                </button>
              )}

              <div className="menu-layout">
                {switcherSections.length > 0 && (
                  <div className="menu-categories">
                    {switcherSections.map((section) => (
                      <div
                        key={section.title}
                        className={`category-button ${
                          path.toLowerCase() === section.title.toLowerCase()
                            ? 'category-active'
                            : ''
                        }`}
                        onClick={() => setMobileSidebarOpen(false)}
                      >
                        <Link
                          href={localizePath(
                            `/${section.title.toLowerCase()}/${section.target}`,
                          )}
                        >
                          <div className="category-button-icon">
                            <i className={`ri-${section.icon || 'book-open-line'}`}></i>
                          </div>
                          <div className="category-button-text">
                            <h4>{section.label}</h4>
                          </div>
                        </Link>
                      </div>
                    ))}
                  </div>
                )}

                <div className="menu-content">
                  {target ? (
                    target.category.map((category) => (
                      <CategoryMenu
                        hidden={category.hidden || false}
                        category={category}
                        key={category.name}
                      />
                    ))
                  ) : (
                    <div className="not-found-msg">Page not found</div>
                  )}
                </div>
              </div>
            </aside>

            {mobileSidebarOpen && (
              <div
                className="menu-backdrop"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label={ui.closeMenu}
              />
            )}

            <main className="content">{children}</main>
          </div>
        </>
      ) : (
        children
      )}
    </>
  );
}
