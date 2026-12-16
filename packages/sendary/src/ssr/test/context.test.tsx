import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Head } from '~/components/Head';
import { Island } from '~/components/Island';
import { getSSRContext, runWithSSRContext } from '../context';

describe('AsyncLocalStorage SSR context (ARCH-02)', () => {
  it('isolates concurrent async renders, head entries, and island counters', async () => {
    const renderOne = async (pathname: string, title: string, delayMs: number) => {
      const ctx = {
        pathname,
        params: { slug: pathname.slice(1) },
        preload: [] as string[],
        head: [] as any[],
      };

      return runWithSSRContext(ctx, async () => {
        await new Promise((r) => setTimeout(r, delayMs));
        const active = getSSRContext();
        const html = renderToStaticMarkup(
          <div>
            <Head>
              <title>{title}</title>
            </Head>
            <Island hydrate="load">
              <span>{title}</span>
            </Island>
          </div>,
        );
        return {
          pathname: active?.pathname,
          head: active?.head,
          html,
        };
      });
    };

    const [a, b] = await Promise.all([
      renderOne('/alpha', 'Alpha Page', 20),
      renderOne('/beta', 'Beta Page', 5),
    ]);

    expect(a.pathname).toBe('/alpha');
    expect(b.pathname).toBe('/beta');
    expect(a.head).toHaveLength(1);
    expect(a.head![0].data).toContain('Alpha Page');
    expect(b.head).toHaveLength(1);
    expect(b.head![0].data).toContain('Beta Page');
    expect(a.html).toContain('data-sendary-island-id="0"');
    expect(b.html).toContain('data-sendary-island-id="0"');
  });
});
