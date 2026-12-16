import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Image } from '../Image';
import { readImageDimensions } from '~/vite/image-plugin';

describe('<Image /> & image pipeline (FEAT-04)', () => {
  it('renders lazy async img by default and supports priority loading', () => {
    const lazyHtml = renderToStaticMarkup(<Image src="/hero.jpg" alt="Hero" />);
    expect(lazyHtml).toContain('loading="lazy"');
    expect(lazyHtml).toContain('decoding="async"');
    expect(lazyHtml).toContain('src="/hero.jpg"');

    const eagerHtml = renderToStaticMarkup(<Image src="/hero.jpg" alt="Hero" priority />);
    expect(eagerHtml).toContain('loading="eager"');
  });

  it('renders <picture> with <source> elements and intrinsic dimensions for optimized assets', () => {
    const html = renderToStaticMarkup(
      <Image
        src={{
          src: '/assets/hero.png',
          width: 1200,
          height: 630,
          sources: [
            { type: 'image/avif', srcSet: '/assets/hero.avif' },
            { type: 'image/webp', srcSet: '/assets/hero.webp' },
          ],
        }}
        alt="Hero"
      />,
    );

    expect(html).toContain('<picture>');
    expect(html).toContain('<source type="image/avif" srcSet="/assets/hero.avif"/>');
    expect(html).toContain('<source type="image/webp" srcSet="/assets/hero.webp"/>');
    expect(html).toContain('width="1200"');
    expect(html).toContain('height="630"');
  });

  it('extracts intrinsic dimensions from PNG and SVG buffers', () => {
    // Minimal PNG header with 800x600 IHDR
    const png = Buffer.alloc(24);
    png[0] = 0x89;
    png[1] = 0x50;
    png.writeUInt32BE(800, 16);
    png.writeUInt32BE(600, 20);
    expect(readImageDimensions(png, '.png')).toEqual({ width: 800, height: 600 });

    const svg = Buffer.from('<svg viewBox="0 0 320 180"></svg>', 'utf-8');
    expect(readImageDimensions(svg, '.svg')).toEqual({ width: 320, height: 180 });
  });
});
