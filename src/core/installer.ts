import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { generatePlatformFiles } from '../adapters/index.js';
import { generateDocsFiles } from '../templates/docsTemplates.js';
import { generateRuntimeFiles } from '../templates/runtimeTemplates.js';
import {
  deriveProjectName,
  detectStack,
  slugifyPrefix,
} from './stackDetector.js';
import type {
  GeneratedFile,
  InstallAction,
  InstallContext,
  InstallOptions,
  InstallPlanEntry,
  InstallResult,
} from './types.js';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function buildInstallContext(options: InstallOptions): InstallContext {
  const targetDir = resolve(options.targetDir);
  const projectName = options.projectName?.trim() || deriveProjectName(targetDir);
  const prefix = slugifyPrefix(options.prefix?.trim() || projectName);
  const stack = detectStack(targetDir, options.stackOverride ?? 'auto');
  return {
    targetDir,
    projectName,
    prefix,
    targets: options.targets,
    stack,
    dateIso: options.dateIso ?? todayIso(),
  };
}

export function collectAllGeneratedFiles(ctx: InstallContext): GeneratedFile[] {
  const all = [
    ...generatePlatformFiles(ctx),
    ...generateDocsFiles(ctx),
    ...generateRuntimeFiles(ctx),
  ];
  const byPath = new Map<string, GeneratedFile>();
  for (const file of all) {
    const key = file.path.replace(/\\/g, '/');
    if (!byPath.has(key)) {
      byPath.set(key, { ...file, path: key });
    }
  }
  return Array.from(byPath.values()).sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0
  );
}

function wirePackageJsonScripts(
  targetDir: string,
  force: boolean,
  dryRun: boolean
): string[] {
  const pkgPath = join(targetDir, 'package.json');
  if (!existsSync(pkgPath)) return [];

  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return [];
  }

  const scripts: Record<string, string> =
    pkg.scripts && typeof pkg.scripts === 'object'
      ? { ...(pkg.scripts as Record<string, string>) }
      : {};

  const desired: Record<string, string> = {
    orch: 'node .agentflow/orchestrator.mjs',
    'security:scan': 'node .agentflow/orchestrator.mjs security:scan',
    dashboard: 'node .agentflow/orchestrator.mjs dashboard',
  };

  const added: string[] = [];
  for (const [k, v] of Object.entries(desired)) {
    if (!(k in scripts) || (force && scripts[k] !== v)) {
      scripts[k] = v;
      added.push(k);
    }
  }

  if (added.length > 0 && !dryRun) {
    pkg.scripts = scripts;
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
  }
  return added;
}

export function executeInstall(options: InstallOptions): InstallResult {
  const context = buildInstallContext(options);
  const files = collectAllGeneratedFiles(context);
  const force = Boolean(options.force);
  const dryRun = Boolean(options.dryRun);

  const plan: InstallPlanEntry[] = [];
  let createdCount = 0;
  let overwrittenCount = 0;
  let skippedCount = 0;

  for (const file of files) {
    const absPath = join(context.targetDir, file.path);
    const exists = existsSync(absPath);
    let action: InstallAction = 'create';
    if (exists) {
      action = force ? 'overwrite' : 'skip';
    }

    plan.push({
      path: file.path,
      action,
      source: file.source,
      bytes: Buffer.byteLength(file.content, 'utf-8'),
    });

    if (action === 'create') createdCount++;
    else if (action === 'overwrite') overwrittenCount++;
    else skippedCount++;

    if (!dryRun && action !== 'skip') {
      mkdirSync(dirname(absPath), { recursive: true });
      writeFileSync(absPath, file.content, 'utf-8');
    }
  }

  const wiredScripts = options.wireScripts
    ? wirePackageJsonScripts(context.targetDir, force, dryRun)
    : [];

  return {
    context,
    dryRun,
    plan,
    createdCount,
    overwrittenCount,
    skippedCount,
    wiredScripts,
  };
}
