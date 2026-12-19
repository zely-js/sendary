import React, { useEffect } from 'react';

export interface ErrorProps {
  status?: number | string;
  message?: string;
  detail?: string;
}

const defaultProps: ErrorProps = {
  status: 404,
  message: 'Page not found',
  detail: undefined,
};

const ERROR_STYLES = `
.__sendary_error {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  width: 100%;
  padding: 24px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  color: inherit;
  text-align: center;
}

.__sendary_error_row {
  display: flex;
  align-items: center;
  justify-content: center;
}

.__sendary_error_status {
  margin: 0;
  padding-right: 20px;
  margin-right: 20px;
  font-size: 24px;
  font-weight: 600;
  line-height: 44px;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  border-right: 1px solid rgba(128, 128, 128, 0.32);
}

.__sendary_error_message {
  margin: 0;
  font-size: 14px;
  font-weight: 400;
  line-height: 1.5;
  opacity: 0.78;
  text-align: left;
}

.__sendary_error_link {
  margin-top: 24px;
  font-size: 13px;
  font-weight: 500;
  color: inherit;
  opacity: 0.65;
  text-decoration: none;
  border-bottom: 1px solid transparent;
  padding-bottom: 1px;
  transition: opacity 140ms ease, border-color 140ms ease;
}

.__sendary_error_link:hover {
  opacity: 1;
  border-bottom-color: currentColor;
}

.__sendary_error_link:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 4px;
  border-radius: 2px;
  opacity: 1;
}

@media (max-width: 480px) {
  .__sendary_error_row {
    flex-direction: column;
    gap: 8px;
  }

  .__sendary_error_status {
    padding-right: 0;
    margin-right: 0;
    border-right: none;
    line-height: 1.2;
  }

  .__sendary_error_message {
    text-align: center;
  }
}
`;

export const DefaultError = ({ status, message, detail }: ErrorProps = defaultProps) => {
  const resolvedStatus = status ?? defaultProps.status;
  const resolvedMessage = message ?? defaultProps.message;

  useEffect(() => {
    const suffix = detail ? ` (detail: ${detail})` : '';
    console.error(`[status: ${resolvedStatus}] ${resolvedMessage}${suffix}`);
  }, [resolvedStatus, resolvedMessage, detail]);

  return React.createElement('div', { className: '__sendary_error' }, [
    React.createElement('style', { key: 'style' }, ERROR_STYLES),
    React.createElement('div', { key: 'row', className: '__sendary_error_row' }, [
      React.createElement(
        'h1',
        { key: 'status', className: '__sendary_error_status' },
        String(resolvedStatus),
      ),
      React.createElement(
        'p',
        { key: 'message', className: '__sendary_error_message' },
        resolvedMessage,
      ),
    ]),
    React.createElement(
      'a',
      {
        key: 'home',
        href: '/',
        className: '__sendary_error_link',
      },
      'Go back home',
    ),
  ]);
};
