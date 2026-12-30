import { compile, type CompileOptions } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import rehypePrettyCode from 'rehype-pretty-code';

import { tryGetRuntimeConfig } from '../../config/runtime';

export async function compileMdx(
  content: string,
  overrides?: {
    codeTheme?: { dark: string; light: string };
    remarkPlugins?: any[];
    rehypePlugins?: any[];
  },
): Promise<string> {
  if (typeof window !== 'undefined') {
    throw new Error('compileMdx should run on server only');
  }

  const runtime = tryGetRuntimeConfig();
  const codeTheme = overrides?.codeTheme ??
    runtime?.mdx.codeTheme ?? {
      dark: 'material-theme-palenight',
      light: 'github-light',
    };
  const extraRemarkPlugins = overrides?.remarkPlugins ?? runtime?.mdx.remarkPlugins ?? [];
  const extraRehypePlugins = overrides?.rehypePlugins ?? runtime?.mdx.rehypePlugins ?? [];

  const options: CompileOptions = {
    format: 'mdx',
    outputFormat: 'function-body',
    remarkPlugins: [remarkGfm, ...extraRemarkPlugins],
    development: false,
    rehypePlugins: [
      [
        rehypePrettyCode as any,
        {
          theme: codeTheme,
          keepBackground: false,
        },
      ],
      ...extraRehypePlugins,
    ],
  };

  const code = await compile(content, options);
  return String(code);
}
