# ADR-0001: Multi-Agent Governance and Deterministic Security Gate

- **Status**: Accepted
- **Date**: 2026-12-31
- **Task**: TASK-0001

## Context

AgentFlow Kit requires deterministic, repeatable governance across supported AI coding tools (antigravity, agy, vscode, codex, codex-cli, claude-code, claude-cli, kiro, kiro-cli) with automated QA, security, and versioned documentation controls.

## Decision

Adopt the 7-agent workflow (`af-*`), 8 Quality Gates, and zero-dependency `.agentflow/` runtime deployed by **agentflow-kit**, including a blocking Security Gate (`high`/`critical` findings, expired waivers, or offline `BLOCKED` without fresh SCA cache).

## Alternatives Considered

- Ad-hoc manual prompts without task/ADR/security gates: rejected due to drift and lack of reproducibility.

## Consequences

- Consistent governance across Antigravity, Agy, VS Code, Codex, Claude, and Kiro ecosystems.
- Deterministic CLI exit codes (`0` = PASS, `1` = FAIL, `2` = BLOCKED) usable in CI/CD.
