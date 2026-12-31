# AgentFlow Kit — Agent Workflow Guide

All changes are governed by **8 Quality Gates** and **7 Specialized Agents**.

- **Prefix**: `af`
- **Installed Platforms**: `antigravity, agy, vscode, codex, codex-cli, claude-code, claude-cli, kiro, kiro-cli`
- **Stack**: `node`

## Common Commands

```bash
node .agentflow/orchestrator.mjs status
node .agentflow/orchestrator.mjs task:new "Short task title" --type feature
node .agentflow/orchestrator.mjs adr:new "Architecture decision" --task TASK-0002
node .agentflow/orchestrator.mjs dispatch dialogue-agent --task TASK-0002
node .agentflow/orchestrator.mjs security:scan --task TASK-0002 --record
node .agentflow/orchestrator.mjs docs:bump minor --summary "Release notes" --task TASK-0002
node .agentflow/orchestrator.mjs verify
node .agentflow/orchestrator.mjs dashboard
```
