'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from '$sendary-router';
import { Link } from 'sendary/Link';
import config from '$sendary-docs-config';
import { LayoutSlot } from '$sendary-docs-theme';

import { capitalizeFirstLetter, findSectionByPath } from '../config/docs-helpers';
import { CategoryMenu } from './components/category';
import { DocsSearch } from './components/docs-search';
import { Header } from './components/header';
import { TopProgressBar } from './components/progress';
import { prefetchSearchIndex } from './lib/docs-search';
import { dispatchSendaryEvent, SENDARY_EVENTS } from './lib/events';
import { applyTheme, readStoredTheme } from './lib/theme';
import { useBodyScrollLock } from './lib/use-body-scroll-lock';

export function DocsLayout({ children }: { children: ReactNode }) {
  const fullPathname = usePathname();
  const path = fullPathname.split('/')[1] ?? '';

  const target = findSectionByPath(config.sections, path);
  const isDocs = Boolean(target);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useBodyScrollLock(mobileSidebarOpen);

  useEffect(() => {
    applyTheme(readStoredTheme(config.theme.defaultMode));
  }, []);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [fullPathname]);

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

  const switcherSections = config.sections.filter((section) => section.showInSwitcher);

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
              aria-label="Open documentation navigation"
            >
              <i className="ri-menu-2-line"></i>
              <span>Menu</span>
              <span className="mobile-docs-bar-badge">{capitalizeFirstLetter(path)}</span>
            </button>

            <button
              className="mobile-docs-bar-btn"
              onClick={openToc}
              aria-label="Open table of contents"
            >
              <i className="ri-list-check-2"></i>
              <span>On this page</span>
            </button>
          </div>

          <div className="documentation">
            <aside className={`menu ${mobileSidebarOpen ? 'menu-open' : ''}`}>
              <div className="menu-header-mobile">
                <h3>{capitalizeFirstLetter(path)} Navigation</h3>
                <button
                  className="no-btn close-sidebar-btn"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Close menu"
                >
                  <i className="ri-close-line"></i>
                </button>
              </div>

              {config.search && (
                <button
                  className="docs-sidebar-search"
                  onClick={() => dispatchSendaryEvent(SENDARY_EVENTS.openSearch)}
                  onMouseEnter={prefetchSearchIndex}
                  onFocus={prefetchSearchIndex}
                  aria-label="Search documentation"
                >
                  <i className="ri-search-line"></i>
                  <span>Search docs</span>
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
                        <Link href={`/${section.title.toLowerCase()}/${section.target}`}>
                          <div className="category-button-icon">
                            <i className={`ri-${section.icon || 'book-open-line'}`}></i>
                          </div>
                          <div className="category-button-text">
                            <h4>{capitalizeFirstLetter(section.title)}</h4>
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
                aria-label="Close sidebar backdrop"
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
