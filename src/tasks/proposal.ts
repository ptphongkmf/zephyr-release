import { taskLogger } from "./logger.ts";
import type { InputsOutput } from "../schemas/inputs/inputs.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import type { ProviderProposal } from "../types/providers/proposal.ts";
import type { ReviewConfigResolvedOutput } from "../schemas/configs/modules/review-config.ts";
import type { RootConfigOutput } from "../schemas/configs/root-config.ts";
import type { TagConfigResolvedOutput } from "../schemas/configs/modules/tag-config.ts";
import { getTextFile } from "./file.ts";
import { resolveStringTemplate } from "./string-templates-and-patterns/resolve-template.ts";
import type { StringPatternContext } from "./string-templates-and-patterns/pattern-context.ts";
import { buildTagMatchPatterns } from "./tag.ts";
import { PROPOSAL_MARKERS } from "../constants/markers.ts";

type FindProposalInputsParams = Pick<
  InputsOutput,
  "triggerCommitHash" | "triggerBranchName"
>;

/** @throws */
export async function findMergedProposalByCommit(
  provider: PlatformProvider,
  workingBranchName: string,
  inputs: FindProposalInputsParams,
): Promise<ProviderProposal | undefined> {
  const { triggerCommitHash, triggerBranchName } = inputs;

  const foundProposal = await provider.findMergedProposalByCommit(
    triggerCommitHash,
    workingBranchName,
    triggerBranchName,
  );

  taskLogger.debug(
    `Found associated merged proposal for trigger commit (${triggerCommitHash}):\n` +
      JSON.stringify(foundProposal, null, 2),
  );

  return foundProposal;
}

/** @throws */
export async function findOpenProposal(
  provider: PlatformProvider,
  workingBranchName: string,
  inputs: FindProposalInputsParams,
): Promise<ProviderProposal | undefined> {
  const { triggerBranchName } = inputs;

  const foundProposal = await provider.findOpenProposal(
    workingBranchName,
    triggerBranchName,
  );

  taskLogger.debug(
    `Found associated open proposal for branch "${triggerBranchName}":\n` +
      JSON.stringify(foundProposal, null, 2),
  );

  return foundProposal;
}

interface CreateProposalContentConfigParams {
  review: Pick<
    RootConfigOutput["review"],
    | "headerTemplate"
    | "headerTemplatePath"
    | "bodyTemplate"
    | "bodyTemplatePath"
    | "footerTemplate"
    | "footerTemplatePath"
  >;
}

export async function createProposalContent(
  provider: PlatformProvider,
  inputs: Pick<
    InputsOutput,
    "triggerCommitHash" | "sourceMode" | "workspacePath"
  >,
  rootConfig: CreateProposalContentConfigParams,
  patternContext: StringPatternContext,
): Promise<string> {
  const {
    headerTemplate,
    headerTemplatePath,
    bodyTemplate,
    bodyTemplatePath,
    footerTemplate,
    footerTemplatePath,
  } = rootConfig.review;
  const { triggerCommitHash, sourceMode, workspacePath } = inputs;

  let proposalHeader: string;
  if (headerTemplatePath) {
    const proposalHeaderTemplate = await getTextFile(
      sourceMode.overrides[headerTemplatePath] ?? sourceMode.mode,
      headerTemplatePath,
      { provider, workspacePath: workspacePath, ref: triggerCommitHash },
    );
    proposalHeader = await resolveStringTemplate(
      proposalHeaderTemplate,
      patternContext,
    );
  } else {
    proposalHeader = await resolveStringTemplate(
      headerTemplate,
      patternContext,
    );
  }

  let proposalBody: string;
  if (bodyTemplatePath) {
    const proposalBodyTemplate = await getTextFile(
      sourceMode.overrides[bodyTemplatePath] ?? sourceMode.mode,
      bodyTemplatePath,
      { provider, workspacePath: workspacePath, ref: triggerCommitHash },
    );
    proposalBody = await resolveStringTemplate(
      proposalBodyTemplate,
      patternContext,
    );
  } else {
    proposalBody = await resolveStringTemplate(bodyTemplate, patternContext);
  }
  const proposalBodyWithMarkers = [
    PROPOSAL_MARKERS.bodyStart,
    proposalBody,
    PROPOSAL_MARKERS.bodyEnd,
  ]
    .join("\n");

  let proposalFooter: string;
  if (footerTemplatePath) {
    const proposalFooterTemplate = await getTextFile(
      sourceMode.overrides[footerTemplatePath] ?? sourceMode.mode,
      footerTemplatePath,
      { provider, workspacePath: workspacePath, ref: triggerCommitHash },
    );
    proposalFooter = await resolveStringTemplate(
      proposalFooterTemplate,
      patternContext,
    );
  } else {
    proposalFooter = await resolveStringTemplate(
      footerTemplate,
      patternContext,
    );
  }

  return [proposalHeader, proposalBodyWithMarkers, proposalFooter].filter(
    Boolean,
  ).join("\n\n");
}

export interface WorkspaceMemberBlockResult {
  memberHeader: string | undefined;
  memberBody: string;
  memberFooter: string | undefined;
  memberBlock: string;
}

interface ResolveWorkspaceMemberBlockConfigParams {
  review: Pick<
    ReviewConfigResolvedOutput,
    | "memberHeaderTemplate"
    | "memberHeaderTemplatePath"
    | "memberBodyTemplate"
    | "memberBodyTemplatePath"
    | "memberFooterTemplate"
    | "memberFooterTemplatePath"
  >;
}

/** @throws */
export async function resolveWorkspaceMemberBlock(
  provider: PlatformProvider,
  inputs: Pick<
    InputsOutput,
    "triggerCommitHash" | "sourceMode" | "workspacePath"
  >,
  resolvedConfig: ResolveWorkspaceMemberBlockConfigParams,
  tagName: string,
  patternContext: StringPatternContext,
): Promise<WorkspaceMemberBlockResult> {
  const { triggerCommitHash, sourceMode, workspacePath } = inputs;
  const getTextOpts = { provider, workspacePath, ref: triggerCommitHash };

  const {
    memberHeaderTemplate,
    memberHeaderTemplatePath,
    memberBodyTemplate,
    memberBodyTemplatePath,
    memberFooterTemplate,
    memberFooterTemplatePath,
  } = resolvedConfig.review;

  // Resolve member header (optional — undefined if not configured)
  let memberHeader: string | undefined;
  if (memberHeaderTemplatePath) {
    const tpl = await getTextFile(
      sourceMode.overrides[memberHeaderTemplatePath] ?? sourceMode.mode,
      memberHeaderTemplatePath,
      getTextOpts,
    );
    memberHeader = await resolveStringTemplate(tpl, patternContext);
  } else if (memberHeaderTemplate !== undefined) {
    memberHeader = await resolveStringTemplate(
      memberHeaderTemplate,
      patternContext,
    );
  }

  // Resolve member body (defaults to {{ changelogRelease }} when not configured)
  let memberBody: string;
  if (memberBodyTemplatePath) {
    const tpl = await getTextFile(
      sourceMode.overrides[memberBodyTemplatePath] ?? sourceMode.mode,
      memberBodyTemplatePath,
      getTextOpts,
    );
    memberBody = await resolveStringTemplate(tpl, patternContext);
  } else {
    memberBody = await resolveStringTemplate(
      memberBodyTemplate,
      patternContext,
    );
  }

  // Resolve member footer (optional — undefined if not configured)
  let memberFooter: string | undefined;
  if (memberFooterTemplatePath) {
    const tpl = await getTextFile(
      sourceMode.overrides[memberFooterTemplatePath] ?? sourceMode.mode,
      memberFooterTemplatePath,
      getTextOpts,
    );
    memberFooter = await resolveStringTemplate(tpl, patternContext);
  } else if (memberFooterTemplate !== undefined) {
    memberFooter = await resolveStringTemplate(
      memberFooterTemplate,
      patternContext,
    );
  }

  // Wrap body in named per-member markers, join with optional header/footer
  const namedBodyWithMarkers = [
    PROPOSAL_MARKERS.namedBodyStart(tagName),
    memberBody,
    PROPOSAL_MARKERS.namedBodyEnd(tagName),
  ].join("\n");

  const memberBlock = [memberHeader, namedBodyWithMarkers, memberFooter]
    .filter(Boolean)
    .join("\n\n");

  return { memberHeader, memberBody, memberFooter, memberBlock };
}

interface CreateOrUpdateProposalConfigParams {
  review: Pick<
    RootConfigOutput["review"],
    | "draft"
    | "titleTemplate"
    | "titleTemplatePath"
    | "headerTemplate"
    | "headerTemplatePath"
    | "bodyTemplate"
    | "bodyTemplatePath"
    | "footerTemplate"
    | "footerTemplatePath"
  >;
}

/** @throws */
export async function createOrUpdateProposal(
  provider: PlatformProvider,
  proposalData: {
    workingBranchName: string;
    triggerBranchName: string;
    associatedProposalFromBranch: ProviderProposal | undefined;
  },
  inputs: Pick<
    InputsOutput,
    "triggerCommitHash" | "workspacePath" | "sourceMode"
  >,
  rootConfig: CreateOrUpdateProposalConfigParams,
  patternContext: StringPatternContext,
): Promise<ProviderProposal> {
  const {
    workingBranchName,
    triggerBranchName,
    associatedProposalFromBranch,
  } = proposalData;
  const { draft, titleTemplate } = rootConfig.review;

  const proposalTitle = await resolveStringTemplate(
    titleTemplate,
    patternContext,
  );
  const proposalContent = await createProposalContent(
    provider,
    inputs,
    rootConfig,
    patternContext,
  );

  let proposal: ProviderProposal;
  if (associatedProposalFromBranch) {
    taskLogger.info("Updating current working proposal...");
    proposal = await provider.updateProposal(
      associatedProposalFromBranch.id,
      proposalTitle,
      proposalContent,
    );
  } else {
    taskLogger.info("Creating new working proposal...");
    proposal = await provider.createProposal(
      workingBranchName,
      triggerBranchName,
      proposalTitle,
      proposalContent,
      { draft },
    );
  }

  return proposal;
}

export function extractChangelogFromProposal(
  mergedProposal: ProviderProposal,
): Map<string, string> {
  const changelogMap = new Map<string, string>();
  const matches = mergedProposal.body.matchAll(
    PROPOSAL_MARKERS.namedBodyRegex,
  );

  for (const match of matches) {
    const tagName = match[1];
    const body = match[2];
    if (tagName && body !== undefined) {
      changelogMap.set(tagName, body.trim());
    }
  }

  if (changelogMap.size > 0) {
    taskLogger.info(
      `Extracted changelog release for ${changelogMap.size} workspace member(s) from merged proposal body: ` +
        Array.from(changelogMap.keys()).join(", "),
    );
  }

  return changelogMap;
}

export function findWorkspaceMemberChangelogFromProposal(
  proposalChangelogMap: Map<string, string>,
  tagName: string,
  tagConfig: Pick<TagConfigResolvedOutput, "nameTemplate" | "matchPatterns">,
): string | undefined {
  const exactMatch = proposalChangelogMap.get(tagName);
  if (exactMatch !== undefined) {
    return exactMatch;
  }

  const matchPatterns = buildTagMatchPatterns(
    tagConfig.nameTemplate,
    tagConfig.matchPatterns,
  );

  for (const [key, changelog] of proposalChangelogMap) {
    if (matchPatterns.some((regex) => regex.test(key))) {
      return changelog;
    }
  }

  return undefined;
}

export async function addAssigneesToProposal(
  provider: PlatformProvider,
  proposalId: string,
  assignees: string[],
) {
  try {
    const addResult = await provider.addAssigneesToProposal(
      proposalId,
      assignees,
    );

    if (addResult.length === 0) {
      taskLogger.warn(
        "Failed to add any assignees. Ensure the provided usernames are valid and have repository permissions",
      );
      return;
    }

    const missedAssignees = assignees.filter((a) =>
      !addResult.some((added) =>
        added.username.toLowerCase() === a.toLowerCase()
      )
    );

    if (missedAssignees.length > 0) {
      taskLogger.warn(
        `Successfully assigned: ${
          addResult.map((r) => r.username).join(", ")
        }. ` +
          `Skipped (invalid or unauthorized): ${missedAssignees.join(", ")}.`,
      );
    } else {
      taskLogger.info(
        `Successfully added all assignees: ${
          addResult.map((r) => r.username).join(", ")
        }.`,
      );
    }
  } catch (error) {
    taskLogger.warn(
      `Failed to add assignees to proposal. ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

export async function addReviewersToProposal(
  provider: PlatformProvider,
  proposalId: string,
  reviewers: string[],
) {
  try {
    await provider.addReviewersToProposal(
      proposalId,
      reviewers,
    );

    taskLogger.info(
      `Successfully requested reviews from: ${reviewers.join(", ")}`,
    );
  } catch (error) {
    taskLogger.warn(
      `Failed to request reviewers. ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
