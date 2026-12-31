#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PKG_PATH = resolve(process.cwd(), 'packages/sendary/package.json');
const WORKSPACE_VERSION_PKGS = [
  'packages/sendary/package.json',
  'packages/create-sendary/package.json',
];
const SENDARY_DEPENDENCY_PKGS = [
  'packages/docs/package.json',
  'packages/create-sendary/template/package.json',
  'packages/create-sendary/template-ssr/package.json',
];
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

function printUsage() {
  console.log(`Usage: node scripts/release.mjs <patch|minor|major|x.y.z> [options]

Automates version bump, verification, git commit/tag/push, and GitHub Release
(excludes npm publish).

Options:
  --dry-run            Preview steps without modifying files, git, or GitHub
  --skip-checks        Skip build, typecheck, and test verification
  --draft              Create the GitHub Release as a draft
  --prerelease         Mark the GitHub Release as a prerelease
  --notes <text>       Custom release notes text
  --notes-file <path>  Read release notes from a file
  -h, --help           Show this help message
`);
}

function parseArgs(argv) {
  const options = {
    bump: '',
    dryRun: false,
    skipChecks: false,
    draft: false,
    prerelease: false,
    notes: undefined,
    notesFile: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--skip-checks') {
      options.skipChecks = true;
    } else if (arg === '--draft') {
      options.draft = true;
    } else if (arg === '--prerelease') {
      options.prerelease = true;
    } else if (arg === '--notes') {
      options.notes = argv[++i];
    } else if (arg === '--notes-file') {
      options.notesFile = argv[++i];
    } else if (!arg.startsWith('-') && !options.bump) {
      options.bump = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function computeNextVersion(current, bump) {
  const match = SEMVER_RE.exec(current);
  if (!match) {
    throw new Error(`Current version "${current}" is not valid semver.`);
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);

  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;

  const normalized = bump.startsWith('v') ? bump.slice(1) : bump;
  if (!SEMVER_RE.test(normalized)) {
    throw new Error(
      `Invalid version or bump type "${bump}". Expected patch, minor, major, or a semver string (e.g. 1.2.0).`,
    );
  }
  return normalized;
}

function run(cmd, args, { capture = false, dryRun = false } = {}) {
  const printable = [cmd, ...args].join(' ');
  if (dryRun) {
    console.log(`[dry-run] ${printable}`);
    return '';
  }

  const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const result = execFileSync(cmd, args, {
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf-8',
    shell: useShell,
  });

  return capture ? result.trim() : '';
}

function hasCommand(cmd) {
  try {
    execFileSync(cmd, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function parseGitHubRepo(remoteUrl) {
  const match = remoteUrl.match(/github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?$/);
  if (!match) return null;
  return { owner: match[1], repo: match[2] };
}

function getBin(name) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  return resolve(process.cwd(), 'node_modules', '.bin', `${name}${ext}`);
}

async function createGitHubRelease({
  tag,
  draft,
  prerelease,
  notes,
  notesFile,
  dryRun,
}) {
  const remoteUrl = run('git', ['remote', 'get-url', 'origin'], { capture: true });
  const repoInfo = parseGitHubRepo(remoteUrl);

  if (hasCommand('gh')) {
    const ghArgs = ['release', 'create', tag, '--title', tag];
    if (draft) ghArgs.push('--draft');
    if (prerelease) ghArgs.push('--prerelease');
    if (notesFile) {
      ghArgs.push('--notes-file', notesFile);
    } else if (notes !== undefined) {
      ghArgs.push('--notes', notes);
    } else {
      ghArgs.push('--generate-notes');
    }

    run('gh', ghArgs, { dryRun });
    return;
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token && repoInfo) {
    const bodyText = notesFile
      ? readFileSync(resolve(process.cwd(), notesFile), 'utf-8')
      : notes;

    const payload = {
      tag_name: tag,
      name: tag,
      draft,
      prerelease,
      ...(bodyText !== undefined
        ? { body: bodyText }
        : { generate_release_notes: true }),
    };

    const url = `https://api.github.com/repos/${repoInfo.owner}/${repoInfo.repo}/releases`;
    if (dryRun) {
      console.log(`[dry-run] POST ${url}`, JSON.stringify(payload));
      return;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `GitHub Release API failed (${response.status}): ${errorText}`,
      );
    }

    const created = await response.json();
    console.log(`GitHub Release created: ${created.html_url}`);
    return;
  }

  console.warn(
    '\nWarning: Neither `gh` CLI nor GITHUB_TOKEN/GH_TOKEN was found; skipped creating the GitHub Release automatically.',
  );
  if (repoInfo) {
    console.warn(
      `Create it manually at: https://github.com/${repoInfo.owner}/${repoInfo.repo}/releases/new?tag=${tag}`,
    );
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help || !options.bump) {
    printUsage();
    process.exit(options.help ? 0 : 1);
  }

  const rawPkg = readFileSync(PKG_PATH, 'utf-8');
  const pkg = JSON.parse(rawPkg);
  const currentVersion = pkg.version;
  const nextVersion = computeNextVersion(currentVersion, options.bump);
  const tag = `v${nextVersion}`;
  const isPrerelease = options.prerelease || nextVersion.includes('-');

  if (nextVersion === currentVersion) {
    throw new Error(`New version matches current version (${currentVersion}).`);
  }

  // Ensure no staged or modified tracked files before bumping
  const dirtyTracked = run('git', ['status', '--porcelain', '--untracked-files=no'], {
    capture: true,
  });
  if (dirtyTracked) {
    throw new Error(
      `Working tree has uncommitted tracked changes:\n${dirtyTracked}\nCommit or stash them before releasing.`,
    );
  }

  // Ensure tag does not already exist locally
  const existingTag = run('git', ['tag', '--list', tag], { capture: true });
  if (existingTag === tag) {
    throw new Error(`Git tag "${tag}" already exists.`);
  }

  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true });
  console.log(`Releasing sendary ${currentVersion} -> ${nextVersion} (tag ${tag}) on branch ${branch}`);

  if (!options.skipChecks) {
    console.log('\n1/4 Running verification (build, types, tests)...');
    run(
      getBin('serpack'),
      [
        './scripts/build.ts',
        '--external=true',
        '--output=scripts/compiled.js',
        '--compiler-debug',
      ],
      { dryRun: options.dryRun },
    );
    run(getBin('rollup'), ['-c', 'rollup.config.js'], { dryRun: options.dryRun });
    run(getBin('tsc'), ['--noEmit', '-p', 'packages/sendary/tsconfig.json'], {
      dryRun: options.dryRun,
    });
    run(getBin('tsc'), ['--noEmit', '-p', 'packages/i18n/tsconfig.json'], {
      dryRun: options.dryRun,
    });
    run(getBin('tsc'), ['--noEmit', '-p', 'packages/docs/tsconfig.json'], {
      dryRun: options.dryRun,
    });
    run(getBin('vitest'), ['run'], { dryRun: options.dryRun });
    // Restore generated scripts/compiled.js so it does not pollute the release commit
    run('git', ['checkout', '--', 'scripts/compiled.js'], { dryRun: options.dryRun });
  } else {
    console.log('\n1/4 Skipping verification checks (--skip-checks).');
  }

  console.log(`\n2/4 Bumping workspace packages and templates to ${nextVersion}...`);
  for (const relPath of WORKSPACE_VERSION_PKGS) {
    const absPath = resolve(process.cwd(), relPath);
    const content = readFileSync(absPath, 'utf-8');
    const updated = content.replace(/("version"\s*:\s*")([^"]+)(")/, `$1${nextVersion}$3`);
    if (options.dryRun) {
      console.log(`[dry-run] write ${relPath} (version: ${nextVersion})`);
    } else {
      writeFileSync(absPath, updated, 'utf-8');
    }
  }
  for (const relPath of SENDARY_DEPENDENCY_PKGS) {
    const absPath = resolve(process.cwd(), relPath);
    const content = readFileSync(absPath, 'utf-8');
    const updated = content.replace(
      /("sendary"\s*:\s*")([^"]+)(")/,
      `$1^${nextVersion}$3`,
    );
    if (options.dryRun) {
      console.log(`[dry-run] write ${relPath} (sendary: ^${nextVersion})`);
    } else {
      writeFileSync(absPath, updated, 'utf-8');
    }
  }

  console.log('\n3/4 Committing, tagging, and pushing to origin...');
  run(
    'git',
    ['add', ...WORKSPACE_VERSION_PKGS, ...SENDARY_DEPENDENCY_PKGS],
    { dryRun: options.dryRun },
  );
  run('git', ['commit', '-m', `chore(release): ${tag}`], { dryRun: options.dryRun });
  run('git', ['tag', '-a', tag, '-m', tag], { dryRun: options.dryRun });
  run('git', ['push', 'origin', branch], { dryRun: options.dryRun });
  run('git', ['push', 'origin', tag], { dryRun: options.dryRun });

  console.log('\n4/4 Creating GitHub Release...');
  await createGitHubRelease({
    tag,
    draft: options.draft,
    prerelease: isPrerelease,
    notes: options.notes,
    notesFile: options.notesFile,
    dryRun: options.dryRun,
  });

  console.log(`\nRelease ${tag} complete.`);
  if (!options.draft) {
    console.log('GitHub Actions (publish.yml) will automatically publish sendary to npm.');
  }
}

main().catch((err) => {
  console.error(`\nRelease failed: ${err.message}`);
  process.exit(1);
});
