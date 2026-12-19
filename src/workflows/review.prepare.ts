import { logger } from "../tasks/logger.ts";
import {
  commitChangesToBranch,
  fetchWorkspaceMembersRawCommits,
  parseAndFilterCommits,
  prepareChangesToCommit,
} from "../tasks/commit.ts";
import {
  addAssigneesToProposal,
  addReviewersToProposal,
  createOrUpdateProposal,
} from "../tasks/proposal.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import {
  calculateNextVersion,
  compareNextVersionToCurrentVersion,
} from "../tasks/calculate-next-version/calculate-version.ts";
import { getCurrentVersion } from "../tasks/calculate-next-version/previous-version.ts";
import { format, type SemVer } from "@std/semver";
import {
  addChangelogPatternContext,
  addCurrentVersionPatternContext,
  addNextVersionPatternContext,
  addReleasesPatternContext,
  addTagPatternContext,
  type ReleaseContextEntry,
  restoreGlobalPatternContext,
  setMemberPatternContext,
  type StringPatternContext,
} from "../tasks/string-templates-and-patterns/pattern-context.ts";
import { generatePrepareChangelogReleaseContent } from "../tasks/changelog.ts";
import { resolveWorkspaceMemberBlock } from "../tasks/proposal.ts";
import {
  exportCurrentMemberVariables,
  exportPostCalculateVersionVariables,
  exportPostCommitVariables,
  exportPostProposalVariables,
  exportPreCalculateVersionVariables,
  exportPreCommitVariables,
  exportWorkspaceSummaryVariables,
  restoreGlobalMemberVariables,
} from "../tasks/export-variables.ts";
import type {
  OperationRunSettings,
  WorkflowResult,
} from "../types/operation-context.ts";
import { addLabelsToProposalOnCreate } from "../tasks/label.ts";
import type { BootstrapResult } from "./bootstrap.ts";
import { executeHookWithOverride } from "./hook-runner.ts";
import { detectAffectedWorkspaceMembers } from "../tasks/workspace-member-detection.ts";
import { SafeExit } from "../errors/safe-exit.ts";
import { invariant } from "../utils/invariant.ts";

/** Per-member result accumulated during Phase 1 */
interface MemberVersionData {
  nextVersion: SemVer;
  currentVersion: SemVer | undefined;
}

export async function executeReviewPreparePhase(
  provider: PlatformProvider,
  currentRunSettings: OperationRunSettings,
  bootstrapData: BootstrapResult,
): Promise<WorkflowResult> {
  const {
    workingBranchResult,
    associatedProposalFromBranch,
    triggerContext,
    patternContext: basePatternContext,
  } = bootstrapData;

  /**
   * Review prepare phase run settings.
   */
  let runSettings: OperationRunSettings = currentRunSettings;

  // ═══════════════════════════════════════════════════════════════════
  // Phase 1: Per-member version/changelog/files
  // ═══════════════════════════════════════════════════════════════════

  logger.heading(
    "Review release flow (prepare): Creating commit and proposal...",
  );

  // Fetch raw commits for all workspace members (single-member or multi-member)
  logger.stepStart("Starting: Fetch commits from trigger to last release");
  const membersWithCommits = await fetchWorkspaceMembersRawCommits(
    provider,
    runSettings.workspaceMembers,
    runSettings.inputs.triggerCommitHash,
    runSettings.isMultiMember,
  );
  logger.stepFinish("Finished: Fetch commits from trigger to last release");

  // Detect affected workspace members
  logger.stepStart(
    `Starting: Detect affected workspace members (Multi-member mode: ${runSettings.isMultiMember})`,
  );
  const affectedMembers = detectAffectedWorkspaceMembers(
    membersWithCommits,
    triggerContext.latestTriggerCommit.parsedCommit,
    runSettings.isMultiMember,
  );

  if (affectedMembers.length === 0) {
    if (!runSettings.isMultiMember) {
      throw new SafeExit(
        "No new commits found. The starting commit is already released.",
      );
    }
    logger.stepSkip(
      "No affected workspace members detected - nothing to release",
    );
    return { runSettings, patternContext: basePatternContext };
  }

  logger.stepFinish(
    `Finished: Detect affected workspace members (${affectedMembers.length})`,
  );

  const releaseEntries: ReleaseContextEntry[] = [];
  const allChangesData = new Map<string, string | null>();
  const memberVersionDataMap = new Map<
    string,
    MemberVersionData
  >();
  let lastMemberPatternContext: StringPatternContext | undefined;

  for (const member of affectedMembers) {
    const resolvedConfig = member.resolvedConfig;
    let memberPatternContext = setMemberPatternContext(
      basePatternContext,
      member,
    );
    let memberLabel = "";

    if (runSettings.isMultiMember) {
      invariant(
        resolvedConfig.name,
        "Workspace member name is required in multi-member mode",
      );
      memberLabel = `[${resolvedConfig.name}] `;
      logger.subHeading(`Workspace member: ${resolvedConfig.name}`);
      exportCurrentMemberVariables(provider, member);
    }

    // Get current version
    logger.stepStart(`${memberLabel}Starting: Get current version`);
    const currentVersion = await getCurrentVersion(
      provider,
      runSettings.inputs,
      resolvedConfig,
      member.relativePath,
    );
    logger.stepFinish(`${memberLabel}Finished: Get current version`);

    // Parse commits
    logger.stepStart(`${memberLabel}Starting: Parse and filter commits`);
    const resolvedCommits = parseAndFilterCommits(
      member.rawCommits,
      resolvedConfig.commitTypes,
      provider.getConventionalCommitParserOptions(),
    );
    logger.stepFinish(`${memberLabel}Finished: Parse and filter commits`);

    // preCalculateVersion hook
    logger.debugStepStart(
      `${memberLabel}Starting: Export pre calculate version variables`,
    );
    await exportPreCalculateVersionVariables(
      provider,
      resolvedCommits,
      memberPatternContext,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Export pre calculate version variables`,
    );

    ({ runSettings, patternContext: memberPatternContext } =
      await executeHookWithOverride(
        provider,
        "preCalculateVersion",
        resolvedConfig.commandHooks,
        runSettings,
        memberPatternContext,
      ));

    // Calculate version
    logger.stepStart(`${memberLabel}Starting: Calculate next version`);
    const nextVersion = calculateNextVersion(
      resolvedCommits,
      triggerContext.latestTriggerCommit.parsedCommit,
      resolvedConfig,
      currentVersion,
      runSettings.isMultiMember,
    );
    logger.stepFinish(`${memberLabel}Finished: Calculate next version`);

    logger.stepStart(
      `${memberLabel}Starting: Compare calculated next version with current version`,
    );
    compareNextVersionToCurrentVersion(
      nextVersion,
      currentVersion,
    );
    logger.stepFinish(
      `${memberLabel}Finished: Compare calculated next version with current version`,
    );

    // Build per-member pattern context
    logger.debugStepStart(
      `${memberLabel}Starting: Create fixed version and tag string pattern context`,
    );
    if (currentVersion) {
      memberPatternContext = addCurrentVersionPatternContext(
        memberPatternContext,
        currentVersion,
      );
    }
    memberPatternContext = addNextVersionPatternContext(
      memberPatternContext,
      nextVersion,
    );
    memberPatternContext = await addTagPatternContext(
      memberPatternContext,
      resolvedConfig.tag.nameTemplate,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Create fixed version and tag string pattern context`,
    );

    const tagName = memberPatternContext.tagName as string;

    // postCalculateVersion hook
    logger.debugStepStart(
      `${memberLabel}Starting: Export post calculate version variables`,
    );
    await exportPostCalculateVersionVariables(
      provider,
      currentVersion,
      nextVersion,
      memberPatternContext,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Export post calculate version variables`,
    );

    ({ runSettings, patternContext: memberPatternContext } =
      await executeHookWithOverride(
        provider,
        "postCalculateVersion",
        resolvedConfig.commandHooks,
        runSettings,
        memberPatternContext,
        { nextVersion, currentVersion },
      ));

    // Generate changelog
    logger.stepStart(
      `${memberLabel}Starting: Generate changelog release content`,
    );
    const changelogReleaseResult = await generatePrepareChangelogReleaseContent(
      provider,
      resolvedCommits,
      runSettings.inputs,
      resolvedConfig,
      memberPatternContext,
    );
    logger.stepFinish(
      `${memberLabel}Finished: Generate changelog release content`,
    );

    logger.debugStepStart(
      `${memberLabel}Starting: Create dynamic changelog string pattern context`,
    );
    memberPatternContext = addChangelogPatternContext(
      memberPatternContext,
      changelogReleaseResult.release,
      changelogReleaseResult.releaseBody,
      changelogReleaseResult.releaseAlt,
      changelogReleaseResult.releaseBodyAlt,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Create dynamic changelog string pattern context`,
    );

    // Resolve member templates and populate release entry
    logger.debugStepStart(
      `${memberLabel}Starting: Resolve member templates`,
    );
    const { memberHeader, memberBody, memberFooter, memberBlock } =
      await resolveWorkspaceMemberBlock(
        provider,
        runSettings.inputs,
        resolvedConfig,
        tagName,
        memberPatternContext,
      );
    logger.debugStepFinish(
      `${memberLabel}Finished: Resolve member templates`,
    );

    // Push fully populated release entry
    releaseEntries.push({
      name: resolvedConfig.name ?? "root",
      title: resolvedConfig.title,
      nextVersion: format(nextVersion),
      tagName,
      changelogRelease: changelogReleaseResult.release,
      memberHeader,
      memberBody,
      memberFooter,
      memberBlock,
    });

    // Prepare changes to commit (member-relative paths)
    logger.stepStart(
      `${memberLabel}Starting: Prepare and collect changes data to commit`,
    );
    const memberChangesData = await prepareChangesToCommit(
      provider,
      runSettings.inputs,
      resolvedConfig,
      nextVersion,
      memberPatternContext,
      member.relativePath,
    );
    logger.stepFinish(
      `${memberLabel}Finished: Prepare and collect changes data to commit`,
    );

    // Accumulate changes across all workspace members
    for (const [filePath, content] of memberChangesData) {
      allChangesData.set(filePath, content);
    }

    // Store per-member version data
    memberVersionDataMap.set(resolvedConfig.name ?? "root", {
      nextVersion,
      currentVersion,
    });

    // Save finished member context without mutating basePatternContext
    lastMemberPatternContext = memberPatternContext;
  }

  if (runSettings.isMultiMember) {
    restoreGlobalMemberVariables(provider, runSettings.rootConfig);
  }

  // Export workspace summary variables (after all member versions are known)
  exportWorkspaceSummaryVariables(
    provider,
    runSettings.isMultiMember,
    releaseEntries.map((entry, i) => ({
      name: entry.name,
      nextVersion: entry.nextVersion,
      tagName: entry.tagName,
      relativePath: affectedMembers[i]!.relativePath,
    })),
    affectedMembers.map((member) => member.resolvedConfig.name ?? "root"),
  );

  // ═══════════════════════════════════════════════════════════════════
  // Phase 2: Global commit + proposal
  // ═══════════════════════════════════════════════════════════════════

  // Set releases pattern context (all workspace members)
  let globalPatternContext = addReleasesPatternContext(
    lastMemberPatternContext ?? basePatternContext,
    releaseEntries,
  );
  if (runSettings.isMultiMember) {
    globalPatternContext = restoreGlobalPatternContext(
      globalPatternContext,
      runSettings.rootConfig,
    );
  }

  // Get first member version for backward compat in global hooks
  const firstMemberVersionData = memberVersionDataMap.values().next().value;

  // preCommit hook (global, root config)
  logger.debugStepStart("Starting: Export pre commit variables");
  await exportPreCommitVariables(
    provider,
    allChangesData,
    globalPatternContext,
  );
  logger.debugStepFinish("Finished: Export pre commit variables");

  ({ runSettings, patternContext: globalPatternContext } =
    await executeHookWithOverride(
      provider,
      "preCommit",
      runSettings.rootConfig.commandHooks,
      runSettings,
      globalPatternContext,
      {
        nextVersion: firstMemberVersionData?.nextVersion,
        currentVersion: firstMemberVersionData?.currentVersion,
      },
    ));

  // Commit all changes in one commit
  logger.stepStart("Starting: Commit changes");
  const commitResult = await commitChangesToBranch(
    provider,
    runSettings.inputs,
    runSettings.rootConfig,
    {
      baseTreeHash: triggerContext.latestTriggerCommit.treeHash,
      changesToCommit: allChangesData,
      targetBranchName: workingBranchResult.name,
      force: true,
    },
    globalPatternContext,
  );
  logger.stepFinish("Finished: Commit changes");

  // postCommit hook
  logger.debugStepStart("Starting: Export post commit variables");
  await exportPostCommitVariables(
    provider,
    commitResult.hash,
    globalPatternContext,
  );
  logger.debugStepFinish("Finished: Export post commit variables");

  ({ runSettings, patternContext: globalPatternContext } =
    await executeHookWithOverride(
      provider,
      "postCommit",
      runSettings.rootConfig.commandHooks,
      runSettings,
      globalPatternContext,
      {
        nextVersion: firstMemberVersionData?.nextVersion,
        currentVersion: firstMemberVersionData?.currentVersion,
      },
    ));

  // ═══════════════════════════════════════════════════════════════════
  // Proposal management (single proposal for all workspace members)
  // ═══════════════════════════════════════════════════════════════════

  logger.stepStart("Starting: Create or update proposal");
  const proposal = await createOrUpdateProposal(
    provider,
    {
      workingBranchName: workingBranchResult.name,
      triggerBranchName: runSettings.inputs.triggerBranchName,
      associatedProposalFromBranch,
    },
    runSettings.inputs,
    runSettings.rootConfig,
    globalPatternContext,
  );
  logger.stepFinish("Finished: Create or update proposal");

  if (runSettings.rootConfig.review.labels.onCreate) {
    logger.stepStart("Starting: Add labels to proposal");
    await addLabelsToProposalOnCreate(
      provider,
      proposal.id,
      runSettings.rootConfig.review.labels.onCreate,
    );
    logger.stepFinish("Finished: Add labels to proposal");
  }

  if (runSettings.rootConfig.review.assignees) {
    logger.stepStart("Starting: Add assignees to proposal");
    await addAssigneesToProposal(
      provider,
      proposal.id,
      runSettings.rootConfig.review.assignees,
    );
    logger.stepFinish("Finished: Add assignees to proposal");
  }

  if (runSettings.rootConfig.review.reviewers) {
    logger.stepStart("Starting: Add reviewers to proposal");
    await addReviewersToProposal(
      provider,
      proposal.id,
      runSettings.rootConfig.review.reviewers,
    );
    logger.stepFinish("Finished: Add reviewers to proposal");
  }

  // postProposal hook (global, root config)
  logger.debugStepStart("Starting: Export post proposal variables");
  await exportPostProposalVariables(
    provider,
    proposal.id,
    undefined,
    globalPatternContext,
  );
  logger.debugStepFinish("Finished: Export post proposal variables");

  ({ runSettings, patternContext: globalPatternContext } =
    await executeHookWithOverride(
      provider,
      "postProposal",
      runSettings.rootConfig.commandHooks,
      runSettings,
      globalPatternContext,
      {
        nextVersion: firstMemberVersionData?.nextVersion,
        currentVersion: firstMemberVersionData?.currentVersion,
      },
    ));

  return { runSettings, patternContext: globalPatternContext };
}
