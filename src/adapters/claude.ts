import { buildAgentSpecs, buildGovernanceMarkdown } from '../core/catalog.js';
import type { GeneratedFile, InstallContext } from '../core/types.js';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function generateClaudeFiles(ctx: InstallContext): GeneratedFile[] {
  const agents = buildAgentSpecs(ctx);
  const gov = buildGovernanceMarkdown(ctx);
  const files: GeneratedFile[] = [
    {
      path: 'CLAUDE.md',
      content: gov,
      source: 'claude-code/claude-cli',
    },
    {
      path: `.claude/commands/${ctx.prefix}-orchestrator.md`,
      content: [
        '---',
        `description: ${yamlQuote(`Run a ${ctx.projectName} task through all 8 Quality Gates.`)}`,
        '---',
        '',
        `Act as \`${ctx.prefix}-orchestrator\`. Register or open a \`TASK-XXXX\`, coordinate the specialized agents in \`.claude/agents/\`, enforce QA (Gate 5) and Security (Gate 6), bump docs version, and run \`node .agentflow/orchestrator.mjs verify\`.`,
        '',
        'Task request: $ARGUMENTS',
        '',
      ].join('\n'),
      source: 'claude-code/claude-cli',
    },
    {
      path: `.claude/commands/${ctx.prefix}-dialogue.md`,
      content: [
        '---',
        `description: ${yamlQuote(`Run interactive requirement clarification for ${ctx.projectName}.`)}`,
        '---',
        '',
        `Act as \`${ctx.prefix}-dialogue-agent\`. Ask 2-4 crisp questions with options and one \`(Recommended)\` choice, then save agreed answers into \`docs/tasks/TASK-XXXX.md\`.`,
        '',
        'Context: $ARGUMENTS',
        '',
      ].join('\n'),
      source: 'claude-code/claude-cli',
    },
    {
      path: `.claude/commands/${ctx.prefix}-security.md`,
      content: [
        '---',
        `description: ${yamlQuote(`Run deterministic security scan (SAST/SCA/waivers) for ${ctx.projectName}.`)}`,
        '---',
        '',
        `Act as \`${ctx.prefix}-security-auditor\`. Run \`node .agentflow/orchestrator.mjs security:scan --record\`, report findings, enforce veto on exit code 1 (FAIL) or 2 (BLOCKED), and create remediation tasks with \`--create-tasks\` if requested.`,
        '',
        'Notes: $ARGUMENTS',
        '',
      ].join('\n'),
      source: 'claude-code/claude-cli',
    },
  ];

  for (const agent of agents) {
    files.push({
      path: `.claude/skills/${agent.skillName}/SKILL.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        '---',
        '',
        agent.bodyMarkdown,
      ].join('\n'),
      source: 'claude-code/claude-cli',
    });

    files.push({
      path: `.claude/agents/${agent.skillName}.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        `tools: ${agent.claudeTools.join(', ')}`,
        '---',
        '',
        agent.bodyMarkdown,
      ].join('\n'),
      source: 'claude-code/claude-cli',
    });
  }

  return files;
}
