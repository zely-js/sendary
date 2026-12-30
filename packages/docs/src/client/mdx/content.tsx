'use client';

import { useMemo, type ReactElement } from 'react';
import { mdxComponents as userMdxComponents } from '$sendary-docs-theme';

import { defaultMdxComponents } from './components';
import { runMdx } from './run';

interface ContentProps {
  content: string;
  components?: Record<string, any>;
}

export function Content({ content, components }: ContentProps): ReactElement {
  const MDX = useMemo(() => runMdx(content), [content]);
  const merged = useMemo(
    () => ({
      ...defaultMdxComponents,
      ...(userMdxComponents || {}),
      ...(components || {}),
    }),
    [components],
  );

  return <MDX components={merged} />;
}
