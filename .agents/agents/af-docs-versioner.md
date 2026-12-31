---
name: af-docs-versioner
description: "Updates living documentation, bumps semantic docs version, creates snapshots, and verifies governance integrity for AgentFlow Kit."
subagent: true
mainAgent: false
tools: [read_file, edit_file, write_file, run_command]
---

# AgentFlow Kit Documentation & Versioning Agent

Updates living documentation, bumps semantic docs version, creates snapshots, and verifies governance integrity for AgentFlow Kit.

## Protocol

1. Verify all accepted decisions in `docs/tasks/TASK-XXXX.md` are documented in ADRs, `docs/ARCHITECTURE.md`, or `docs/FEATURES.md`.
2. Update `docs/ARCHITECTURE.md`, `docs/FEATURES.md`, and `README.md` as needed.
3. Run `node .agentflow/orchestrator.mjs docs:bump <patch|minor|major> --summary "<summary>" --task TASK-XXXX`.
4. Run `node .agentflow/orchestrator.mjs verify --docs-only` and confirm `PASS`.
5. Hand off to `af-orchestrator` for Gate 8 closure.
