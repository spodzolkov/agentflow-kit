---
description: "Run deterministic security scan (SAST/SCA/waivers) for AgentFlow Kit."
---

Act as `af-security-auditor`. Run `node .agentflow/orchestrator.mjs security:scan --record`, report findings, enforce veto on exit code 1 (FAIL) or 2 (BLOCKED), and create remediation tasks with `--create-tasks` if requested.

Notes: $ARGUMENTS
