# @sendary/i18n

Zero-dependency internationalization (i18n) plugin, routing helpers, and React components for [Sendary](https://sendary.vercel.app).

## Installation

```bash
npm install @sendary/i18n
# or
yarn add @sendary/i18n
# or
pnpm add @sendary/i18n
```

## Quick Start

Register `sendaryI18n()` before `sendary()` in `vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sendary } from 'sendary';
import { sendaryI18n } from '@sendary/i18n';

export default defineConfig({
  plugins: [
    react(),
    sendaryI18n({
      defaultLocale: 'en',
      locales: ['en', 'ko'],
      labels: { en: 'English', ko: '한국어' },
      messagesDir: 'messages',
      site: 'https://example.com',
    }),
    sendary(),
  ],
});
```

Add the virtual module types in `env.d.ts`:

```ts
import 'sendary/env.d.ts';
import '@sendary/i18n/env.d.ts';
```

Use the hooks and components from `@sendary/i18n/client`:

```tsx
import {
  I18nHtmlSync,
  LocaleLink,
  LocaleSwitcher,
  useTranslations,
} from '@sendary/i18n/client';

export default function Home() {
  const t = useTranslations('home');

  return (
    <main>
      <I18nHtmlSync />
      <LocaleSwitcher />
      <h1>{t('title', { name: 'Sendary' })}</h1>
      <LocaleLink href="/about">About</LocaleLink>
    </main>
  );
}
```

## Documentation

Read the full guide at [sendary.vercel.app/sendary-i18n/getting-started](https://sendary.vercel.app/sendary-i18n/getting-started).
