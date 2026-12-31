import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DoctorCheck, DoctorReport, TargetPlatform } from './types.js';

interface AgentFlowConfig {
  prefix?: string;
  targets?: TargetPlatform[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkFrontmatter(
  filePath: string,
  requiredKeys: string[]
): { ok: boolean; error?: string } {
  const text = readFileSync(filePath, 'utf-8');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { ok: false, error: 'Missing YAML frontmatter' };
  const fm = m[1];
  for (const key of requiredKeys) {
    const keyRe = new RegExp(`^${key}:\\s*\\S+`, 'm');
    if (!keyRe.test(fm)) {
      return { ok: false, error: `Missing frontmatter key "${key}"` };
    }
  }
  return { ok: true };
}

export function runDoctor(rawTargetDir: string): DoctorReport {
  const targetDir = resolve(rawTargetDir);
  const checks: DoctorCheck[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  const record = (name: string, ok: boolean, detail?: string) => {
    checks.push({ name, ok, detail });
    if (!ok) {
      errors.push(`${name}${detail ? `: ${detail}` : ''}`);
    }
  };

  // 1. Core runtime & docs files
  const coreRequired = [
    '.agentflow/config.json',
    '.agentflow/orchestrator.mjs',
    '.agentflow/security-scanner.mjs',
    '.agentflow/dashboard.mjs',
    'docs/VERSION.json',
    'docs/CHANGELOG.md',
    'docs/ARCHITECTURE.md',
    'docs/FEATURES.md',
    'docs/AGENTS_WORKFLOW.md',
    'docs/adr/INDEX.md',
    'docs/tasks/registry.json',
    'docs/tasks/HISTORY.md',
    'docs/qa/TEST_REPORTS.md',
    'docs/security/allowlist.json',
    'docs/security/SECURITY_REPORTS.md',
  ];

  for (const rel of coreRequired) {
    record(`exists:${rel}`, existsSync(join(targetDir, rel)), 'File missing');
  }

  // 2. Load config.json
  let config: AgentFlowConfig = {};
  const cfgPath = join(targetDir, '.agentflow', 'config.json');
  if (existsSync(cfgPath)) {
    try {
      config = JSON.parse(readFileSync(cfgPath, 'utf-8')) as AgentFlowConfig;
      record('json:.agentflow/config.json', true);
    } catch (err) {
      record(
        'json:.agentflow/config.json',
        false,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // 3. Snapshot check matching VERSION.json
  const verPath = join(targetDir, 'docs', 'VERSION.json');
  if (existsSync(verPath)) {
    try {
      const ver = JSON.parse(readFileSync(verPath, 'utf-8')) as {
        docVersion?: string;
      };
      const dv = ver.docVersion ?? '';
      if (!/^\d+\.\d+\.\d+$/.test(dv)) {
        record('docs:version', false, `Invalid SemVer "${dv}"`);
      } else {
        const snap = join(targetDir, 'docs', 'versions', `v${dv}`, 'SNAPSHOT.md');
        record(`exists:docs/versions/v${dv}/SNAPSHOT.md`, existsSync(snap), 'Snapshot missing');
      }
    } catch (err) {
      record(
        'json:docs/VERSION.json',
        false,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // 4. Security allowlist waiver validity & expiration
  const allowPath = join(targetDir, 'docs', 'security', 'allowlist.json');
  if (existsSync(allowPath)) {
    try {
      const allow = JSON.parse(readFileSync(allowPath, 'utf-8')) as {
        waivers?: Array<{
          id?: string;
          reason?: string;
          approvedBy?: string;
          expiresAt?: string;
        }>;
      };
      if (!Array.isArray(allow.waivers)) {
        record('security:allowlist', false, 'Missing waivers array');
      } else {
        const today = new Date().toISOString().slice(0, 10);
        let waiverOk = true;
        for (const w of allow.waivers) {
          if (
            !w?.id?.trim() ||
            !w?.reason?.trim() ||
            !w?.approvedBy?.trim() ||
            !w?.expiresAt ||
            !ISO_DATE_RE.test(w.expiresAt.trim())
          ) {
            record(
              `security:waiver:${w?.id || 'unknown'}`,
              false,
              'Malformed waiver entry'
            );
            waiverOk = false;
          } else if (w.expiresAt.trim() < today) {
            record(
              `security:waiver:${w.id}`,
              false,
              `Waiver expired on ${w.expiresAt}`
            );
            waiverOk = false;
          }
        }
        if (waiverOk) {
          record('security:allowlist', true);
        }
      }
    } catch (err) {
      record(
        'json:docs/security/allowlist.json',
        false,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // 5. Platform-specific files & schema checks
  const targets = new Set<string>(config.targets ?? []);
  const prefix = config.prefix ?? '';

  const checkSkillDir = (relDir: string) => {
    const abs = join(targetDir, relDir);
    if (!existsSync(abs)) {
      record(`exists:${relDir}`, false, 'Skills directory missing');
      return;
    }
    const subdirs = readdirSync(abs, { withFileTypes: true }).filter((d) =>
      d.isDirectory()
    );
    if (subdirs.length === 0) {
      warnings.push(`No skills found in ${relDir}`);
      return;
    }
    for (const d of subdirs) {
      const skillFile = join(abs, d.name, 'SKILL.md');
      if (!existsSync(skillFile)) {
        record(`exists:${relDir}/${d.name}/SKILL.md`, false, 'SKILL.md missing');
        continue;
      }
      const fm = checkFrontmatter(skillFile, ['name', 'description']);
      record(`frontmatter:${relDir}/${d.name}/SKILL.md`, fm.ok, fm.error);
    }
  };

  if (targets.has('antigravity') || targets.has('agy')) {
    record('exists:AGENTS.md', existsSync(join(targetDir, 'AGENTS.md')));
    record(
      'exists:.agents/rules/governance.md',
      existsSync(join(targetDir, '.agents', 'rules', 'governance.md'))
    );
    checkSkillDir('.agents/skills');
  }

  if (targets.has('vscode')) {
    record(
      'exists:.github/copilot-instructions.md',
      existsSync(join(targetDir, '.github', 'copilot-instructions.md'))
    );
    const agentsDir = join(targetDir, '.github', 'agents');
    if (!existsSync(agentsDir)) {
      record('exists:.github/agents', false, 'VS Code agents directory missing');
    } else {
      const agentFiles = readdirSync(agentsDir).filter((f) =>
        f.endsWith('.agent.md')
      );
      if (agentFiles.length === 0) {
        record('exists:.github/agents/*.agent.md', false, 'No .agent.md files');
      }
      for (const f of agentFiles) {
        const fm = checkFrontmatter(join(agentsDir, f), [
          'name',
          'description',
          'tools',
        ]);
        record(`frontmatter:.github/agents/${f}`, fm.ok, fm.error);
      }
    }
  }

  if (targets.has('codex') || targets.has('codex-cli')) {
    record('exists:AGENTS.md', existsSync(join(targetDir, 'AGENTS.md')));
    checkSkillDir('.agents/skills');
    const promptsDir = join(targetDir, '.codex', 'prompts');
    record(
      'exists:.codex/prompts',
      existsSync(promptsDir),
      'Codex prompts directory missing'
    );
  }

  if (targets.has('claude-code') || targets.has('claude-cli')) {
    record('exists:CLAUDE.md', existsSync(join(targetDir, 'CLAUDE.md')));
    checkSkillDir('.claude/skills');
    const agentsDir = join(targetDir, '.claude', 'agents');
    if (!existsSync(agentsDir)) {
      record('exists:.claude/agents', false, 'Claude agents directory missing');
    } else {
      const files = readdirSync(agentsDir).filter((f) => f.endsWith('.md'));
      for (const f of files) {
        const fm = checkFrontmatter(join(agentsDir, f), ['name', 'description']);
        record(`frontmatter:.claude/agents/${f}`, fm.ok, fm.error);
      }
    }
  }

  if (targets.has('kiro') || targets.has('kiro-cli')) {
    record(
      'exists:.kiro/steering/governance.md',
      existsSync(join(targetDir, '.kiro', 'steering', 'governance.md'))
    );
    checkSkillDir('.kiro/skills');
    const kiroAgentsDir = join(targetDir, '.kiro', 'agents');
    if (!existsSync(kiroAgentsDir)) {
      record('exists:.kiro/agents', false, 'Kiro agents directory missing');
    } else {
      const files = readdirSync(kiroAgentsDir).filter((f) => f.endsWith('.json'));
      if (files.length === 0) {
        record('exists:.kiro/agents/*.json', false, 'No Kiro agent JSON files');
      }
      for (const f of files) {
        try {
          const parsed = JSON.parse(
            readFileSync(join(kiroAgentsDir, f), 'utf-8')
          ) as { name?: string; resources?: unknown };
          const ok =
            Boolean(parsed.name) &&
            Array.isArray(parsed.resources) &&
            (!prefix || parsed.name!.startsWith(`${prefix}-`));
          record(
            `json:.kiro/agents/${f}`,
            ok,
            ok ? undefined : 'Missing name or resources array'
          );
        } catch (err) {
          record(
            `json:.kiro/agents/${f}`,
            false,
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    }
  }

  const checksPassed = checks.filter((c) => c.ok).length;
  const checksFailed = checks.length - checksPassed;
  return {
    valid: errors.length === 0,
    targetDir,
    checksPassed,
    checksFailed,
    errors,
    warnings,
    checks,
  };
}
