import { describe, expect, it } from 'vitest';

import { normalizeViteAliases, stripServerExports } from '../vite-transform';

describe('Vite-native page transform & aliases (ARCH-01)', () => {
  it('strips getStaticProps and getStaticParams while preserving page default export', async () => {
    const source = `
import { readFileSync } from 'node:fs';

export async function getStaticParams() {
  return [{ id: '1' }];
}

export const getStaticProps = async ({ params }: any) => {
  return { content: readFileSync(params.id, 'utf-8') };
};

export default function Page({ props }: any) {
  return <div>{props.content}</div>;
}
`;

    const result = await stripServerExports(source, 'page.tsx');
    expect(result.stripped).toBe(true);
    expect(result.code).not.toContain('getStaticParams');
    expect(result.code).not.toContain('getStaticProps');
    expect(result.code).toContain('export default function Page');
  });

  it('normalizes both object and array Vite resolve.alias forms', () => {
    expect(normalizeViteAliases({ '@': '/src' })).toEqual([
      { find: '@', replacement: '/src' },
    ]);
    expect(
      normalizeViteAliases([{ find: /^@ui\//, replacement: '/packages/ui/' }]),
    ).toEqual([{ find: /^@ui\//, replacement: '/packages/ui/' }]);
  });
});
