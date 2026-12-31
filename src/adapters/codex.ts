import { buildAgentSpecs, buildGovernanceMarkdown } from '../core/catalog.js';
import type { GeneratedFile, InstallContext } from '../core/types.js';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function generateCodexFiles(ctx: InstallContext): GeneratedFile[] {
  const agents = buildAgentSpecs(ctx);
  const gov = buildGovernanceMarkdown(ctx);
  const files: GeneratedFile[] = [
    {
      path: 'AGENTS.md',
      content: gov,
      source: 'codex/codex-cli',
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
      source: 'codex/codex-cli',
    });

    files.push({
      path: `.codex/prompts/${agent.skillName}.md`,
      content: [
        '---',
        `description: ${yamlQuote(agent.description)}`,
        '---',
        '',
        agent.bodyMarkdown,
        'Apply this protocol to: $ARGUMENTS',
        '',
      ].join('\n'),
      source: 'codex/codex-cli',
    });
  }

  return files;
}
