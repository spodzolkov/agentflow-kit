#!/usr/bin/env node
import { resolve } from 'node:path';
import { PLATFORM_DESCRIPTORS, parseTargets } from './adapters/index.js';
import { runDoctor } from './core/doctor.js';
import { executeInstall } from './core/installer.js';
import type { StackKind } from './core/types.js';

const VERSION = '1.0.0';
const BOOL_FLAGS = new Set([
  '--dry-run',
  '--force',
  '--wire-scripts',
  '--help',
  '-h',
  '--version',
  '-v',
]);

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function getPositional(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('-')) {
      if (!BOOL_FLAGS.has(args[i])) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

function printHelp(): void {
  console.log(`agentflow-kit v${VERSION} — Deterministic Multi-Agent Governance Installer

Usage:
  agentflow-kit init [targetDir] [options]
  agentflow-kit doctor [targetDir]
  agentflow-kit list-targets

Init Options:
  --targets <list>   Comma-separated platforms or "all" (default: all)
                     Platforms: antigravity, agy, vscode, codex, codex-cli,
                                claude-code, claude-cli, kiro, kiro-cli
  --prefix <slug>    Skill/agent prefix (default: derived from project name)
  --name "<Name>"    Project display name (default: package.json name or folder)
  --stack <kind>     auto | node | python | go | rust | generic (default: auto)
  --dry-run          Print planned file actions without writing anything
  --force            Overwrite existing files
  --wire-scripts     Add orch, security:scan, dashboard scripts to package.json
  --help, -h         Show help
  --version, -v      Show version
`);
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || hasFlag(argv, '--help') || hasFlag(argv, '-h')) {
    printHelp();
    return;
  }
  if (hasFlag(argv, '--version') || hasFlag(argv, '-v')) {
    console.log(VERSION);
    return;
  }

  const cmd = argv[0];
  const rest = argv.slice(1);

  switch (cmd) {
    case 'list-targets': {
      console.log('Supported platforms (9):');
      for (const p of PLATFORM_DESCRIPTORS) {
        console.log(`  - ${p.id.padEnd(13)} ${p.label} -> ${p.outputs.join(', ')}`);
      }
      break;
    }

    case 'init': {
      const pos = getPositional(rest);
      const targetDir = resolve(pos[0] ?? process.cwd());
      const targets = parseTargets(getFlag(rest, '--targets'));
      const stackRaw = (getFlag(rest, '--stack') ?? 'auto') as StackKind | 'auto';
      const validStacks = new Set(['auto', 'node', 'python', 'go', 'rust', 'generic']);
      if (!validStacks.has(stackRaw)) {
        throw new Error(`Invalid --stack "${stackRaw}"`);
      }

      const result = executeInstall({
        targetDir,
        targets,
        projectName: getFlag(rest, '--name'),
        prefix: getFlag(rest, '--prefix'),
        stackOverride: stackRaw,
        dryRun: hasFlag(rest, '--dry-run'),
        force: hasFlag(rest, '--force'),
        wireScripts: hasFlag(rest, '--wire-scripts'),
      });

      const mode = result.dryRun ? 'DRY-RUN' : 'APPLIED';
      console.log(
        `[agentflow-kit] ${mode} for "${result.context.projectName}" (${result.context.stack.kind}, prefix=${result.context.prefix})`
      );
      console.log(`  Target:  ${result.context.targetDir}`);
      console.log(`  Targets: ${result.context.targets.join(', ')}`);
      console.log(
        `  Summary: create=${result.createdCount}, overwrite=${result.overwrittenCount}, skip=${result.skippedCount}`
      );
      for (const entry of result.plan) {
        console.log(`    [${entry.action.toUpperCase()}] ${entry.path}`);
      }
      if (result.wiredScripts.length > 0) {
        console.log(`  Wired package.json scripts: ${result.wiredScripts.join(', ')}`);
      }
      break;
    }

    case 'doctor': {
      const pos = getPositional(rest);
      const targetDir = resolve(pos[0] ?? process.cwd());
      const report = runDoctor(targetDir);
      console.log(
        `[agentflow-kit doctor] ${report.valid ? 'PASS' : 'FAIL'} (${report.checksPassed} passed, ${report.checksFailed} failed)`
      );
      for (const w of report.warnings) {
        console.warn(`  WARN:  ${w}`);
      }
      for (const e of report.errors) {
        console.error(`  ERROR: ${e}`);
      }
      if (!report.valid) process.exit(1);
      break;
    }

    default:
      console.error(`Unknown command: ${cmd}`);
      printHelp();
      process.exit(1);
  }
}

try {
  main();
} catch (err) {
  console.error(
    `[agentflow-kit] Error: ${err instanceof Error ? err.message : String(err)}`
  );
  process.exit(1);
}
