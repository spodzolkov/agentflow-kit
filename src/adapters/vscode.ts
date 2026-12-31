import { buildAgentSpecs, buildGovernanceMarkdown } from '../core/catalog.js';
import type { GeneratedFile, InstallContext } from '../core/types.js';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function generateVscodeFiles(ctx: InstallContext): GeneratedFile[] {
  const agents = buildAgentSpecs(ctx);
  const gov = buildGovernanceMarkdown(ctx);
  const files: GeneratedFile[] = [
    {
      path: '.github/copilot-instructions.md',
      content: gov,
      source: 'vscode',
    },
    {
      path: '.github/instructions/governance.instructions.md',
      content: `---\napplyTo: "**"\n---\n\n${gov}`,
      source: 'vscode',
    },
    {
      path: `.github/prompts/${ctx.prefix}-orchestrator.prompt.md`,
      content: [
        '---',
        `description: ${yamlQuote(`Route a ${ctx.projectName} task through all 8 Quality Gates via the Orchestrator.`)}`,
        '---',
        '',
        `Use \`node .agentflow/orchestrator.mjs\` and follow \`AGENTS.md\` / \`.github/copilot-instructions.md\` to execute this request across all 8 Quality Gates (Task, Dialogue, Architecture, Implementation, QA, Security, Docs & Versioning, Closure):`,
        '',
        '${input:request:Describe the task to run through the Orchestrator}',
        '',
      ].join('\n'),
      source: 'vscode',
    },
  ];

  for (const agent of agents) {
    files.push({
      path: `.agents/skills/${agent.skillName}/SKILL.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        '---',
        '',
        agent.bodyMarkdown,
      ].join('\n'),
      source: 'vscode',
    });

    files.push({
      path: `.github/agents/${agent.skillName}.agent.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        `tools: [${agent.vscodeTools.map((t) => `"${t}"`).join(', ')}]`,
        '---',
        '',
        agent.bodyMarkdown,
      ].join('\n'),
      source: 'vscode',
    });
  }

  return files;
}
