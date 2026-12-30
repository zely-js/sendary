'use client';

import { useEffect, useState } from 'react';
import { usePathname } from '$sendary-router';
import { Link } from 'sendary/Link';
import config from '$sendary-docs-config';

import { findSectionByPath } from '../../config/docs-helpers';
import { dispatchSendaryEvent, SENDARY_EVENTS } from '../lib/events';
import { prefetchSearchIndex } from '../lib/docs-search';
import { useBodyScrollLock } from '../lib/use-body-scroll-lock';
import { useTheme } from '../lib/use-theme';
import { Popover } from './popper';
import { TextLabel } from './label';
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
  const fullPathname = usePathname();
  const path = fullPathname.split('/')[1] ?? '';

  const { theme, toggle } = useTheme(config.theme.defaultMode);
  const isScrolled = useHeaderScrolled(path, fullPathname);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useBodyScrollLock(mobileMenuOpen);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [fullPathname]);

  useEffect(() => {
    const closeDrawer = () => setMobileMenuOpen(false);

    window.addEventListener(SENDARY_EVENTS.closeSidebar, closeDrawer);
    return () => window.removeEventListener(SENDARY_EVENTS.closeSidebar, closeDrawer);
  }, []);

  const toggleMobileMenu = () => setMobileMenuOpen((open) => !open);
  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <header className={`header-container text ${isScrolled ? 'scrolled' : ''}`}>
      <div className="header">
        <div className="header-left">
          <Link className="item-1 logo" href="/">
            {config.name}
            {config.badge && <span className="docs-icon">{config.badge}</span>}
          </Link>

          <nav className="item-2 desktop-nav" aria-label="Main navigation">
            {config.nav.map((item) => {
              if (item.type === 'popover') {
                return (
                  <Popover text={item.title} key={item.title}>
                    {item.children.map((child) => (
                      <div className="menu-item text-inter" key={child.title}>
                        <Link href={child.href} className="menu-container">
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
                  href={item.href}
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
              onMouseEnter={prefetchSearchIndex}
              onFocus={prefetchSearchIndex}
              aria-label="Search documentation"
              aria-keyshortcuts="Control+K Meta+K"
            >
              <i className="ri-search-line" aria-hidden="true"></i>
              <span>Search docs...</span>
              <kbd>Ctrl K</kbd>
            </button>
          )}
          <div className="desktop-actions">
            {config.changelog && (
              <TextLabel text={config.changelog.label}>
                <Link href={config.changelog.href} aria-label={config.changelog.label}>
                  <p className="news-bell">
                    <i className="ri-receipt-line"></i>
                  </p>
                </Link>
              </TextLabel>
            )}

            <ThemeSelector theme={theme} onToggle={toggle} />

            {config.github && (
              <TextLabel text="GitHub">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={config.github}
                  className="big-icon"
                  aria-label="GitHub repository"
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
                onMouseEnter={prefetchSearchIndex}
                onFocus={prefetchSearchIndex}
                aria-label="Search documentation"
              >
                <i className="ri-search-line"></i>
              </button>
            )}

            <ThemeSelector theme={theme} onToggle={toggle} />

            <button
              className="no-btn mobile-hamburger-btn"
              onClick={toggleMobileMenu}
              aria-label="Toggle navigation menu"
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
              {config.nav.map((item) => {
                if (item.type === 'popover') {
                  return item.children.map((child) => (
                    <Link
                      key={child.title}
                      href={child.href}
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
                    href={item.href}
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

              {config.changelog && (
                <Link
                  href={config.changelog.href}
                  className="mobile-menu-item"
                  onClick={closeMobileMenu}
                >
                  <i className="ri-receipt-line"></i>
                  <span>{config.changelog.label}</span>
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
                  <span>GitHub Repository</span>
                </a>
              )}
            </div>

            <div className="mobile-menu-footer">
              <div className="mobile-theme-switch">
                <span>Appearance</span>
                <ThemeSelector theme={theme} onToggle={toggle} />
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
