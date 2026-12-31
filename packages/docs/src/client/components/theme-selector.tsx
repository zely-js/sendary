'use client';

import { useDocsLocale } from '../lib/i18n';
import type { Theme } from '../lib/theme';
import { TextLabel } from './label';

export function ThemeSelector({
  theme,
  onToggle,
}: {
  theme: Theme;
  onToggle: () => void;
}) {
  const { ui } = useDocsLocale();
  const isDark = theme === 'dark';

  return (
    <TextLabel text={ui.toggleTheme}>
      <button
        className="theme-toggle-btn"
        aria-label={isDark ? ui.switchToLight : ui.switchToDark}
        onClick={onToggle}
      >
        <i className={isDark ? 'ri-moon-line' : 'ri-sun-line'}></i>
      </button>
    </TextLabel>
  );
}
