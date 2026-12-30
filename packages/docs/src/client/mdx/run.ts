import { runSync } from '@mdx-js/mdx';
import type { ComponentType } from 'react';
import * as runtime from 'react/jsx-runtime';

export type MdxComponent = ComponentType<{ components?: Record<string, any> }>;

export function runMdx(code: string): MdxComponent {
  const { default: Content } = runSync(code, runtime as any);
  return Content as MdxComponent;
}
