import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { afterEach, describe, expect, it } from 'vitest';

import { compilePageBatch } from '..';
import { compilePages } from '~/core/routing';
import { scanPageFiles } from '~/utils/fs';

describe('compilePageBatch', () => {
  const initialCwd = process.cwd();
  let directory: string;

  afterEach(async () => {
    process.chdir(initialCwd);
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('writes all client and server page modules in one batch', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-batch-'));
    const pagesDirectory = join(directory, 'pages');
    const nestedDirectory = join(pagesDirectory, 'nested');
    const outdir = join(directory, 'output');

    await mkdir(nestedDirectory, { recursive: true });
    await writeFile(join(pagesDirectory, 'index.tsx'), 'export default () => null;');
    await writeFile(join(nestedDirectory, 'about.tsx'), 'export default () => null;');

    process.chdir(directory);
    const pages = await compilePageBatch(
      [join(pagesDirectory, 'index.tsx'), join(nestedDirectory, 'about.tsx')],
      { outdir },
    );

    expect(Object.keys(pages)).toHaveLength(2);
    expect(existsSync(pages[join(pagesDirectory, 'index.tsx')].client)).toBe(true);
    expect(existsSync(pages[join(pagesDirectory, 'index.tsx')].server)).toBe(true);
    expect(existsSync(pages[join(nestedDirectory, 'about.tsx')].client)).toBe(true);
    expect(existsSync(pages[join(nestedDirectory, 'about.tsx')].server)).toBe(true);
  });

  it('can compile only client modules with asset imports omitted for SSR', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-client-batch-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, 'output');
    const page = join(pagesDirectory, 'index.tsx');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(page, 'export default () => null;');

    process.chdir(directory);
    const pages = await compilePageBatch([page], { outdir }, true, 'client');

    expect(existsSync(pages[page].client)).toBe(true);
    expect(existsSync(pages[page].server)).toBe(false);
  });

  it('tracks dependencies of pages including imported components', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-deps-batch-'));
    const pagesDirectory = join(directory, 'pages');
    const componentsDirectory = join(directory, 'components');
    const outdir = join(directory, 'output');
    const buttonFile = join(componentsDirectory, 'Button.tsx');
    const pageFile = join(pagesDirectory, 'index.tsx');

    await mkdir(pagesDirectory, { recursive: true });
    await mkdir(componentsDirectory, { recursive: true });
    await writeFile(buttonFile, 'export const Button = () => null;');
    await writeFile(
      pageFile,
      "import { Button } from '../components/Button'; export default () => Button();",
    );

    process.chdir(directory);
    const pages = await compilePageBatch([pageFile], { outdir });

    expect(pages[pageFile].dependencies).toBeDefined();
    expect(pages[pageFile].dependencies!.some((dep) => dep.includes('Button.tsx'))).toBe(
      true,
    );
    expect(pages[pageFile].dependencies!.some((dep) => dep.includes('index.tsx'))).toBe(
      true,
    );
  });

  it('filters non-page files, preserves root layout, handles assets, and compiles server JSX (IMP-07)', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-imp07-'));
    const pagesDirectory = join(directory, 'pages');
    const blogDirectory = join(pagesDirectory, 'blog');
    const outdir = join(directory, 'output');

    await mkdir(blogDirectory, { recursive: true });
    await writeFile(
      join(pagesDirectory, '_layout.tsx'),
      'export default ({ children }: any) => children;',
    );
    await writeFile(
      join(blogDirectory, '_layout.tsx'),
      'export default ({ children }: any) => children;',
    );
    await writeFile(
      join(pagesDirectory, 'index.tsx'),
      `import logo from './logo.svg';
import rawText from './note.txt?raw';
export function getStaticProps() {
  const el = <span>ok</span>;
  return { hasEl: Boolean(el) };
}
export default () => <div>{logo}{rawText}</div>;`,
    );
    await writeFile(join(pagesDirectory, 'logo.svg'), '<svg></svg>');
    await writeFile(join(pagesDirectory, 'note.txt'), 'hello');
    await writeFile(join(pagesDirectory, 'home.css'), 'body {}');
    await writeFile(join(pagesDirectory, 'index.test.tsx'), 'test("x", () => {});');
    await writeFile(join(pagesDirectory, '_helper.ts'), 'export const x = 1;');
    await writeFile(join(pagesDirectory, 'types.d.ts'), 'export type X = string;');

    const discovered = scanPageFiles(pagesDirectory);
    expect(discovered.some((f) => f.endsWith('index.tsx'))).toBe(true);
    expect(discovered.some((f) => f.endsWith('_layout.tsx'))).toBe(true);
    expect(discovered.some((f) => f.endsWith('home.css'))).toBe(false);
    expect(discovered.some((f) => f.endsWith('index.test.tsx'))).toBe(false);
    expect(discovered.some((f) => f.endsWith('_helper.ts'))).toBe(false);
    expect(discovered.some((f) => f.endsWith('types.d.ts'))).toBe(false);

    process.chdir(directory);
    const compiled = await compilePages({ outdir });

    expect(compiled['[layout]'].client.replace(/\\/g, '/')).toContain(
      '/client/_layout.js',
    );
    expect(compiled['[layout]:/blog']).toBeDefined();

    const indexClient = readFileSync(compiled['/index.tsx'].client, 'utf-8');
    expect(indexClient).not.toContain('\\\\');
    expect(indexClient).toContain('logo.svg');
    expect(indexClient).toContain('note.txt?raw');

    const indexServer = readFileSync(compiled['/index.tsx'].server, 'utf-8');
    expect(indexServer).toContain('react/jsx-runtime');
  });

  it('classifies pages as ssr or ssg from exports and rejects conflicting exports', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-render-mode-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, 'output');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(
      join(pagesDirectory, 'index.tsx'),
      'export function getStaticProps() { return { ok: true }; } export default () => null;',
    );
    await writeFile(join(pagesDirectory, 'about.tsx'), 'export default () => null;');
    await writeFile(
      join(pagesDirectory, 'profile.tsx'),
      'export function getServerSideProps() { return { user: "ada" }; } export default () => null;',
    );
    await writeFile(
      join(pagesDirectory, 'live.tsx'),
      'export const dynamic = true; export default () => null;',
    );

    process.chdir(directory);
    const compiled = await compilePages({ outdir });

    expect(compiled['/index.tsx'].renderMode).toBe('ssg');
    expect(compiled['/about.tsx'].renderMode).toBe('ssg');
    expect(compiled['/profile.tsx'].renderMode).toBe('ssr');
    expect(compiled['/live.tsx'].renderMode).toBe('ssr');

    const conflictFile = join(pagesDirectory, 'conflict.tsx');
    await writeFile(
      conflictFile,
      `export function getStaticProps() { return {}; }
export function getServerSideProps() { return {}; }
export default () => null;`,
    );

    await expect(compilePageBatch([conflictFile], { outdir })).rejects.toThrow(
      /cannot export both getServerSideProps and getStaticProps\/getStaticParams/,
    );
  });

  it('bundles JSON imports in server and ignoreAssets client builds', async () => {
    directory = await mkdtemp(join(tmpdir(), 'sendary-json-import-'));
    const pagesDirectory = join(directory, 'pages');
    const outdir = join(directory, 'output');
    const dataFile = join(directory, 'posts.json');
    const pageFile = join(pagesDirectory, 'index.tsx');

    await mkdir(pagesDirectory, { recursive: true });
    await writeFile(dataFile, JSON.stringify({ hello: { image: '/img/a.png' } }));
    await writeFile(
      pageFile,
      `import posts from '../posts.json';
export function getStaticParams() {
  return Object.keys(posts).map((slug) => ({ slug }));
}
export default () => <div>{posts.hello.image}</div>;`,
    );

    process.chdir(directory);
    const compiled = await compilePageBatch([pageFile], { outdir }, true);

    const clientCode = readFileSync(compiled[pageFile].client, 'utf-8');
    const serverCode = readFileSync(compiled[pageFile].server, 'utf-8');

    expect(clientCode).not.toContain('sendary:ignore');
    expect(clientCode).toContain('/img/a.png');
    expect(serverCode).not.toContain('sendary:ignore');
    expect(serverCode).toContain('/img/a.png');
    expect(
      compiled[pageFile].dependencies?.some((dep) => dep.includes('posts.json')),
    ).toBe(true);
  });
});
