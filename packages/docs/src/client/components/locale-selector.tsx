'use client';

import { useEffect, useRef, useState } from 'react';
import { Link } from 'sendary/Link';

import { useDocsLocale } from '../lib/i18n';

export function LocaleSelector({
  variant = 'header',
}: {
  variant?: 'header' | 'mobile';
}) {
  const { enabled, locale, locales, ui, getSwitchLocalePath } = useDocsLocale();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  if (!enabled) return null;

  if (variant === 'mobile') {
    return (
      <div className="mobile-locale-options" role="group" aria-label={ui.language}>
        {locales.map((item) => {
          const isActive = item.locale === locale;
          return (
            <Link
              key={item.locale}
              href={getSwitchLocalePath(item.locale)}
              className={`mobile-locale-option${isActive ? ' active' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              hrefLang={item.lang}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <div className="locale-selector" ref={containerRef}>
      <button
        type="button"
        className="locale-toggle-btn"
        onClick={() => setOpen((current) => !current)}
        aria-label={ui.language}
        aria-expanded={open}
        aria-haspopup="menu"
        title={ui.language}
      >
        <i className="ri-translate-2" aria-hidden="true"></i>
        <span className="locale-toggle-code">{locale.toUpperCase()}</span>
      </button>

      {open && (
        <div className="locale-dropdown" role="menu" aria-label={ui.language}>
          {locales.map((item) => {
            const isActive = item.locale === locale;
            return (
              <Link
                key={item.locale}
                href={getSwitchLocalePath(item.locale)}
                role="menuitem"
                className={`locale-dropdown-item${isActive ? ' active' : ''}`}
                aria-current={isActive ? 'true' : undefined}
                hrefLang={item.lang}
                onClick={() => setOpen(false)}
              >
                <span>{item.label}</span>
                {isActive && <i className="ri-check-line" aria-hidden="true"></i>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
