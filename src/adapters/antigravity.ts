import { buildAgentSpecs, buildGovernanceMarkdown } from '../core/catalog.js';
import type { GeneratedFile, InstallContext } from '../core/types.js';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function generateAntigravityFiles(ctx: InstallContext): GeneratedFile[] {
  const agents = buildAgentSpecs(ctx);
  const gov = buildGovernanceMarkdown(ctx);
  const files: GeneratedFile[] = [
    {
      path: 'AGENTS.md',
      content: gov,
      source: 'antigravity/agy',
    },
    {
      path: '.agents/rules/governance.md',
      content: `---\ntrigger: always_on\n---\n\n${gov}`,
      source: 'antigravity/agy',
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
      source: 'antigravity/agy',
    });

    files.push({
      path: `.agents/agents/${agent.skillName}.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        'subagent: true',
        'mainAgent: false',
        `tools: [${agent.tools.join(', ')}]`,
        '---',
        '',
        agent.bodyMarkdown,
      ].join('\n'),
      source: 'antigravity/agy',
    });
  }

  return files;
}
