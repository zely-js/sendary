import type { ReactNode } from 'react';

import { Link } from 'sendary/components';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <nav>
        <Link href="/">Home (SSG)</Link> <Link href="/live">Live (SSR)</Link>{' '}
        <Link href="/users/alice?tab=posts">User (SSR)</Link>
      </nav>

      <main>{children}</main>
    </>
  );
}
