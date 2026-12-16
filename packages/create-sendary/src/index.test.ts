import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp, toPackageName } from './index';

describe('create-sendary (QUAL-02)', () => {
  const originalCwd = process.cwd();
  let tempDir: string;

  afterEach(async () => {
    process.chdir(originalCwd);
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
