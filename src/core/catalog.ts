import type { AgentSpec, InstallContext } from './types.js';

export function buildAgentSpecs(ctx: InstallContext): AgentSpec[] {
  const p = ctx.prefix;
  const project = ctx.projectName;
  const verifyHint =
    ctx.stack.verifyCommands.length > 0
      ? ctx.stack.verifyCommands.join(', ')
      : '(configure verifyCommands in .agentflow/config.json)';

  const raw: Array<Omit<AgentSpec, 'skillName' | 'bodyMarkdown'>> = [
    {
      role: 'orchestrator',
      title: `${project} Central Orchestrator`,
      description: `Central governance orchestrator for ${project}. Routes non-trivial requests through TASK-XXXX, ADR-XXXX, specialized agents, and all 8 mandatory Quality Gates.`,
      tools: [
        'read_file',
        'edit_file',
        'write_file',
        'run_command',
        'manage_task',
        'search_web',
      ],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: false,
      protocolSteps: [
        'Gate 1 (Task Gate): run `node .agentflow/orchestrator.mjs task:new "<title>" --type feature|arch|bugfix|qa|docs|security` and set status `in_progress`.',
        'Gate 2 (Dialogue Gate): if requirements are ambiguous, dispatch `' +
          `${p}-dialogue-agent` +
          '` and record answers in `docs/tasks/TASK-XXXX.md`.',
        'Gate 3 (Architecture Gate): for contracts, schemas, or new subsystems, dispatch `' +
          `${p}-architect` +
          '` to author an `Accepted` ADR.',
        'Gate 4 (Implementation Gate): dispatch `' +
          `${p}-feature-dev` +
          '` to implement strictly within task scope.',
        'Gate 5 (QA Gate — Veto): dispatch `' +
          `${p}-qa-autotest` +
          '`. Return to feature-dev on any failure.',
        'Gate 6 (Security Gate — Veto): dispatch `' +
          `${p}-security-auditor` +
          '` and run `node .agentflow/orchestrator.mjs security:scan --task TASK-XXXX --record`. Block on exit code 1 (FAIL) or 2 (BLOCKED).',
        'Gate 7 (Docs & Versioning Gate): dispatch `' +
          `${p}-docs-versioner` +
          '` to update docs and run `docs:bump`.',
        'Gate 8 (Closure Gate): run `node .agentflow/orchestrator.mjs verify` and mark task `done` with `--tests passed --security passed`.',
      ],
    },
    {
      role: 'dialogue-agent',
      title: `${project} Interactive Dialogue Agent`,
      description: `Clarifies requirements and trade-offs with the user for ${project}, proposes options with a recommended default, and records agreed decisions into TASK-XXXX.`,
      tools: ['read_file', 'edit_file', 'write_file'],
      vscodeTools: ['read', 'search', 'edit'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit'],
      kiroTools: ['read', 'write'],
      vetoAuthority: false,
      protocolSteps: [
        'Read `docs/tasks/TASK-XXXX.md`, `docs/ARCHITECTURE.md`, and `docs/adr/INDEX.md`.',
        'Ask 2-4 crisp questions grouped in one round, marking one option `(Recommended)`.',
        'Do not start editing production code until the user confirms decisions.',
        'Record questions, exact answers, and scope boundaries under `## Dialogue & Agreed Decisions` in `docs/tasks/TASK-XXXX.md`.',
        'Hand back to `' + `${p}-orchestrator` + '` noting whether an ADR is required.',
      ],
    },
    {
      role: 'architect',
      title: `${project} Architecture & ADR Agent`,
      description: `Designs module boundaries, evaluates trade-offs, and records Accepted Architecture Decision Records in docs/adr/ for ${project}.`,
      tools: ['read_file', 'edit_file', 'write_file', 'run_command'],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: false,
      protocolSteps: [
        'Review `docs/tasks/TASK-XXXX.md` and `docs/ARCHITECTURE.md`.',
        'Escalate to `' +
          `${p}-dialogue-agent` +
          '` if critical requirements are missing.',
        'Create ADR: `node .agentflow/orchestrator.mjs adr:new "<title>" --task TASK-XXXX`.',
        'Fill Context, Decision, Alternatives Considered, and Consequences; ensure Status is `Accepted`.',
        'Link the ADR inside `docs/tasks/TASK-XXXX.md` and update `docs/ARCHITECTURE.md` if subsystem layout changed.',
      ],
    },
    {
      role: 'feature-dev',
      title: `${project} Feature Implementation Agent`,
      description: `Implements features and bugfixes strictly according to TASK-XXXX and accepted ADRs for ${project}.`,
      tools: ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task'],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: false,
      protocolSteps: [
        'Read `docs/tasks/TASK-XXXX.md` and every linked ADR before editing code.',
        'Make minimal, clean, strictly typed changes following project conventions.',
        'Avoid introducing secrets, `eval`, unsafe DOM sinks, `shell: true`, or non-loopback server binds.',
        'List all modified files under `## Changed Files` in `docs/tasks/TASK-XXXX.md`.',
        'Hand off to `' + `${p}-qa-autotest` + '` (Gate 5).',
      ],
    },
    {
      role: 'qa-autotest',
      title: `${project} QA & Auto-Testing Agent (Veto)`,
      description: `Writes automated tests and executes verification commands (${verifyHint}) for ${project}. Holds veto authority over Gate 5.`,
      tools: ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task'],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: true,
      protocolSteps: [
        'Inspect changed files and design positive, boundary, and negative automated tests.',
        `Run project verification commands: ${verifyHint}.`,
        'Append results to `docs/qa/TEST_REPORTS.md` and `## QA Verification` in `docs/tasks/TASK-XXXX.md`.',
        'If any check fails, return `VETO (FAIL)` with exact errors to `' +
          `${p}-orchestrator` +
          '`.',
        'When green, return `PASS` so Gate 6 (`' +
          `${p}-security-auditor` +
          '`) can run.',
      ],
    },
    {
      role: 'security-auditor',
      title: `${project} Security Auditor Agent (Veto)`,
      description: `Runs deterministic SAST, SCA (${ctx.stack.scaParser}), and waiver expiration checks for ${project}. Holds veto authority over Gate 6.`,
      tools: ['read_file', 'edit_file', 'write_file', 'run_command'],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: true,
      protocolSteps: [
        'Run `node .agentflow/orchestrator.mjs security:scan --task TASK-XXXX --record`.',
        'Blocking threshold: `high` and `critical` (`moderate`/`low` are non-blocking warnings).',
        'Offline SCA without fresh local cache (`docs/security/audit-cache.json`, TTL 24h) returns `BLOCKED` (exit code 2).',
        'Validate `docs/security/allowlist.json`: every waiver must have `id`, `reason`, `approvedBy`, and non-expired `expiresAt` (`YYYY-MM-DD`).',
        'Create deduplicated remediation tasks via `--create-tasks` for unwaived blocking findings.',
        'Update task status with `--security passed|failed|blocked`. Return `VETO` on `FAIL` (1) or `BLOCKED` (2).',
      ],
    },
    {
      role: 'docs-versioner',
      title: `${project} Documentation & Versioning Agent`,
      description: `Updates living documentation, bumps semantic docs version, creates snapshots, and verifies governance integrity for ${project}.`,
      tools: ['read_file', 'edit_file', 'write_file', 'run_command'],
      vscodeTools: ['read', 'search', 'edit', 'execute'],
      claudeTools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'],
      kiroTools: ['read', 'write', 'shell'],
      vetoAuthority: false,
      protocolSteps: [
        'Verify all accepted decisions in `docs/tasks/TASK-XXXX.md` are documented in ADRs, `docs/ARCHITECTURE.md`, or `docs/FEATURES.md`.',
        'Update `docs/ARCHITECTURE.md`, `docs/FEATURES.md`, and `README.md` as needed.',
        'Run `node .agentflow/orchestrator.mjs docs:bump <patch|minor|major> --summary "<summary>" --task TASK-XXXX`.',
        'Run `node .agentflow/orchestrator.mjs verify --docs-only` and confirm `PASS`.',
        'Hand off to `' + `${p}-orchestrator` + '` for Gate 8 closure.',
      ],
    },
  ];

  return raw.map((item) => {
    const skillName = `${p}-${item.role}`;
    const vetoLine = item.vetoAuthority
      ? '\n> **Veto Authority**: This agent can unconditionally block task progression until all findings pass.\n'
      : '';
    const stepsMd = item.protocolSteps
      .map((s, idx) => `${idx + 1}. ${s}`)
      .join('\n');
    const bodyMarkdown = [
      `# ${item.title}`,
      vetoLine,
      item.description,
      '',
      '## Protocol',
      '',
      stepsMd,
      '',
    ].join('\n');
    return {
      ...item,
      skillName,
      bodyMarkdown,
    };
  });
}

export function buildGovernanceMarkdown(ctx: InstallContext): string {
  const agents = buildAgentSpecs(ctx);
  const agentRows = agents
    .map(
      (a, idx) =>
        `${idx + 1}. **\`${a.skillName}\`**${a.vetoAuthority ? ' *(Veto)*' : ''} — ${a.description}`
    )
    .join('\n');

  const verifyList =
    ctx.stack.verifyCommands.length > 0
      ? ctx.stack.verifyCommands.map((c) => `\`${c}\``).join(', ')
      : 'configured in `.agentflow/config.json`';

  return [
    `# ${ctx.projectName} — Multi-Agent Governance Rules`,
    '',
    `This file is the canonical always-on governance contract generated by **agentflow-kit** (stack: \`${ctx.stack.kind}\`, prefix: \`${ctx.prefix}\`).`,
    '',
    '## 1. Single Entry Point — Orchestrator',
    '',
    `- All non-trivial code, architecture, security, or documentation changes MUST go through \`${ctx.prefix}-orchestrator\` and \`node .agentflow/orchestrator.mjs\`.`,
    '- Direct edits bypassing task registration (`TASK-XXXX`), QA tests, security scan, and versioned docs are prohibited.',
    '',
    '## 2. Team of 7 Specialized Agents',
    '',
    agentRows,
    '',
    '## 3. 8 Mandatory Quality Gates',
    '',
    '1. **Task Gate**: every request has `TASK-XXXX` in `docs/tasks/registry.json`, `docs/tasks/HISTORY.md`, and `docs/tasks/TASK-XXXX.md`.',
    '2. **Dialogue Gate**: clarify ambiguities with the user via `' +
      `${ctx.prefix}-dialogue-agent` +
      '` before coding.',
    '3. **Architecture Gate**: non-trivial design, contract, or protocol changes require an `Accepted` ADR in `docs/adr/ADR-XXXX-*.md`.',
    '4. **Implementation Gate**: strictly follow `TASK-XXXX`, accepted ADRs, and secure coding standards (no secrets, no `eval`, no `shell: true`, loopback `127.0.0.1` for local servers).',
    `5. **QA Gate (Veto)**: ${verifyList} must exit \`0\` with automated tests for new behavior; log in \`docs/qa/TEST_REPORTS.md\`.`,
    '6. **Security Gate (Veto)**: `node .agentflow/orchestrator.mjs security:scan` must exit `0` (`PASS`): zero unwaived `high`/`critical` findings, zero expired waivers in `docs/security/allowlist.json`. Offline without fresh cache returns `BLOCKED` (exit `2`).',
    '7. **Docs & Versioning Gate**: update live docs, run `docs:bump <patch|minor|major>`, update `docs/CHANGELOG.md`, and create `docs/versions/vX.Y.Z/SNAPSHOT.md`.',
    '8. **Closure Gate**: pass `node .agentflow/orchestrator.mjs verify` and mark task `done` with `--tests passed --security passed`.',
    '',
    '## 4. Orchestrator Commands',
    '',
    '```bash',
    'node .agentflow/orchestrator.mjs status',
    'node .agentflow/orchestrator.mjs task:new "<title>" --type feature|arch|bugfix|qa|docs|security',
    'node .agentflow/orchestrator.mjs adr:new "<title>" --task TASK-XXXX',
    'node .agentflow/orchestrator.mjs dispatch <role> --task TASK-XXXX',
    'node .agentflow/orchestrator.mjs security:scan --task TASK-XXXX --record',
    'node .agentflow/orchestrator.mjs docs:bump patch|minor|major --summary "<text>" --task TASK-XXXX',
    'node .agentflow/orchestrator.mjs verify',
    'node .agentflow/orchestrator.mjs dashboard',
    '```',
    '',
  ].join('\n');
}
