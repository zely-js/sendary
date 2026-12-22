import { describe, expect, it, vi } from 'vitest';

import { normalizeViteAliases, stripServerExports } from '../vite-transform';
import { getExports } from '../utils';
import { Spinner } from '~/utils/spinner';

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
    expect(result.code).not.toContain('node:fs');
    expect(result.code).toContain('export default function Page');
  });

  it('prunes server-only imports, keeps side-effect imports, and handles multi-declarator exports', async () => {
    const source = `
import './page.css';
import { queryDb } from '../lib/db';
import { formatTitle } from '../lib/format';

export const dynamic = true, clientFlag = 'v1';

export async function getServerSideProps() {
  return { items: await queryDb() };
}

export default function Page({ props }: any) {
  return <div>{formatTitle(props.title)}-{clientFlag}</div>;
}
`;

    const result = await stripServerExports(source, 'page.tsx');
    expect(result.stripped).toBe(true);
    expect(result.code).toContain("import './page.css'");
    expect(result.code).toContain("import { formatTitle } from '../lib/format'");
    expect(result.code).not.toContain('queryDb');
    expect(result.code).not.toContain('getServerSideProps');
    expect(result.code).not.toContain('dynamic');
    expect(result.code).toContain("export const clientFlag = 'v1';");
  });

  it('normalizes both object and array Vite resolve.alias forms', () => {
    expect(normalizeViteAliases({ '@': '/src' })).toEqual([
      { find: '@', replacement: '/src' },
    ]);
    expect(
      normalizeViteAliases([{ find: /^@ui\//, replacement: '/packages/ui/' }]),
    ).toEqual([{ find: /^@ui\//, replacement: '/packages/ui/' }]);
  });

  it('surfaces oxc-parser syntax errors immediately and Spinner handles non-TTY streams (DX-01)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        getExports('export default function Broken( {', 'broken.tsx'),
      ).rejects.toThrow(SyntaxError);
    } finally {
      errorSpy.mockRestore();
    }

    const originalIsTTY = process.stdout.isTTY;
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      Object.defineProperty(process.stdout, 'isTTY', {
        value: false,
        configurable: true,
      });
      const sp = new Spinner({ message: 'Working' });
      sp.start();
      expect(sp.processor).toBeUndefined();
      sp.stop('Done');
      expect(writeSpy).toHaveBeenCalledWith('Done\n');
    } finally {
      Object.defineProperty(process.stdout, 'isTTY', {
        value: originalIsTTY,
        configurable: true,
      });
      writeSpy.mockRestore();
    }
  });
});
