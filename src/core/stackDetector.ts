import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { StackKind, StackProfile } from './types.js';

export function deriveProjectName(targetDir: string): string {
  const pkgPath = join(targetDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
        name?: unknown;
      };
      if (typeof pkg.name === 'string' && pkg.name.trim()) {
        return pkg.name.trim().replace(/^@[^/]+\//, '');
      }
    } catch {
      // fall through to basename
    }
  }
  const base = basename(targetDir).trim();
  return base || 'project';
}

export function slugifyPrefix(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16)
    .replace(/-+$/g, '');
  return cleaned || 'proj';
}

function detectNodeProfile(targetDir: string): StackProfile {
  let packageManager = 'npm';
  if (existsSync(join(targetDir, 'pnpm-lock.yaml'))) {
    packageManager = 'pnpm';
  } else if (existsSync(join(targetDir, 'yarn.lock'))) {
    packageManager = 'yarn';
  } else if (existsSync(join(targetDir, 'bun.lockb'))) {
    packageManager = 'bun';
  }

  const verifyCommands: string[] = [];
  const pkgPath = join(targetDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts ?? {};
      for (const name of ['typecheck', 'lint', 'test', 'build']) {
        if (typeof scripts[name] === 'string' && scripts[name].trim()) {
          verifyCommands.push(`${packageManager} run ${name}`);
        }
      }
    } catch {
      // ignore malformed package.json
    }
  }

  return {
    kind: 'node',
    packageManager,
    verifyCommands,
    scaCommand: ['npm', 'audit', '--json'],
    scaParser: 'npm',
  };
}

function buildStaticProfile(kind: StackKind): StackProfile {
  switch (kind) {
    case 'python':
      return {
        kind: 'python',
        packageManager: 'pip',
        verifyCommands: ['pytest'],
        scaCommand: ['pip-audit', '--format', 'json'],
        scaParser: 'pip-audit',
      };
    case 'go':
      return {
        kind: 'go',
        packageManager: 'go',
        verifyCommands: ['go vet ./...', 'go test ./...'],
        scaCommand: ['govulncheck', './...'],
        scaParser: 'govulncheck',
      };
    case 'rust':
      return {
        kind: 'rust',
        packageManager: 'cargo',
        verifyCommands: ['cargo test'],
        scaCommand: ['cargo', 'audit', '--json'],
        scaParser: 'cargo-audit',
      };
    default:
      return {
        kind: 'generic',
        packageManager: 'none',
        verifyCommands: [],
        scaCommand: [],
        scaParser: 'none',
      };
  }
}

export function detectStack(
  targetDir: string,
  override: StackKind | 'auto' = 'auto'
): StackProfile {
  if (override !== 'auto') {
    if (override === 'node') {
      return detectNodeProfile(targetDir);
    }
    return buildStaticProfile(override);
  }

  if (existsSync(join(targetDir, 'package.json'))) {
    return detectNodeProfile(targetDir);
  }
  if (
    existsSync(join(targetDir, 'pyproject.toml')) ||
    existsSync(join(targetDir, 'requirements.txt')) ||
    existsSync(join(targetDir, 'setup.py'))
  ) {
    return buildStaticProfile('python');
  }
  if (existsSync(join(targetDir, 'go.mod'))) {
    return buildStaticProfile('go');
  }
  if (existsSync(join(targetDir, 'Cargo.toml'))) {
    return buildStaticProfile('rust');
  }
  return buildStaticProfile('generic');
}
