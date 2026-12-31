import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runCLI, type CliOptions } from '../cli';

describe('@sendary/docs CLI (animaux)', () => {
  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  it('defaults to dev command in cwd when no args are passed', () => {
    const executor = vi.fn<(options: CliOptions) => void>();
    runCLI([], executor);

    expect(executor).toHaveBeenCalledTimes(1);
    expect(executor).toHaveBeenCalledWith({
      command: 'dev',
      root: resolve(process.cwd(), '.'),
      configFile: undefined,
      port: undefined,
      host: undefined,
      open: undefined,
      outDir: undefined,
      base: undefined,
    });
  });

  it('parses dev command with positional root and consecutive boolean flags', () => {
    const executor = vi.fn<(options: CliOptions) => void>();
    runCLI(['dev', 'my-docs', '--port', '4180', '--host', '--open'], executor);

    expect(executor).toHaveBeenCalledTimes(1);
    expect(executor).toHaveBeenCalledWith({
      command: 'dev',
      root: resolve(process.cwd(), 'my-docs'),
      configFile: undefined,
      port: 4180,
      host: true,
      open: true,
      outDir: undefined,
      base: undefined,
    });
  });

  it('parses build command with outDir, base, and config options', () => {
    const executor = vi.fn<(options: CliOptions) => void>();
    runCLI(
      ['build', '--outDir', 'public', '--base', '/docs/', '--config', 'custom.config.ts'],
      executor,
    );

    expect(executor).toHaveBeenCalledTimes(1);
    expect(executor).toHaveBeenCalledWith({
      command: 'build',
      root: resolve(process.cwd(), '.'),
      configFile: 'custom.config.ts',
      port: undefined,
      host: undefined,
      open: undefined,
      outDir: 'public',
      base: '/docs/',
    });
  });

  it('parses preview command with root and short -p port alias', () => {
    const executor = vi.fn<(options: CliOptions) => void>();
    runCLI(['preview', 'site', '-p', '5000'], executor);

    expect(executor).toHaveBeenCalledTimes(1);
    expect(executor).toHaveBeenCalledWith({
      command: 'preview',
      root: resolve(process.cwd(), 'site'),
      configFile: undefined,
      port: 5000,
      host: undefined,
      open: undefined,
      outDir: undefined,
      base: undefined,
    });
  });

  it('handles --version and --help without invoking executor', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const executor = vi.fn<(options: CliOptions) => void>();

    runCLI(['--version'], executor);
    expect(executor).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('sendary-docs'));

    logSpy.mockClear();
    runCLI(['--help'], executor);
    expect(executor).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalled();
  });
});
