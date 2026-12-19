import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { DefaultError } from '../components/_error';

describe('DefaultError', () => {
  it('renders the default 404 page with status, message, and home link', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const html = renderToStaticMarkup(React.createElement(DefaultError));

    expect(html).toContain('class="__sendary_error"');
    expect(html).toContain('>404<');
    expect(html).toContain('>Page not found<');
    expect(html).toContain('href="/"');
    expect(html).toContain('Go back home');
    expect(errorSpy).not.toHaveBeenCalled();

    errorSpy.mockRestore();
  });

  it('renders custom status codes and messages', () => {
    const html = renderToStaticMarkup(
      React.createElement(DefaultError, {
        status: 500,
        message: 'Internal Server Error',
      }),
    );

    expect(html).toContain('>500<');
    expect(html).toContain('>Internal Server Error<');
  });
});
