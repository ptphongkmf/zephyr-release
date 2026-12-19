import type { OperationTriggerContext } from "../types/operation-context.ts";
import type {
  BaseOperationVariables,
  CurrentMemberVariables,
  DynamicOperationVariables,
  FinalOperationVariables,
  PostCalculateVersionVariables,
  PostCommitVariables,
  PostProposalVariables,
  PostReleaseVariables,
  PreCalculateVersionVariables,
  PreCommitVariables,
  PreReleaseVariables,
  PreTagVariables,
  WorkspaceMemberVariableData,
  WorkspaceSummaryVariables,
} from "../types/operation-variables.ts";
import type { ResolvedWorkspaceMember } from "../types/workspace-member.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import type { ProviderProposal } from "../types/providers/proposal.ts";
import {
  toEnvKey,
  toOutputKey,
  toWorkspaceMemberEnvKey,
  toWorkspaceMemberOutputKey,
} from "../utils/transformers/case.ts";
import { jsonValueNormalizer } from "../utils/transformers/json.ts";
import { format, type SemVer } from "@std/semver";
import type { WorkingBranchResult } from "./branch.ts";
import type { ResolvedCommit } from "./commit.ts";
import { taskLogger } from "./logger.ts";
import { startTime } from "../main.ts";
import {
  type OperationJob,
  type OperationKind,
  OperationKinds,
  type OperationOutcome,
} from "../constants/operation-variables.ts";
import type { ProviderInputs } from "../types/providers/inputs.ts";
import type { RootConfigOutput } from "../schemas/configs/root-config.ts";
import type { InputsOutput } from "../schemas/inputs/inputs.ts";
import {
  stringifyPatternContext,
  type StringPatternContext,
} from "./string-templates-and-patterns/pattern-context.ts";

export async function exportBaseOperationVariables(
  provider: PlatformProvider,
  options: {
    triggerContext: OperationTriggerContext;
    workingBranchResult: WorkingBranchResult;
    proposalForCommit: ProviderProposal | undefined;
    proposalFromBranch: ProviderProposal | undefined;
    rawInputs: ProviderInputs;
    inputs: InputsOutput;
    rawRootConfig: object;
    rootConfig: RootConfigOutput;
    isMultiMember: boolean;
    patternContext: StringPatternContext;
  },
) {
  const {
    triggerContext,
    workingBranchResult,
    proposalForCommit,
    proposalFromBranch,
    rawInputs,
    inputs,
    rawRootConfig,
    rootConfig,
    isMultiMember,
  } = options;

  let operationKind: OperationKind | undefined;
  switch (rootConfig.releaseFlow) {
    case "review":
      operationKind = proposalForCommit
        ? OperationKinds.release
        : OperationKinds.propose;

      break;

    case "auto":
      operationKind = OperationKinds.autorelease;

      break;
  }

  const operationJobs: OperationJob[] = [];
  switch (operationKind) {
    case "propose":
      if (proposalFromBranch) {
        operationJobs.push("update-proposal");
      } else {
        operationJobs.push("create-proposal");
      }

      break;

    case "release":
      if (rootConfig.tag.createTag) {
        operationJobs.push("create-tag");
      }

      if (rootConfig.tag.createTag && rootConfig.release.createRelease) {
        operationJobs.push("create-release");
      }

      break;

    case "autorelease":
      // Empty
      // For releaseFlow "auto", jobs are available at post commit phase

      break;
  }

  const { token: _t, sourceMode: _sm, ...excludedInputs } = inputs;

  const prepareExportObject = {
    ...excludedInputs,

    rawSourceMode: rawInputs.sourceMode ?? "",
    sourceMode: JSON.stringify(inputs.sourceMode),

    parsedTriggerCommit: JSON.stringify(
      triggerContext.latestTriggerCommit.parsedCommit,
    ),
    parsedTriggerCommitList: JSON.stringify(
      triggerContext.parsedTriggerCommits,
    ),

    workingBranchName: workingBranchResult.name,
    workingBranchRef: workingBranchResult.ref,
    workingBranchHash: workingBranchResult.object.sha,

    releaseFlow: rootConfig.releaseFlow,
    operation: operationKind,
    jobs: JSON.stringify(operationJobs),
    isMultiMember: isMultiMember ? "true" : "false",

    startTime: startTime.toISOString(),

    name: rootConfig.name ?? "",
    rawRootConfig: JSON.stringify(rawRootConfig, jsonValueNormalizer),
    rootConfig: JSON.stringify(rootConfig, jsonValueNormalizer),

    proposalId: operationKind === "propose"
      ? proposalFromBranch?.id
      : proposalForCommit?.id,
    patternContext: await stringifyPatternContext(options.patternContext),
  } satisfies BaseOperationVariables & DynamicOperationVariables;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Base operation variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(prepareExportObject, jsonValueNormalizer, 2));
    dLogger.endGroup();
  });

  Object.entries(prepareExportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPreCalculateVersionVariables(
  provider: PlatformProvider,
  resolvedCommitEntries: ResolvedCommit[],
  patternContext: StringPatternContext,
) {
  const exportObject = {
    resolvedCommitEntries: JSON.stringify(resolvedCommitEntries),

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PreCalculateVersionVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Pre calculate version variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPostCalculateVersionVariables(
  provider: PlatformProvider,
  currentVersion: SemVer | undefined,
  nextVersion: SemVer,
  patternContext: StringPatternContext,
) {
  const exportObject = {
    currentVersion: currentVersion ? format(currentVersion) : "",
    nextVersion: format(nextVersion),

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PostCalculateVersionVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Post calculate version variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPreCommitVariables(
  provider: PlatformProvider,
  changesData: Map<string, string | null>,
  patternContext: StringPatternContext,
) {
  const exportObject = {
    committedFilePaths: JSON.stringify([...changesData.keys()]),

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PreCommitVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Pre commit variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPostCommitVariables(
  provider: PlatformProvider,
  commitHash: string,
  patternContext: StringPatternContext,
) {
  const exportObject = {
    commitHash,

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PostCommitVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Post commit variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPostProposalVariables(
  provider: PlatformProvider,
  proposalId: string | undefined,
  releaseFlowRelatedData?: {
    rootConfig?: RootConfigOutput;
  },
  patternContext?: StringPatternContext,
) {
  const { rootConfig } = releaseFlowRelatedData ?? {};

  const operationJobs: OperationJob[] = [];
  if (rootConfig) {
    operationJobs.push("create-commit");

    if (rootConfig.tag.createTag) {
      operationJobs.push("create-tag");
    }

    if (rootConfig.tag.createTag && rootConfig.release.createRelease) {
      operationJobs.push("create-release");
    }
  }

  const exportObject = {
    proposalId: proposalId,
    jobs: JSON.stringify(operationJobs),

    patternContext: patternContext
      ? await stringifyPatternContext(patternContext)
      : "",
  } satisfies
    & PostProposalVariables
    & Pick<DynamicOperationVariables, "proposalId" | "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Post proposal variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPreTagVariables(
  provider: PlatformProvider,
  nextVersion: SemVer,
  patternContext: StringPatternContext,
  proposalId?: string,
) {
  const exportObject = {
    nextVersion: format(nextVersion),

    proposalId: proposalId,
    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PreTagVariables
    & Pick<DynamicOperationVariables, "patternContext" | "proposalId">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Pre tag variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPreReleaseVariables(
  provider: PlatformProvider,
  tagHash: string,
  patternContext: StringPatternContext,
) {
  const exportObject = {
    tagHash,

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PreReleaseVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Pre release variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportPostReleaseVariables(
  provider: PlatformProvider,
  patternContext: StringPatternContext,
  releaseId?: string | number,
  releaseUploadUrl?: string,
) {
  const exportObject = {
    releaseId,
    releaseUploadUrl,

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & PostReleaseVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Post release variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    dLogger.endGroup();
  });

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

export async function exportFinalOperationVariables(
  provider: PlatformProvider,
  outcome: OperationOutcome,
  patternContext: StringPatternContext,
) {
  const prepareExportObject = {
    outcome,

    patternContext: await stringifyPatternContext(patternContext),
  } satisfies
    & FinalOperationVariables
    & Pick<DynamicOperationVariables, "patternContext">;

  taskLogger.debug(
    "Final operation variables to export:\n" +
      JSON.stringify(prepareExportObject, null, 2),
  );

  Object.entries(prepareExportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });
}

/**
 * Export active workspace member variables (env-only) for per-member command hooks.
 */
export function exportCurrentMemberVariables(
  provider: PlatformProvider,
  member: Pick<ResolvedWorkspaceMember, "resolvedConfig">,
) {
  const exportObject = {
    name: member.resolvedConfig.name ?? "",
  } satisfies CurrentMemberVariables;

  taskLogger.debug(
    "Current workspace member env variables to export (internal key name): " +
      JSON.stringify(exportObject),
  );

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setEnv(toEnvKey(k), v);
  });
}

/**
 * Restore global member-scoped env variables (env-only) after per-member loops
 * or before global command hooks (e.g., `preCommit`, `postRun`).
 */
export function restoreGlobalMemberVariables(
  provider: PlatformProvider,
  rootConfig: Pick<RootConfigOutput, "name">,
) {
  const exportObject = {
    name: rootConfig.name ?? "",
  } satisfies CurrentMemberVariables;

  taskLogger.debug(
    "Restored global env variables (internal key name): " +
      JSON.stringify(exportObject),
  );

  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setEnv(toEnvKey(k), v);
  });
}

/**
 * Export workspace-member-namespaced variables and a global workspace summary.
 * Summary variables (exported in both single-member and multi-member modes):
 * - `ZR_WORKSPACE_MEMBERS` (JSON), `ZR_AFFECTED_WORKSPACE_MEMBERS` (JSON)
 *
 * Per-member namespaced variables (multi-member mode only):
 * - `ZR__<name>__NEXT_VERSION`, `ZR__<name>__TAG_NAME`, `ZR__<name>__RELATIVE_PATH`
 */
export function exportWorkspaceSummaryVariables(
  provider: PlatformProvider,
  isMultiMember: boolean,
  allMemberData: WorkspaceMemberVariableData[],
  affectedMemberNames: string[],
) {
  const exportObject = {
    workspaceMembers: JSON.stringify(allMemberData),
    affectedWorkspaceMembers: JSON.stringify(affectedMemberNames),
  } satisfies WorkspaceSummaryVariables;

  // Global summary variables
  Object.entries(exportObject).forEach(([k, v]) => {
    provider.setOutput(toOutputKey(k), v);
    provider.setEnv(toEnvKey(k), v);
  });

  if (!isMultiMember) return;

  // Per-member namespaced variables
  for (const member of allMemberData) {
    const memberVars = {
      nextVersion: member.nextVersion,
      tagName: member.tagName,
      relativePath: member.relativePath,
    };

    Object.entries(memberVars).forEach(([varName, value]) => {
      provider.setEnv(toWorkspaceMemberEnvKey(member.name, varName), value);
      provider.setOutput(
        toWorkspaceMemberOutputKey(member.name, varName),
        value,
      );
    });
  }

  taskLogger.debugWrap((dLogger) => {
    dLogger.startGroup(
      "Workspace summary variables to export (internal key name):",
    );
    dLogger.info(JSON.stringify(exportObject, null, 2));
    for (const member of allMemberData) {
      dLogger.info(
        `${member.name}: nextVersion=${member.nextVersion}, tagName=${member.tagName}, relativePath=${member.relativePath}`,
      );
    }
    dLogger.endGroup();
  });
}
