import React from 'react';
import { Link } from 'sendary/Link';

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 680, margin: '40px auto' }}
    >
      <nav style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <Link href="/">Home (SSG)</Link>
        <Link href="/about">About (Static)</Link>
        <Link href="/users/alice?tab=posts">Alice (SSR)</Link>
        <Link href="/users/bob?tab=likes">Bob (SSR)</Link>
        <Link href="/live">Live (dynamic)</Link>
        <a href="/users/legacy">Redirect (302)</a>
        <a href="/users/missing">404</a>
      </nav>
      {children}
    </div>
  );
}
