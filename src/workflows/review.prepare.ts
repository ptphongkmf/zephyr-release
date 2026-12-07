import { logger } from "../tasks/logger.ts";
import {
  commitChangesToBranch,
  fetchWorkspacesRawCommits,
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
} from "../tasks/string-templates-and-patterns/pattern-context.ts";
import { generatePrepareChangelogReleaseContent } from "../tasks/changelog.ts";
import { resolveWorkspaceMemberBlock } from "../tasks/proposal.ts";
import {
  exportPostCalculateVersionVariables,
  exportPostCommitVariables,
  exportPostProposalVariables,
  exportPreCalculateVersionVariables,
  exportPreCommitVariables,
  exportWorkspaceSummaryVariables,
} from "../tasks/export-variables.ts";
import type { OperationRunSettings } from "../types/operation-context.ts";
import { addLabelsToProposalOnCreate } from "../tasks/label.ts";
import type { BootstrapResult } from "./bootstrap.ts";
import { executeHookWithOverride } from "./hook-runner.ts";
import { detectAffectedWorkspaces } from "../tasks/workspace-detection.ts";
import { SafeExit } from "../errors/safe-exit.ts";
import { invariant } from "../utils/invariant.ts";

/** Per-workspace result accumulated during Phase 1 */
interface WorkspaceVersionData {
  nextVersion: SemVer;
  currentVersion: SemVer | undefined;
}

export async function executeReviewPreparePhase(
  provider: PlatformProvider,
  currentRunSettings: OperationRunSettings,
  bootstrapData: BootstrapResult,
): Promise<OperationRunSettings> {
  const {
    workingBranchResult,
    associatedProposalFromBranch,
    triggerContext,
    patternContext: initialPatternContext,
  } = bootstrapData;

  let patternContext = initialPatternContext;

  /**
   * Review prepare phase run settings.
   */
  let runSettings: OperationRunSettings = currentRunSettings;

  // ═══════════════════════════════════════════════════════════════════
  // Phase 1: Per-workspace version/changelog/files
  // ═══════════════════════════════════════════════════════════════════

  logger.heading(
    "Review release flow (prepare): Creating commit and proposal...",
  );

  // Fetch raw commits for all workspaces (single-repo or monorepo)
  logger.stepStart("Starting: Fetch commits from trigger to last release");
  const workspacesWithCommits = await fetchWorkspacesRawCommits(
    provider,
    runSettings.workspaces,
    runSettings.inputs.triggerCommitHash,
    runSettings.isMonorepoMode,
  );
  logger.stepFinish("Finished: Fetch commits from trigger to last release");

  // Detect affected workspaces
  logger.stepStart(
    `Starting: Detect affected workspaces (Monorepo mode: ${runSettings.isMonorepoMode})`,
  );
  const affectedWorkspaces = detectAffectedWorkspaces(
    workspacesWithCommits,
    triggerContext.latestTriggerCommit.parsedCommit,
    runSettings.isMonorepoMode,
  );

  if (affectedWorkspaces.length === 0) {
    if (!runSettings.isMonorepoMode) {
      throw new SafeExit(
        "No new commits found. The starting commit is already released.",
      );
    }
    logger.stepSkip(
      "No affected workspaces detected - nothing to release",
    );
    return runSettings;
  }

  logger.stepFinish(
    `Finished: Detect affected workspaces (${affectedWorkspaces.length})`,
  );

  const releaseEntries: ReleaseContextEntry[] = [];
  const allChangesData = new Map<string, string | null>();
  const workspaceVersionDataMap = new Map<
    string,
    WorkspaceVersionData
  >();

  for (const ws of affectedWorkspaces) {
    const wsConfig = ws.config;
    let wsLabel = "";

    if (runSettings.isMonorepoMode) {
      invariant(wsConfig.name, "Workspace name is required in monorepo mode");
      wsLabel = `[${wsConfig.name}] `;
      logger.subHeading(`Workspace: ${wsConfig.name}`);
      provider.setEnv("ZR_NAME", wsConfig.name);
    }

    // Get current version
    logger.stepStart(`${wsLabel}Starting: Get current version`);
    const currentVersion = await getCurrentVersion(
      provider,
      runSettings.inputs,
      wsConfig,
      ws.path,
    );
    logger.stepFinish(`${wsLabel}Finished: Get current version`);

    // Parse commits
    logger.stepStart(`${wsLabel}Starting: Parse and filter commits`);
    const resolvedCommits = parseAndFilterCommits(
      ws.rawCommits,
      wsConfig.commitTypes,
      provider.getConventionalCommitParserOptions(),
    );
    logger.stepFinish(`${wsLabel}Finished: Parse and filter commits`);

    // preCalculateVersion hook
    logger.debugStepStart(
      `${wsLabel}Starting: Export pre calculate version variables`,
    );
    await exportPreCalculateVersionVariables(
      provider,
      resolvedCommits,
      patternContext,
    );
    logger.debugStepFinish(
      `${wsLabel}Finished: Export pre calculate version variables`,
    );

    ({ runSettings, patternContext } = await executeHookWithOverride(
      provider,
      "preCalculateVersion",
      wsConfig.commandHooks,
      runSettings,
      patternContext,
    ));

    // Calculate version
    logger.stepStart(`${wsLabel}Starting: Calculate next version`);
    const nextVersion = calculateNextVersion(
      resolvedCommits,
      triggerContext.latestTriggerCommit.parsedCommit,
      wsConfig,
      currentVersion,
      runSettings.isMonorepoMode,
    );
    logger.stepFinish(`${wsLabel}Finished: Calculate next version`);

    logger.stepStart(
      `${wsLabel}Starting: Compare calculated next version with current version`,
    );
    compareNextVersionToCurrentVersion(
      nextVersion,
      currentVersion,
    );
    logger.stepFinish(
      `${wsLabel}Finished: Compare calculated next version with current version`,
    );

    // Build per-workspace pattern context
    logger.debugStepStart(
      `${wsLabel}Starting: Create fixed version and tag string pattern context`,
    );
    let wsPatternContext = patternContext;
    if (currentVersion) {
      wsPatternContext = addCurrentVersionPatternContext(
        wsPatternContext,
        currentVersion,
      );
    }
    wsPatternContext = addNextVersionPatternContext(
      wsPatternContext,
      nextVersion,
    );
    wsPatternContext = await addTagPatternContext(
      wsPatternContext,
      wsConfig.tag.nameTemplate,
    );
    logger.debugStepFinish(
      `${wsLabel}Finished: Create fixed version and tag string pattern context`,
    );

    const tagName = wsPatternContext.tagName as string;

    // postCalculateVersion hook
    logger.debugStepStart(
      `${wsLabel}Starting: Export post calculate version variables`,
    );
    await exportPostCalculateVersionVariables(
      provider,
      currentVersion,
      nextVersion,
      wsPatternContext,
    );
    logger.debugStepFinish(
      `${wsLabel}Finished: Export post calculate version variables`,
    );

    ({ runSettings, patternContext: wsPatternContext } =
      await executeHookWithOverride(
        provider,
        "postCalculateVersion",
        wsConfig.commandHooks,
        runSettings,
        wsPatternContext,
        { nextVersion, currentVersion },
      ));

    // Generate changelog
    logger.stepStart(
      `${wsLabel}Starting: Generate changelog release content`,
    );
    const changelogReleaseResult = await generatePrepareChangelogReleaseContent(
      provider,
      resolvedCommits,
      runSettings.inputs,
      wsConfig,
      wsPatternContext,
    );
    logger.stepFinish(
      `${wsLabel}Finished: Generate changelog release content`,
    );

    logger.debugStepStart(
      `${wsLabel}Starting: Create dynamic changelog string pattern context`,
    );
    wsPatternContext = addChangelogPatternContext(
      wsPatternContext,
      changelogReleaseResult.release,
      changelogReleaseResult.releaseBody,
      changelogReleaseResult.releaseAlt,
      changelogReleaseResult.releaseBodyAlt,
    );
    logger.debugStepFinish(
      `${wsLabel}Finished: Create dynamic changelog string pattern context`,
    );

    // Resolve member templates and populate release entry
    logger.debugStepStart(
      `${wsLabel}Starting: Resolve member templates`,
    );
    const { memberHeader, memberBody, memberFooter, memberBlock } =
      await resolveWorkspaceMemberBlock(
        provider,
        runSettings.inputs,
        wsConfig,
        tagName,
        wsPatternContext,
      );
    logger.debugStepFinish(
      `${wsLabel}Finished: Resolve member templates`,
    );

    // Push fully populated release entry
    releaseEntries.push({
      name: wsConfig.name ?? "root",
      title: wsConfig.title,
      nextVersion: format(nextVersion),
      tagName,
      changelogRelease: changelogReleaseResult.release,
      memberHeader,
      memberBody,
      memberFooter,
      memberBlock,
    });

    // Prepare changes to commit (workspace-relative paths)
    logger.stepStart(
      `${wsLabel}Starting: Prepare and collect changes data to commit`,
    );
    const wsChangesData = await prepareChangesToCommit(
      provider,
      runSettings.inputs,
      wsConfig,
      nextVersion,
      wsPatternContext,
      ws.path,
    );
    logger.stepFinish(
      `${wsLabel}Finished: Prepare and collect changes data to commit`,
    );

    // Accumulate changes across all workspaces
    for (const [filePath, content] of wsChangesData) {
      allChangesData.set(filePath, content);
    }

    // Store per-workspace version data
    workspaceVersionDataMap.set(wsConfig.name ?? "root", {
      nextVersion,
      currentVersion,
    });

    // Update shared pattern context
    patternContext = wsPatternContext;
  }

  // Export workspace summary variables (after all workspace versions are known)
  exportWorkspaceSummaryVariables(
    provider,
    runSettings.isMonorepoMode,
    affectedWorkspaces[0]?.config.name,
    releaseEntries.map((entry, i) => ({
      name: entry.name,
      nextVersion: entry.nextVersion,
      tagName: entry.tagName,
      path: affectedWorkspaces[i]!.path,
    })),
    affectedWorkspaces.map((ws) => ws.config.name ?? "root"),
  );

  // ═══════════════════════════════════════════════════════════════════
  // Phase 2: Global commit + proposal
  // ═══════════════════════════════════════════════════════════════════

  // Set releases pattern context (all workspaces)
  patternContext = addReleasesPatternContext(patternContext, releaseEntries);

  // Get first workspace version for backward compat in global hooks
  const firstWsVersionData = workspaceVersionDataMap.values().next().value;

  // preCommit hook (global, root config)
  logger.debugStepStart("Starting: Export pre commit variables");
  await exportPreCommitVariables(provider, allChangesData, patternContext);
  logger.debugStepFinish("Finished: Export pre commit variables");

  ({ runSettings, patternContext } = await executeHookWithOverride(
    provider,
    "preCommit",
    runSettings.config.commandHooks,
    runSettings,
    patternContext,
    {
      nextVersion: firstWsVersionData?.nextVersion,
      currentVersion: firstWsVersionData?.currentVersion,
    },
  ));

  // Commit all changes in one commit
  logger.stepStart("Starting: Commit changes");
  const commitResult = await commitChangesToBranch(
    provider,
    runSettings.inputs,
    runSettings.config,
    {
      baseTreeHash: triggerContext.latestTriggerCommit.treeHash,
      changesToCommit: allChangesData,
      targetBranchName: workingBranchResult.name,
      force: true,
    },
    patternContext,
  );
  logger.stepFinish("Finished: Commit changes");

  // postCommit hook
  logger.debugStepStart("Starting: Export post commit variables");
  await exportPostCommitVariables(provider, commitResult.hash, patternContext);
  logger.debugStepFinish("Finished: Export post commit variables");

  ({ runSettings, patternContext } = await executeHookWithOverride(
    provider,
    "postCommit",
    runSettings.config.commandHooks,
    runSettings,
    patternContext,
    {
      nextVersion: firstWsVersionData?.nextVersion,
      currentVersion: firstWsVersionData?.currentVersion,
    },
  ));

  // ═══════════════════════════════════════════════════════════════════
  // Proposal management (single proposal for all workspaces)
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
    runSettings.config,
    patternContext,
  );
  logger.stepFinish("Finished: Create or update proposal");

  if (runSettings.config.review.labels.onCreate) {
    logger.stepStart("Starting: Add labels to proposal");
    await addLabelsToProposalOnCreate(
      provider,
      proposal.id,
      runSettings.config.review.labels.onCreate,
    );
    logger.stepFinish("Finished: Add labels to proposal");
  }

  if (runSettings.config.review.assignees) {
    logger.stepStart("Starting: Add assignees to proposal");
    await addAssigneesToProposal(
      provider,
      proposal.id,
      runSettings.config.review.assignees,
    );
    logger.stepFinish("Finished: Add assignees to proposal");
  }

  if (runSettings.config.review.reviewers) {
    logger.stepStart("Starting: Add reviewers to proposal");
    await addReviewersToProposal(
      provider,
      proposal.id,
      runSettings.config.review.reviewers,
    );
    logger.stepFinish("Finished: Add reviewers to proposal");
  }

  // postProposal hook (global, root config)
  logger.debugStepStart("Starting: Export post proposal variables");
  await exportPostProposalVariables(
    provider,
    proposal.id,
    undefined,
    patternContext,
  );
  logger.debugStepFinish("Finished: Export post proposal variables");

  ({ runSettings, patternContext } = await executeHookWithOverride(
    provider,
    "postProposal",
    runSettings.config.commandHooks,
    runSettings,
    patternContext,
    {
      nextVersion: firstWsVersionData?.nextVersion,
      currentVersion: firstWsVersionData?.currentVersion,
    },
  ));

  return runSettings;
}
