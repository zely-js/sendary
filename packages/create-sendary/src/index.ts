#!/usr/bin/env node

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

import animaux from 'animaux';

import { version } from '../package.json';

export type TemplateName = 'ssg' | 'ssr' | 'docs';

const defaultDirectory = 'sendary-app';
const templateDirectories: Record<TemplateName, string> = {
  ssg: join(__dirname, '..', 'template'),
  ssr: join(__dirname, '..', 'template-ssr'),
  docs: join(__dirname, '..', 'template-docs'),
};

interface CLIOptions {
  __?: string[];
  force?: boolean | string;
  template?: string | boolean;
  ssr?: boolean | string;
  docs?: boolean | string;
}

export function resolveTemplate(
  template?: string | boolean,
  ssr?: boolean,
  docs?: boolean,
): TemplateName {
  if (ssr && docs) {
    throw new Error('Conflicting options: --ssr cannot be combined with --docs.');
  }

  if (ssr) {
    if (typeof template === 'string' && template.trim() && template !== 'ssr') {
      throw new Error(
        `Conflicting options: --ssr cannot be combined with --template ${template}.`,
      );
    }
    return 'ssr';
  }

  if (docs) {
    if (typeof template === 'string' && template.trim() && template !== 'docs') {
      throw new Error(
        `Conflicting options: --docs cannot be combined with --template ${template}.`,
      );
    }
    return 'docs';
  }

  if (template === undefined || template === false || template === '') {
    return 'ssg';
  }

  if (template === true) {
    throw new Error('Missing value for --template. Available templates: ssg, ssr, docs');
  }

  const normalized = template.trim().toLowerCase();
  if (normalized === 'ssg' || normalized === 'ssr' || normalized === 'docs') {
    return normalized;
  }

  throw new Error(
    `Unknown template: "${template}". Available templates: ${Object.keys(templateDirectories).join(', ')}`,
  );
}

export function runCLI(argv = process.argv.slice(2)) {
  // The CJS build exposes the CLI factory as a nested `default` export.
  const createProgram =
    typeof animaux === 'function'
      ? animaux
      : (animaux as unknown as { default: typeof animaux }).default;

  const app = createProgram({ name: 'create-sendary' })
    .version(version)
    .option('--force', 'Create the app even if the target directory is not empty')
    .option('--template, -t', 'Template to use (ssg, ssr, or docs)')
    .option('--ssr', 'Use the hybrid SSG + SSR template')
    .option('--docs', 'Use the @sendary/docs documentation template');

  app.action(({ options }) => {
    const { __: positional = [], force, template, ssr, docs } = options as CLIOptions;

    let directory = positional[0];
    let overwrite = force === true;
    let useSsr = ssr === true;
    let useDocs = docs === true;

    // `animaux` treats the token after boolean flags like `--force` or `--ssr` as their value.
    if (typeof force === 'string' && force !== 'true' && force !== 'false') {
      directory ??= force;
      overwrite = true;
    }

    if (typeof ssr === 'string' && ssr !== 'true' && ssr !== 'false') {
      directory ??= ssr;
      useSsr = true;
    }

    if (typeof docs === 'string' && docs !== 'true' && docs !== 'false') {
      directory ??= docs;
      useDocs = true;
    }

    try {
      const selectedTemplate = resolveTemplate(template, useSsr, useDocs);
      createApp(directory ?? defaultDirectory, overwrite, selectedTemplate);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      console.error(`\n${message}\n`);
      process.exitCode = 1;
    }
  });

  app.parse(argv);
}

if (!process.env.VITEST) {
  runCLI();
}

/**
 * Copies the starter template to a new directory and sets the package name.
 */
export function createApp(
  directory: string,
  force: boolean,
  template: TemplateName = 'ssg',
) {
  const target = resolve(process.cwd(), directory);
  const name = toPackageName(basename(target));
  const displayDirectory = relative(process.cwd(), target) || '.';
  const templateDirectory = templateDirectories[template];

  if (!templateDirectory || !existsSync(templateDirectory)) {
    throw new Error(`Template directory not found: ${templateDirectory ?? template}`);
  }

  if (existsSync(target)) {
    if (!statSync(target).isDirectory()) {
      throw new Error(`Target path is not a directory: ${target}`);
    }

    if (!force && readdirSync(target).length > 0) {
      throw new Error(
        `Target directory is not empty: ${target}\nUse --force to overwrite existing files.`,
      );
    }
  } else {
    mkdirSync(target, { recursive: true });
  }

  copyDirectory(templateDirectory, target);

  // npm strips `.gitignore` from package tarballs, so the template ships it as `gitignore`.
  const gitignorePath = join(target, '.gitignore');
  const templateGitignorePath = join(target, 'gitignore');

  if (existsSync(templateGitignorePath)) {
    rmSync(gitignorePath, { force: true });
    renameSync(templateGitignorePath, gitignorePath);
  }

  const packagePath = join(target, 'package.json');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf-8'));

  packageJson.name = name;
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

  const manager = packageManager();
  const install = `${manager} install`;
  const dev = manager === 'yarn' ? 'yarn dev' : `${manager} run dev`;

  console.log(`\nCreated ${name} (${template}) in ${displayDirectory}\n`);
  console.log('Next steps:');
  console.log(`  cd "${displayDirectory}"`);
  console.log(`  ${install}`);
  console.log(`  ${dev}\n`);
}

function copyDirectory(source: string, target: string) {
  mkdirSync(target, { recursive: true });

  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const sourcePath = join(source, entry.name);
    const targetPath = join(target, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath);
    } else if (entry.isFile()) {
      writeFileSync(targetPath, readFileSync(sourcePath));
    }
  }
}

export function toPackageName(input: string): string {
  const name = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/[._-]+$/, '')
    .slice(0, 214);

  return name || defaultDirectory;
}

function packageManager(): 'npm' | 'pnpm' | 'yarn' {
  const agent = process.env.npm_config_user_agent ?? '';

  if (agent.startsWith('pnpm')) return 'pnpm';
  if (agent.startsWith('yarn')) return 'yarn';

  return 'npm';
}
