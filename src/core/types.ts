export const TARGET_PLATFORMS = [
  'antigravity',
  'agy',
  'vscode',
  'codex',
  'codex-cli',
  'claude-code',
  'claude-cli',
  'kiro',
  'kiro-cli',
] as const;

export type TargetPlatform = (typeof TARGET_PLATFORMS)[number];

export type StackKind = 'node' | 'python' | 'go' | 'rust' | 'generic';

export type ScaParserKind =
  | 'npm'
  | 'pip-audit'
  | 'govulncheck'
  | 'cargo-audit'
  | 'none';

export type AgentRoleId =
  | 'orchestrator'
  | 'dialogue-agent'
  | 'architect'
  | 'feature-dev'
  | 'qa-autotest'
  | 'security-auditor'
  | 'docs-versioner';

export interface StackProfile {
  kind: StackKind;
  packageManager: string;
  verifyCommands: string[];
  scaCommand: string[];
  scaParser: ScaParserKind;
}

export interface InstallContext {
  targetDir: string;
  projectName: string;
  prefix: string;
  targets: TargetPlatform[];
  stack: StackProfile;
  dateIso: string;
}

export interface AgentSpec {
  role: AgentRoleId;
  skillName: string;
  title: string;
  description: string;
  tools: string[];
  vscodeTools: string[];
  claudeTools: string[];
  kiroTools: string[];
  vetoAuthority: boolean;
  protocolSteps: string[];
  bodyMarkdown: string;
}

export interface GeneratedFile {
  path: string;
  content: string;
  source: string;
}

export interface InstallOptions {
  targetDir: string;
  targets: TargetPlatform[];
  projectName?: string;
  prefix?: string;
  stackOverride?: StackKind | 'auto';
  dryRun?: boolean;
  force?: boolean;
  wireScripts?: boolean;
  dateIso?: string;
}

export type InstallAction = 'create' | 'skip' | 'overwrite';

export interface InstallPlanEntry {
  path: string;
  action: InstallAction;
  source: string;
  bytes: number;
}

export interface InstallResult {
  context: InstallContext;
  dryRun: boolean;
  plan: InstallPlanEntry[];
  createdCount: number;
  overwrittenCount: number;
  skippedCount: number;
  wiredScripts: string[];
}

export interface DoctorCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface DoctorReport {
  valid: boolean;
  targetDir: string;
  checksPassed: number;
  checksFailed: number;
  errors: string[];
  warnings: string[];
  checks: DoctorCheck[];
}
