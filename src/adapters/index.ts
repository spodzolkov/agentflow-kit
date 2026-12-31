import {
  TARGET_PLATFORMS,
  type GeneratedFile,
  type InstallContext,
  type TargetPlatform,
} from '../core/types.js';
import { generateAntigravityFiles } from './antigravity.js';
import { generateClaudeFiles } from './claude.js';
import { generateCodexFiles } from './codex.js';
import { generateKiroFiles } from './kiro.js';
import { generateVscodeFiles } from './vscode.js';

export interface PlatformDescriptor {
  id: TargetPlatform;
  family: string;
  label: string;
  outputs: string[];
}

export const PLATFORM_DESCRIPTORS: PlatformDescriptor[] = [
  {
    id: 'antigravity',
    family: 'antigravity',
    label: 'Google Antigravity IDE',
    outputs: ['AGENTS.md', '.agents/rules/', '.agents/skills/', '.agents/agents/'],
  },
  {
    id: 'agy',
    family: 'antigravity',
    label: 'Agy CLI',
    outputs: ['AGENTS.md', '.agents/rules/', '.agents/skills/', '.agents/agents/'],
  },
  {
    id: 'vscode',
    family: 'vscode',
    label: 'VS Code (GitHub Copilot)',
    outputs: [
      '.github/copilot-instructions.md',
      '.github/instructions/',
      '.github/agents/',
      '.github/prompts/',
      '.agents/skills/',
    ],
  },
  {
    id: 'codex',
    family: 'codex',
    label: 'OpenAI Codex',
    outputs: ['AGENTS.md', '.agents/skills/', '.codex/prompts/'],
  },
  {
    id: 'codex-cli',
    family: 'codex',
    label: 'OpenAI Codex CLI',
    outputs: ['AGENTS.md', '.agents/skills/', '.codex/prompts/'],
  },
  {
    id: 'claude-code',
    family: 'claude',
    label: 'Claude Code',
    outputs: ['CLAUDE.md', '.claude/skills/', '.claude/agents/', '.claude/commands/'],
  },
  {
    id: 'claude-cli',
    family: 'claude',
    label: 'Claude CLI',
    outputs: ['CLAUDE.md', '.claude/skills/', '.claude/agents/', '.claude/commands/'],
  },
  {
    id: 'kiro',
    family: 'kiro',
    label: 'Kiro IDE',
    outputs: ['AGENTS.md', '.kiro/steering/', '.kiro/skills/', '.kiro/agents/'],
  },
  {
    id: 'kiro-cli',
    family: 'kiro',
    label: 'Kiro CLI',
    outputs: ['AGENTS.md', '.kiro/steering/', '.kiro/skills/', '.kiro/agents/'],
  },
];

const VALID_PLATFORM_SET = new Set<string>(TARGET_PLATFORMS);

export function parseTargets(raw?: string): TargetPlatform[] {
  if (!raw || raw.trim().toLowerCase() === 'all') {
    return [...TARGET_PLATFORMS];
  }
  const tokens = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('At least one target platform must be specified.');
  }
  const result: TargetPlatform[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!VALID_PLATFORM_SET.has(token)) {
      throw new Error(
        `Unknown target platform "${token}". Valid targets: all, ${TARGET_PLATFORMS.join(', ')}`
      );
    }
    if (!seen.has(token)) {
      seen.add(token);
      result.push(token as TargetPlatform);
    }
  }
  return result;
}

export function generatePlatformFiles(ctx: InstallContext): GeneratedFile[] {
  const targetSet = new Set<TargetPlatform>(ctx.targets);
  const collected: GeneratedFile[] = [];

  if (targetSet.has('antigravity') || targetSet.has('agy')) {
    collected.push(...generateAntigravityFiles(ctx));
  }
  if (targetSet.has('vscode')) {
    collected.push(...generateVscodeFiles(ctx));
  }
  if (targetSet.has('codex') || targetSet.has('codex-cli')) {
    collected.push(...generateCodexFiles(ctx));
  }
  if (targetSet.has('claude-code') || targetSet.has('claude-cli')) {
    collected.push(...generateClaudeFiles(ctx));
  }
  if (targetSet.has('kiro') || targetSet.has('kiro-cli')) {
    collected.push(...generateKiroFiles(ctx));
  }

  // Deterministic deduplication by normalized relative path
  const byPath = new Map<string, GeneratedFile>();
  for (const file of collected) {
    const normalized = file.path.replace(/\\/g, '/');
    const existing = byPath.get(normalized);
    if (!existing) {
      byPath.set(normalized, { ...file, path: normalized });
    } else if (!existing.source.includes(file.source)) {
      existing.source = `${existing.source}, ${file.source}`;
    }
  }

  return Array.from(byPath.values()).sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0
  );
}
