declare module '$sendary-docs-config' {
  import type { ClientDocsConfig } from './dist/index';
  const config: ClientDocsConfig;
  export default config;
}

declare module '$sendary-docs-theme' {
  import type { ComponentType } from 'react';
  export const mdxComponents: Record<string, ComponentType<any>>;
  export const LayoutSlot: ComponentType<any> | null;
}

declare module 'sendary/router' {
  export * from '$sendary-router';
}

declare module 'sendary/Link' {
  export { Link, type LinkProps, type LinkPrefetchStrategy } from '../sendary/dist/Link';
}
