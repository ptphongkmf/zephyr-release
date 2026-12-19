import type { ReleaseFlow } from "../constants/release-flows.ts";
import type {
  OperationKind,
  OperationOutcome,
} from "../constants/operation-variables.ts";
import type { InputsOutput } from "../schemas/inputs/inputs.ts";

export type OperationVariables =
  // spread inputs without token and sourceMode...
  & Omit<InputsOutput, "token" | "sourceMode">
  & {
    // Base operation variables
    rawSourceMode: string;
    sourceMode: string;

    parsedTriggerCommit: string;
    parsedTriggerCommitList: string;

    workingBranchName: string;
    workingBranchRef: string;
    workingBranchHash: string;

    releaseFlow: ReleaseFlow;
    operation: OperationKind;
    /** Stringified OperationJobs[] */
    jobs: string;
    /** "true" in multi-member mode (monorepo), "false" otherwise */
    isMultiMember: string;

    startTime: string;

    // versioning and changelog
    resolvedCommitEntries: string;

    currentVersion: string;
    nextVersion: string;

    commitHash: string;
    committedFilePaths: string;

    tagHash: string;
    releaseId?: string | number;
    releaseUploadUrl?: string;

    outcome: OperationOutcome;

    // Dynamic operation variables
    name: string;
    rawRootConfig: string;
    rootConfig: string;

    patternContext: string;
    proposalId?: string;
  };

export type BaseOperationVariables = Pick<
  OperationVariables,
  | keyof Omit<InputsOutput, "token" | "sourceMode">
  | "rawSourceMode"
  | "sourceMode"
  | "parsedTriggerCommit"
  | "parsedTriggerCommitList"
  | "workingBranchName"
  | "workingBranchRef"
  | "workingBranchHash"
  | "releaseFlow"
  | "operation"
  | "jobs"
  | "isMultiMember"
  | "startTime"
>;

export type DynamicOperationVariables = Pick<
  OperationVariables,
  | "name"
  | "rawRootConfig"
  | "rootConfig"
  | "patternContext"
  | "proposalId"
>;

export type CurrentMemberVariables = Pick<OperationVariables, "name">;

export type PreCalculateVersionVariables = Pick<
  OperationVariables,
  "resolvedCommitEntries"
>;

export type PostCalculateVersionVariables = Pick<
  OperationVariables,
  "currentVersion" | "nextVersion"
>;

export type PreCommitVariables = Pick<
  OperationVariables,
  "committedFilePaths"
>;

export type PostCommitVariables = Pick<
  OperationVariables,
  "commitHash"
>;

export type PostProposalVariables = Pick<
  OperationVariables,
  "proposalId" | "jobs"
>;

export type PreTagVariables = Pick<
  OperationVariables,
  "nextVersion"
>;

export type PreReleaseVariables = Pick<
  OperationVariables,
  "tagHash"
>;

export type PostReleaseVariables = Pick<
  OperationVariables,
  "releaseId" | "releaseUploadUrl"
>;

export type FinalOperationVariables = Pick<OperationVariables, "outcome">;

// --- Workspace-aware variables ---

export interface WorkspaceMemberVariableData {
  /** Workspace member name */
  name: string;
  /** Formatted next version (e.g. "1.2.3") */
  nextVersion: string;
  /** Resolved tag name (e.g. "core-v1.2.3") */
  tagName: string;
  /** Relative path from workspace root */
  relativePath: string;
}

/**
 * Variables exported once per operation for workspace summary.
 * In multi-member mode (monorepo), these give downstream consumers a structured view
 * of all workspace members and their resolved versions.
 */
export interface WorkspaceSummaryVariables {
  /** JSON array of all workspace member variable data */
  workspaceMembers: string;
  /** JSON array of affected workspace member names */
  affectedWorkspaceMembers: string;
}
