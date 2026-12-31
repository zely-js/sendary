import type { ComponentType } from 'react';
import * as runtime from 'react/jsx-runtime';

export type MdxComponent = ComponentType<{ components?: Record<string, any> }>;

export function runMdx(code: string): MdxComponent {
  // Matches @mdx-js/mdx's runSync for `outputFormat: 'function-body'` without
  // pulling the Node/CJS MDX compiler dependency tree (acorn-jsx, unified, etc.) into the browser.
  const mod = new Function(String(code))(runtime) as { default: MdxComponent };
  return mod.default;
}
