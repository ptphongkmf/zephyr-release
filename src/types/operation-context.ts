import type { Commit } from "conventional-commits-parser";
import type { ProviderInputs } from "./providers/inputs.ts";
import type { RootConfigOutput } from "../schemas/configs/root-config.ts";
import type { InputsOutput } from "../schemas/inputs/inputs.ts";
import type { ResolvedWorkspaceMember } from "./workspace-member.ts";
import type { StringPatternContext } from "./string-patterns.ts";

export interface OperationTriggerContext {
  latestTriggerCommit: { parsedCommit: Commit; treeHash: string };
  parsedTriggerCommits: Commit[];
  commitHasAllowedType: boolean;
}

export interface OperationRunSettings {
  rawInputs: ProviderInputs;
  inputs: InputsOutput;
  rawRootConfig: object;
  rootConfig: RootConfigOutput;
  isMultiMember: boolean;
  workspaceMembers: ResolvedWorkspaceMember[];
}

export interface WorkflowResult {
  runSettings: OperationRunSettings;
  patternContext: StringPatternContext;
}
