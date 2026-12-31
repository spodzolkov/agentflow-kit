import { describe, expect, it } from 'vitest';
import {
  generatePlatformFiles,
  parseTargets,
} from '../src/adapters/index.js';
import { TARGET_PLATFORMS, type InstallContext } from '../src/core/types.js';

function makeCtx(targets = [...TARGET_PLATFORMS]): InstallContext {
  return {
    targetDir: 'C:\\tmp\\demo',
    projectName: 'Demo App',
    prefix: 'demo',
    targets,
    dateIso: '2026-12-31',
    stack: {
      kind: 'node',
      packageManager: 'npm',
      verifyCommands: ['npm run typecheck', 'npm test'],
      scaCommand: ['npm', 'audit', '--json'],
      scaParser: 'npm',
    },
  };
}

describe('platform adapters (all 9 targets)', () => {
  it('parses all and comma-separated targets and rejects unknown names', () => {
    expect(parseTargets('all')).toHaveLength(9);
    expect(parseTargets('vscode,kiro-cli,vscode')).toEqual([
      'vscode',
      'kiro-cli',
    ]);
    expect(() => parseTargets('unknown-ide')).toThrow(/Unknown target platform/);
  });

  it('generates deduplicated valid configs across all 9 platforms', () => {
    const files = generatePlatformFiles(makeCtx());
    const paths = files.map((f) => f.path);
    const unique = new Set(paths);
    expect(unique.size).toBe(paths.length);

    // Core files for each family
    expect(unique.has('AGENTS.md')).toBe(true);
    expect(unique.has('.agents/rules/governance.md')).toBe(true);
    expect(unique.has('.agents/skills/demo-orchestrator/SKILL.md')).toBe(true);
    expect(unique.has('.agents/agents/demo-security-auditor.md')).toBe(true);
    expect(unique.has('.github/copilot-instructions.md')).toBe(true);
    expect(unique.has('.github/instructions/governance.instructions.md')).toBe(true);
    expect(unique.has('.github/agents/demo-qa-autotest.agent.md')).toBe(true);
    expect(unique.has('.github/prompts/demo-orchestrator.prompt.md')).toBe(true);
    expect(unique.has('.codex/prompts/demo-orchestrator.md')).toBe(true);
    expect(unique.has('CLAUDE.md')).toBe(true);
    expect(unique.has('.claude/skills/demo-security-auditor/SKILL.md')).toBe(true);
    expect(unique.has('.claude/agents/demo-architect.md')).toBe(true);
    expect(unique.has('.claude/commands/demo-security.md')).toBe(true);
    expect(unique.has('.kiro/steering/governance.md')).toBe(true);
    expect(unique.has('.kiro/steering/tech.md')).toBe(true);
    expect(unique.has('.kiro/skills/demo-orchestrator/SKILL.md')).toBe(true);
    expect(unique.has('.kiro/agents/demo-security-auditor.json')).toBe(true);

    // Validate YAML frontmatter for every SKILL.md and .agent.md
    for (const f of files) {
      if (f.path.endsWith('SKILL.md') || f.path.endsWith('.agent.md')) {
        expect(f.content, f.path).toMatch(/^---\r?\n[\s\S]*?name:\s*\S+/);
        expect(f.content, f.path).toMatch(/description:\s*"/);
      }
      if (f.path.startsWith('.kiro/agents/') && f.path.endsWith('.json')) {
        const parsed = JSON.parse(f.content) as {
          name: string;
          resources: string[];
        };
        expect(parsed.name.startsWith('demo-')).toBe(true);
        expect(
          parsed.resources.some((r) => r.startsWith('skill://.kiro/skills/'))
        ).toBe(true);
      }
    }
  });
});
