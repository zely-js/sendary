declare module '$sendary-i18n-config' {
  import type { I18nClientConfig } from './dist/index';
  const config: I18nClientConfig;
  export default config;
}

declare module 'sendary/router' {
  export * from '$sendary-router';
}

declare module 'sendary/Link' {
  export { Link, default, type LinkPrefetchStrategy } from '../sendary/dist/Link';
}
