import { buildAgentSpecs, buildGovernanceMarkdown } from '../core/catalog.js';
import type { GeneratedFile, InstallContext } from '../core/types.js';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function generateKiroFiles(ctx: InstallContext): GeneratedFile[] {
  const agents = buildAgentSpecs(ctx);
  const gov = buildGovernanceMarkdown(ctx);

  const techSteering = [
    '---',
    'inclusion: always',
    '---',
    '',
    `# ${ctx.projectName} — Technical Context`,
    '',
    `- **Stack**: \`${ctx.stack.kind}\``,
    `- **Package Manager**: \`${ctx.stack.packageManager}\``,
    `- **Verify Commands**: ${ctx.stack.verifyCommands.length > 0 ? ctx.stack.verifyCommands.map((c) => `\`${c}\``).join(', ') : 'none configured'}`,
    `- **SCA Scanner**: \`${ctx.stack.scaParser}\``,
    `- **Orchestrator CLI**: \`node .agentflow/orchestrator.mjs\``,
    `- **Dashboard**: \`node .agentflow/orchestrator.mjs dashboard\` (http://127.0.0.1:4310)`,
    '',
  ].join('\n');

  const files: GeneratedFile[] = [
    {
      path: 'AGENTS.md',
      content: gov,
      source: 'kiro/kiro-cli',
    },
    {
      path: '.kiro/steering/governance.md',
      content: `---\ninclusion: always\n---\n\n${gov}`,
      source: 'kiro/kiro-cli',
    },
    {
      path: '.kiro/steering/tech.md',
      content: techSteering,
      source: 'kiro/kiro-cli',
    },
  ];

  for (const agent of agents) {
    files.push({
      path: `.kiro/skills/${agent.skillName}/SKILL.md`,
      content: [
        '---',
        `name: ${agent.skillName}`,
        `description: ${yamlQuote(agent.description)}`,
        'compatibility: kiro, kiro-cli',
        '---',
        '',
        agent.bodyMarkdown,
        '## CLI Arguments',
        '',
        'Apply this workflow to: $ARGUMENTS',
        '',
      ].join('\n'),
      source: 'kiro/kiro-cli',
    });

    const kiroAgentConfig = {
      name: agent.skillName,
      description: agent.description,
      prompt: `You are ${agent.title}. Follow your skill instructions and enforce all 8 Quality Gates defined in .kiro/steering/governance.md.`,
      tools: agent.kiroTools,
      resources: [
        `skill://.kiro/skills/${agent.skillName}/SKILL.md`,
        'file://.kiro/steering/governance.md',
        'file://.kiro/steering/tech.md',
      ],
    };

    files.push({
      path: `.kiro/agents/${agent.skillName}.json`,
      content: JSON.stringify(kiroAgentConfig, null, 2) + '\n',
      source: 'kiro/kiro-cli',
    });
  }

  return files;
}
