import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp, resolveTemplate, runCLI, toPackageName } from './index';

describe('create-sendary (QUAL-02)', () => {
  const originalCwd = process.cwd();
  let tempDir: string;

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.restoreAllMocks();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('sanitizes directory names into valid package names', () => {
    expect(toPackageName('My Cool App!')).toBe('my-cool-app');
    expect(toPackageName('...leading-dots...')).toBe('leading-dots');
    expect(toPackageName('   ')).toBe('sendary-app');
  });

  it('resolves template options and rejects invalid or conflicting values', () => {
    expect(resolveTemplate()).toBe('ssg');
    expect(resolveTemplate('ssg')).toBe('ssg');
    expect(resolveTemplate('ssr')).toBe('ssr');
    expect(resolveTemplate('SSR')).toBe('ssr');
    expect(resolveTemplate('docs')).toBe('docs');
    expect(resolveTemplate('DOCS')).toBe('docs');
    expect(resolveTemplate(undefined, true)).toBe('ssr');
    expect(resolveTemplate(undefined, false, true)).toBe('docs');
    expect(() => resolveTemplate('unknown')).toThrow(/Unknown template/);
    expect(() => resolveTemplate(true)).toThrow(/Missing value/);
    expect(() => resolveTemplate('ssg', true)).toThrow(/Conflicting options/);
    expect(() => resolveTemplate('ssr', false, true)).toThrow(/Conflicting options/);
    expect(() => resolveTemplate(undefined, true, true)).toThrow(/Conflicting options/);
  });

  it('scaffolds starter template, renames gitignore, and updates package.json name', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tempDir = await mkdtemp(join(tmpdir(), 'create-sendary-test-'));
    process.chdir(tempDir);

    createApp('My Blog', false);

    const target = join(tempDir, 'My Blog');
    expect(existsSync(join(target, '.gitignore'))).toBe(true);
    expect(existsSync(join(target, 'gitignore'))).toBe(false);
    expect(existsSync(join(target, 'pages', 'index.tsx'))).toBe(true);

    const pkg = JSON.parse(readFileSync(join(target, 'package.json'), 'utf-8'));
    expect(pkg.name).toBe('my-blog');
  });

  it('scaffolds the hybrid SSR template with SSR pages and start script', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tempDir = await mkdtemp(join(tmpdir(), 'create-sendary-ssr-'));
    process.chdir(tempDir);

    createApp('My SSR App', false, 'ssr');

    const target = join(tempDir, 'My SSR App');
    expect(existsSync(join(target, '.gitignore'))).toBe(true);
    expect(existsSync(join(target, 'gitignore'))).toBe(false);
    expect(existsSync(join(target, 'pages', 'index.tsx'))).toBe(true);
    expect(existsSync(join(target, 'pages', 'live.tsx'))).toBe(true);
    expect(existsSync(join(target, 'pages', 'users', '[id].tsx'))).toBe(true);

    const pkg = JSON.parse(readFileSync(join(target, 'package.json'), 'utf-8'));
    expect(pkg.name).toBe('my-ssr-app');
    expect(pkg.type).toBe('module');
    expect(pkg.scripts.start).toBe('node dist/server/server.mjs');
  });

  it('supports --template ssr and --ssr via CLI', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tempDir = await mkdtemp(join(tmpdir(), 'create-sendary-cli-'));
    process.chdir(tempDir);

    runCLI(['app-via-flag', '--template', 'ssr']);
    expect(existsSync(join(tempDir, 'app-via-flag', 'pages', 'live.tsx'))).toBe(true);

    runCLI(['--ssr', 'app-via-shorthand']);
    expect(existsSync(join(tempDir, 'app-via-shorthand', 'pages', 'live.tsx'))).toBe(
      true,
    );

    runCLI(['docs-via-flag', '--template', 'docs']);
    expect(existsSync(join(tempDir, 'docs-via-flag', 'docs.config.ts'))).toBe(true);

    runCLI(['--docs', 'docs-via-shorthand']);
    expect(existsSync(join(tempDir, 'docs-via-shorthand', 'docs.config.ts'))).toBe(true);
  });

  it('scaffolds the @sendary/docs template with config, docs, and blog starter files', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tempDir = await mkdtemp(join(tmpdir(), 'create-sendary-docs-'));
    process.chdir(tempDir);

    createApp('My Docs', false, 'docs');

    const target = join(tempDir, 'My Docs');
    expect(existsSync(join(target, '.gitignore'))).toBe(true);
    expect(existsSync(join(target, 'gitignore'))).toBe(false);
    expect(existsSync(join(target, 'docs.config.ts'))).toBe(true);
    expect(existsSync(join(target, 'docs', 'overview', 'getting-started.mdx'))).toBe(
      true,
    );
    expect(existsSync(join(target, 'docs', 'guide', 'writing-docs.mdx'))).toBe(true);
    expect(existsSync(join(target, 'blog', 'welcome.mdx'))).toBe(true);

    const pkg = JSON.parse(readFileSync(join(target, 'package.json'), 'utf-8'));
    expect(pkg.name).toBe('my-docs');
    expect(pkg.scripts.dev).toBe('sendary-docs dev');
    expect(pkg.scripts.build).toBe('sendary-docs build');
    expect(pkg.dependencies['@sendary/docs']).toBeDefined();
  });

  it('rejects non-empty target directory unless force is true', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    tempDir = await mkdtemp(join(tmpdir(), 'create-sendary-force-'));
    const target = join(tempDir, 'existing-app');
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'existing.txt'), 'keep');

    process.chdir(tempDir);

    expect(() => createApp('existing-app', false)).toThrow(/not empty/);

    createApp('existing-app', true);
    expect(existsSync(join(target, 'package.json'))).toBe(true);
  });
});
