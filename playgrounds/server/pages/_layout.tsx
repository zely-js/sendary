import React from 'react';

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 640, margin: '40px auto' }}>
      <nav style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
        <a href="/">Home (Static)</a>
        <a href="/users/alice?tab=posts">Alice (SSR)</a>
        <a href="/users/legacy">Redirect</a>
        <a href="/users/missing">404</a>
      </nav>
      {children}
    </div>
  );
}
