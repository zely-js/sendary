import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CompiledRouteEntry } from '~/core/routing';
import { createServerBuild } from '~/vite/builder/server';

describe('createServerBuild serverOutDir', () => {
  const originalCwd = process.cwd();
  let tempDir: string;
  let pages: Record<string, CompiledRouteEntry>;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sendary-server-outdir-'));
    process.chdir(tempDir);

    const pagesDir = join(tempDir, 'pages');
    await mkdir(pagesDir, { recursive: true });
    const pageSource = join(pagesDir, 'live.tsx');
    await writeFile(
      pageSource,
      `export const dynamic = true;
export default function Live() {
  return null;
}
`,
      'utf-8',
    );

    pages = {
      '/live': {
        source: pageSource,
        client: join(tempDir, '.sendary', 'client', 'live.js'),
        server: '',
        renderMode: 'ssr',
      },
    };
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(tempDir, { recursive: true, force: true });
  });

  it('defaults to <outDir>/server with staticDir pointing to ".."', async () => {
    const result = await createServerBuild(
      pages,
      'dist',
      '<html><body><div id="_app"></div></body></html>',
      {},
    );

    expect(result).not.toBeNull();
    expect(result!.outDir).toBe(join(tempDir, 'dist', 'server'));
    expect(result!.entryFile).toBe(join(tempDir, 'dist', 'server', 'entry.mjs'));
    expect(result!.serverFile).toBe(join(tempDir, 'dist', 'server', 'server.mjs'));

    const serverSource = await readFile(result!.serverFile!, 'utf-8');
    expect(serverSource).toContain('const staticDir = resolve(__dirname, "..");');
  });

  it('writes server files to a custom sibling serverOutDir and adjusts staticDir', async () => {
    const result = await createServerBuild(
      pages,
      'dist',
      '<html><body><div id="_app"></div></body></html>',
      {},
      {},
      { serverOutDir: 'server' },
    );

    expect(result).not.toBeNull();
    expect(result!.outDir).toBe(join(tempDir, 'server'));
    expect(result!.entryFile).toBe(join(tempDir, 'server', 'entry.mjs'));
    expect(result!.serverFile).toBe(join(tempDir, 'server', 'server.mjs'));
    expect(result!.manifestFile).toBe(join(tempDir, 'server', 'manifest.json'));

    const serverSource = await readFile(result!.serverFile!, 'utf-8');
    expect(serverSource).toContain('const staticDir = resolve(__dirname, "../dist");');
  });

  it('computes relative staticDir for nested serverOutDir', async () => {
    const result = await createServerBuild(
      pages,
      'dist',
      '<html><body><div id="_app"></div></body></html>',
      {},
      {},
      { serverOutDir: 'dist/ssr/node' },
    );

    expect(result).not.toBeNull();
    expect(result!.outDir).toBe(join(tempDir, 'dist', 'ssr', 'node'));

    const serverSource = await readFile(result!.serverFile!, 'utf-8');
    expect(serverSource).toContain('const staticDir = resolve(__dirname, "../..");');
  });

  it('passes serverOutDir to custom adapter generate context', async () => {
    let capturedServerOutDir = '';

    const result = await createServerBuild(
      pages,
      'dist',
      '<html><body><div id="_app"></div></body></html>',
      {},
      {},
      {
        serverOutDir: 'custom-out/ssr',
        adapter: {
          filename: 'custom.mjs',
          generate: (ctx) => {
            capturedServerOutDir = ctx.serverOutDir;
            return `export { handler } from ${JSON.stringify(ctx.entryImport)};\n`;
          },
        },
      },
    );

    expect(result).not.toBeNull();
    expect(capturedServerOutDir).toBe(join(tempDir, 'custom-out', 'ssr'));
    expect(result!.serverFile).toBe(join(tempDir, 'custom-out', 'ssr', 'custom.mjs'));
  });
});
