# agentflow-kit

Standalone deterministic installer that deploys a complete **7-agent, 8-Quality-Gate governance workflow** (including deterministic SAST/SCA security scanning, ADR registry, task history, versioned docs, and a loopback web dashboard) into any repository.

- **Zero runtime dependencies** (Node.js 20+ stdlib only).
- **Auto-detects target stacks**: `node`, `python`, `go`, `rust`, `generic`.
- **9 supported AI IDE / CLI platforms**: `antigravity`, `agy`, `vscode`, `codex`, `codex-cli`, `claude-code`, `claude-cli`, `kiro`, `kiro-cli`.

## Quick Start

```bash
npm install
npm run typecheck
npm run build
npm test

# Preview installation into another repository
node dist/cli.js init C:\path\to\repo --targets all --prefix myproj --dry-run

# Apply installation & wire package.json scripts (Node projects)
node dist/cli.js init C:\path\to\repo --targets all --prefix myproj --wire-scripts

# Verify installed adapters, YAML/JSON schemas, docs & waivers
node dist/cli.js doctor C:\path\to\repo
```

## Supported Platforms (`--targets`)

| Target | Always-On Rules | Skills | Agents | Commands / Prompts |
| :--- | :--- | :--- | :--- | :--- |
| `antigravity`, `agy` | `AGENTS.md`, `.agents/rules/governance.md` | `.agents/skills/*/SKILL.md` | `.agents/agents/*.md` | `/skill-name` |
| `vscode` | `.github/copilot-instructions.md`, `.github/instructions/governance.instructions.md` | `.agents/skills/*/SKILL.md` | `.github/agents/*.agent.md` | `.github/prompts/*.prompt.md` |
| `codex`, `codex-cli` | `AGENTS.md` | `.agents/skills/*/SKILL.md` | via Orchestrator dispatch | `.codex/prompts/*.md` |
| `claude-code`, `claude-cli` | `CLAUDE.md` | `.claude/skills/*/SKILL.md` | `.claude/agents/*.md` | `.claude/commands/*.md` |
| `kiro`, `kiro-cli` | `.kiro/steering/governance.md`, `.kiro/steering/tech.md` | `.kiro/skills/*/SKILL.md` | `.kiro/agents/*.json` | `/skill-name` |

## Commands Installed in Target Repos (`.agentflow/`)

```bash
node .agentflow/orchestrator.mjs status
node .agentflow/orchestrator.mjs task:new "Add feature X" --type feature
node .agentflow/orchestrator.mjs adr:new "Choose architecture" --task TASK-0002
node .agentflow/orchestrator.mjs security:scan --task TASK-0002 --record
node .agentflow/orchestrator.mjs docs:bump minor --summary "Release notes" --task TASK-0002
node .agentflow/orchestrator.mjs verify
node .agentflow/orchestrator.mjs dashboard
```
