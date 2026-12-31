'use client';

import { useEffect, useState } from 'react';
import { Link } from 'sendary/Link';
import config from '$sendary-docs-config';

import { findSectionByPath } from '../../config/docs-helpers';
import { dispatchSendaryEvent, SENDARY_EVENTS } from '../lib/events';
import { prefetchSearchIndex } from '../lib/docs-search';
import { useDocsLocale } from '../lib/i18n';
import { useBodyScrollLock } from '../lib/use-body-scroll-lock';
import { useTheme } from '../lib/use-theme';
import { Popover } from './popper';
import { TextLabel } from './label';
import { LocaleSelector } from './locale-selector';
import { ThemeSelector } from './theme-selector';

function isActiveHref(href: string, path: string): boolean {
  return href.split('/')[1]?.toLowerCase() === path.toLowerCase();
}

function useHeaderScrolled(path: string, route: string): boolean {
  const [isScrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const inSection = Boolean(findSectionByPath(config.sections, path));
    if (inSection) {
      setScrolled(true);
      return;
    }

    const handleScroll = () => {
      const windowScroll =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;

      const content = document.querySelector<HTMLElement>('.content');
      const contentScroll = content?.scrollTop ?? 0;

      setScrolled(windowScroll > 8 || contentScroll > 8);
    };

    const content = document.querySelector<HTMLElement>('.content');

    window.addEventListener('scroll', handleScroll, { passive: true });
    content?.addEventListener('scroll', handleScroll, { passive: true });

    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      content?.removeEventListener('scroll', handleScroll);
    };
  }, [path, route]);

  return isScrolled;
}

export function Header() {
  const {
    enabled: i18nEnabled,
    locale,
    defaultLocale,
    barePathname,
    config: localizedConfig,
    ui,
    localizePath,
  } = useDocsLocale();
  const path = barePathname.split('/')[1] ?? '';

  const { theme, toggle } = useTheme(config.theme.defaultMode);
  const isScrolled = useHeaderScrolled(path, barePathname);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useBodyScrollLock(mobileMenuOpen);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [barePathname]);

  useEffect(() => {
    const closeDrawer = () => setMobileMenuOpen(false);

    window.addEventListener(SENDARY_EVENTS.closeSidebar, closeDrawer);
    return () => window.removeEventListener(SENDARY_EVENTS.closeSidebar, closeDrawer);
  }, []);

  const toggleMobileMenu = () => setMobileMenuOpen((open) => !open);
  const closeMobileMenu = () => setMobileMenuOpen(false);
  const handlePrefetchSearch = () => prefetchSearchIndex(locale, defaultLocale);

  return (
    <header className={`header-container text ${isScrolled ? 'scrolled' : ''}`}>
      <div className="header">
        <div className="header-left">
          <Link className="item-1 logo" href={localizePath('/')}>
            {localizedConfig.name}
            {localizedConfig.badge && (
              <span className="docs-icon">{localizedConfig.badge}</span>
            )}
          </Link>

          <nav className="item-2 desktop-nav" aria-label="Main navigation">
            {localizedConfig.nav.map((item) => {
              if (item.type === 'popover') {
                return (
                  <Popover text={item.title} key={item.title}>
                    {item.children.map((child) => (
                      <div className="menu-item text-inter" key={child.title}>
                        <Link href={localizePath(child.href)} className="menu-container">
                          <div className="menu-icon">
                            <i className={child.icon}></i>
                          </div>
                          <div className="menu-content">
                            <h4>{child.title}</h4>
                            {child.description}
                          </div>
                        </Link>
                      </div>
                    ))}
                  </Popover>
                );
              }

              return (
                <Link
                  href={localizePath(item.href)}
                  className={`btn focuser ${
                    isActiveHref(item.href, path) ? 'active-link' : ''
                  }`}
                  key={item.title}
                >
                  {item.title}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="item-3">
          {config.search && (
            <button
              className="docs-search-box"
              onClick={() => dispatchSendaryEvent(SENDARY_EVENTS.openSearch)}
              onMouseEnter={handlePrefetchSearch}
              onFocus={handlePrefetchSearch}
              aria-label={ui.searchLabel}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <i className="ri-search-line" aria-hidden="true"></i>
              <span>{ui.searchDocs}</span>
              <kbd>Ctrl K</kbd>
            </button>
          )}
          <div className="desktop-actions">
            {localizedConfig.changelog && (
              <TextLabel text={localizedConfig.changelog.label}>
                <Link
                  href={localizePath(localizedConfig.changelog.href)}
                  aria-label={localizedConfig.changelog.label}
                >
                  <p className="news-bell">
                    <i className="ri-receipt-line"></i>
                  </p>
                </Link>
              </TextLabel>
            )}

            <LocaleSelector variant="header" />

            <ThemeSelector theme={theme} onToggle={toggle} />

            {config.github && (
              <TextLabel text="GitHub">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={config.github}
                  className="big-icon"
                  aria-label={ui.githubRepo}
                >
                  <i className="ri-github-fill"></i>
                </a>
              </TextLabel>
            )}
          </div>

          <div className="mobile-actions">
            {config.search && (
              <button
                className="no-btn docs-search-trigger"
                onClick={() => dispatchSendaryEvent(SENDARY_EVENTS.openSearch)}
                onMouseEnter={handlePrefetchSearch}
                onFocus={handlePrefetchSearch}
                aria-label={ui.searchLabel}
              >
                <i className="ri-search-line"></i>
              </button>
            )}

            <ThemeSelector theme={theme} onToggle={toggle} />

            <button
              className="no-btn mobile-hamburger-btn"
              onClick={toggleMobileMenu}
              aria-label={ui.navigation}
              aria-expanded={mobileMenuOpen}
            >
              <i className={mobileMenuOpen ? 'ri-close-line' : 'ri-menu-line'}></i>
            </button>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="mobile-menu-overlay" onClick={closeMobileMenu}>
          <div className="mobile-menu-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-links">
              {localizedConfig.nav.map((item) => {
                if (item.type === 'popover') {
                  return item.children.map((child) => (
                    <Link
                      key={child.title}
                      href={localizePath(child.href)}
                      className="mobile-menu-item"
                      onClick={closeMobileMenu}
                    >
                      <i className={child.icon}></i>
                      <span>{child.title}</span>
                    </Link>
                  ));
                }

                return (
                  <Link
                    key={item.title}
                    href={localizePath(item.href)}
                    className={`mobile-menu-item ${
                      isActiveHref(item.href, path) ? 'active' : ''
                    }`}
                    onClick={closeMobileMenu}
                  >
                    <i
                      className={
                        item.title.toLowerCase() === 'docs'
                          ? 'ri-book-open-line'
                          : 'ri-file-list-line'
                      }
                    ></i>
                    <span>{item.title}</span>
                  </Link>
                );
              })}

              {localizedConfig.changelog && (
                <Link
                  href={localizePath(localizedConfig.changelog.href)}
                  className="mobile-menu-item"
                  onClick={closeMobileMenu}
                >
                  <i className="ri-receipt-line"></i>
                  <span>{localizedConfig.changelog.label}</span>
                </Link>
              )}

              {config.github && (
                <a
                  href={config.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mobile-menu-item"
                  onClick={closeMobileMenu}
                >
                  <i className="ri-github-fill"></i>
                  <span>{ui.githubRepo}</span>
                </a>
              )}
            </div>

            <div className="mobile-menu-footer">
              {i18nEnabled && (
                <div className="mobile-theme-switch mobile-locale-switch">
                  <span>{ui.language}</span>
                  <LocaleSelector variant="mobile" />
                </div>
              )}
              <div className="mobile-theme-switch">
                <span>{ui.appearance}</span>
                <ThemeSelector theme={theme} onToggle={toggle} />
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
