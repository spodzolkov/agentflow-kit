---
doc_version: 1.0.0
updated_at: 2026-12-31
---

# AgentFlow Kit — Architecture

- **Detected Stack**: `node` (npm)
- **Verification Commands**: npm run typecheck, npm run test, npm run build
- **Installed Agent Platforms**: `antigravity, agy, vscode, codex, codex-cli, claude-code, claude-cli, kiro, kiro-cli`

## Governance Runtime (`.agentflow/`)

- `.agentflow/config.json` — project governance configuration and stack commands.
- `.agentflow/orchestrator.mjs` — zero-dependency CLI for tasks, ADRs, docs versioning, dispatch briefs, and `verify`.
- `.agentflow/security-scanner.mjs` — deterministic SAST + SCA + waiver scanner (exit `0`=PASS, `1`=FAIL, `2`=BLOCKED).
- `.agentflow/dashboard.mjs` — loopback web dashboard (`http://127.0.0.1:4310`).
