import type { WorkingBranchResult } from "../tasks/branch.ts";
import {
  calculateNextVersion,
  compareNextVersionToCurrentVersion,
} from "../tasks/calculate-next-version/calculate-version.ts";
import { getCurrentVersion } from "../tasks/calculate-next-version/previous-version.ts";
import { format, type SemVer } from "@std/semver";
import { generatePrepareChangelogReleaseContent } from "../tasks/changelog.ts";
import {
  commitChangesToBranch,
  fetchWorkspaceMembersRawCommits,
  parseAndFilterCommits,
  prepareChangesToCommit,
} from "../tasks/commit.ts";
import {
  exportPostCalculateVersionVariables,
  exportPostCommitVariables,
  exportPostProposalVariables,
  exportPostReleaseVariables,
  exportPreCalculateVersionVariables,
  exportPreCommitVariables,
  exportPreReleaseVariables,
  exportPreTagVariables,
  exportWorkspaceSummaryVariables,
} from "../tasks/export-variables.ts";
import { logger } from "../tasks/logger.ts";
import {
  addChangelogPatternContext,
  addCurrentVersionPatternContext,
  addNextVersionPatternContext,
  addReleasesPatternContext,
  addTagPatternContext,
  type ReleaseContextEntry,
  type StringPatternContext,
} from "../tasks/string-templates-and-patterns/pattern-context.ts";
import type {
  OperationRunSettings,
  OperationTriggerContext,
} from "../types/operation-context.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import type { ProviderProposal } from "../types/providers/proposal.ts";
import { evaluateAutoReleaseFlowTriggerStrategy } from "../tasks/auto-trigger-strategy.ts";
import { createTag } from "../tasks/tag.ts";
import { attachReleaseAssets, createRelease } from "../tasks/release.ts";
import type { ProviderRelease } from "../types/providers/release.ts";
import { executeHookWithOverride } from "./hook-runner.ts";
import {
  type AffectedWorkspaceMember,
  detectAffectedWorkspaceMembers,
} from "../tasks/workspace-member-detection.ts";
import { SafeExit } from "../errors/safe-exit.ts";
import { invariant } from "../utils/invariant.ts";

interface AutoWorkflowOptions {
  workingBranchResult: WorkingBranchResult;
  associatedProposalForCommit: ProviderProposal | undefined;
  associatedProposalFromBranch: ProviderProposal | undefined;
  triggerContext: OperationTriggerContext;
  patternContext: StringPatternContext;
}

/** Per-member result accumulated during Phase 1 */
interface MemberReleaseData {
  member: AffectedWorkspaceMember;
  nextVersion: SemVer;
  currentVersion: SemVer | undefined;
  tagName: string;
  patternContext: StringPatternContext;
}

export async function executeAutoReleaseFlow(
  provider: PlatformProvider,
  currentRunSettings: OperationRunSettings,
  opts: AutoWorkflowOptions,
) {
  const {
    // workingBranchResult,
    // associatedProposalForCommit,
    // associatedProposalFromBranch,
    triggerContext,
    patternContext: initialPatternContext,
  } = opts;

  let patternContext = initialPatternContext;

  /**
   * Auto release flow run settings.
   */
  let runSettings: OperationRunSettings = currentRunSettings;

  // ═══════════════════════════════════════════════════════════════════
  // Phase 1: Per-member version/changelog/files
  // ═══════════════════════════════════════════════════════════════════

  logger.title("Auto release flow (prepare): Creating commit...");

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
    return runSettings;
  }

  logger.stepFinish(
    `Finished: Detect affected workspace members (${affectedMembers.length})`,
  );

  const releaseEntries: ReleaseContextEntry[] = [];
  const allChangesData = new Map<string, string | null>();
  const memberReleaseDataList: MemberReleaseData[] = [];

  for (const member of affectedMembers) {
    const resolvedConfig = member.resolvedConfig;
    let memberLabel = "";

    if (runSettings.isMultiMember) {
      invariant(
        resolvedConfig.name,
        "Workspace member name is required in multi-member mode",
      );
      memberLabel = `[${resolvedConfig.name}] `;
      logger.subHeading(`Workspace member: ${resolvedConfig.name}`);
      provider.setEnv("ZR_NAME", resolvedConfig.name);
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
      patternContext,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Export pre calculate version variables`,
    );

    ({ runSettings, patternContext } = await executeHookWithOverride(
      provider,
      "preCalculateVersion",
      resolvedConfig.commandHooks,
      runSettings,
      patternContext,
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
    let memberPatternContext = patternContext;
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

    // Collect release entry for later aggregation
    const tagName = memberPatternContext.tagName as string;
    releaseEntries.push({
      name: resolvedConfig.name ?? "root",
      title: resolvedConfig.title,
      nextVersion: format(nextVersion),
      tagName,
    });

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

    // Evaluate auto trigger strategy
    logger.stepStart(
      `${memberLabel}Starting: Evaluate auto release flow trigger strategy`,
    );
    evaluateAutoReleaseFlowTriggerStrategy(
      resolvedCommits,
      resolvedConfig,
    );
    logger.stepFinish(
      `${memberLabel}Finished: Evaluate auto release flow trigger strategy`,
    );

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

    // Store per-member data for Phase 3
    memberReleaseDataList.push({
      member,
      nextVersion,
      currentVersion,
      tagName,
      patternContext: memberPatternContext,
    });

    // Update shared pattern context for the next member iteration
    patternContext = memberPatternContext;
  }

  // Export workspace summary variables (after all member versions are known)
  exportWorkspaceSummaryVariables(
    provider,
    runSettings.isMultiMember,
    affectedMembers[0]?.resolvedConfig.name,
    releaseEntries.map((entry, i) => ({
      name: entry.name,
      nextVersion: entry.nextVersion,
      tagName: entry.tagName,
      relativePath: affectedMembers[i]!.relativePath,
    })),
    affectedMembers.map((member) => member.resolvedConfig.name ?? "root"),
  );

  // ═══════════════════════════════════════════════════════════════════
  // Phase 2: Global commit
  // ═══════════════════════════════════════════════════════════════════

  // Set releases pattern context (all workspace members)
  patternContext = addReleasesPatternContext(patternContext, releaseEntries);

  // preCommit hook (global, root config)
  logger.debugStepStart("Starting: Export pre commit variables");
  await exportPreCommitVariables(provider, allChangesData, patternContext);
  logger.debugStepFinish("Finished: Export pre commit variables");

  ({ runSettings, patternContext } = await executeHookWithOverride(
    provider,
    "preCommit",
    runSettings.rootConfig.commandHooks,
    runSettings,
    patternContext,
    {
      nextVersion: memberReleaseDataList[0]?.nextVersion,
      currentVersion: memberReleaseDataList[0]?.currentVersion,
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
      targetBranchName: runSettings.inputs.triggerBranchName,
      force: false,
    },
    patternContext,
  );
  logger.stepFinish("Finished: Commit changes");

  // postCommit hook
  logger.debugStepStart("Starting: Export post commit variables");
  await exportPostCommitVariables(provider, commitResult.hash, patternContext);
  logger.debugStepFinish("Finished: Export post commit variables");

  // In auto release flow, postProposal is merged with postCommit
  logger.debugStepStart(
    "Starting: Export post proposal variables (auto release flow)",
  );
  await exportPostProposalVariables(
    provider,
    undefined,
    {
      rootConfig: runSettings.rootConfig,
    },
    patternContext,
  );
  logger.debugStepFinish(
    "Finished: Export post proposal variables (auto release flow)",
  );

  ({ runSettings, patternContext } = await executeHookWithOverride(
    provider,
    "postCommit",
    runSettings.rootConfig.commandHooks,
    runSettings,
    patternContext,
    {
      nextVersion: memberReleaseDataList[0]?.nextVersion,
      currentVersion: memberReleaseDataList[0]?.currentVersion,
    },
  ));

  // ═══════════════════════════════════════════════════════════════════
  // Phase 3: Per-member tags and releases
  // ═══════════════════════════════════════════════════════════════════

  if (runSettings.rootConfig.tag.createTag) {
    logger.title(
      "Auto release flow (publish): Creating tag and release...",
    );

    for (const memberData of memberReleaseDataList) {
      const resolvedConfig = memberData.member.resolvedConfig;
      let memberLabel = "";

      if (runSettings.isMultiMember) {
        invariant(
          resolvedConfig.name,
          "Workspace member name is required in multi-member mode",
        );
        memberLabel = `[${resolvedConfig.name}] `;
      }
      let memberPatternContext = memberData.patternContext;

      // Re-apply releases context to each member's pattern context
      memberPatternContext = addReleasesPatternContext(
        memberPatternContext,
        releaseEntries,
      );

      if (runSettings.isMultiMember) {
        invariant(
          resolvedConfig.name,
          "Workspace member name is required in multi-member mode",
        );
        logger.subHeading(`Workspace member: ${resolvedConfig.name}`);
        provider.setEnv("ZR_NAME", resolvedConfig.name);
      }

      // preTag hook
      logger.debugStepStart(
        `${memberLabel}Starting: Export pre tag variables`,
      );
      await exportPreTagVariables(
        provider,
        memberData.nextVersion,
        memberPatternContext,
      );
      logger.debugStepFinish(
        `${memberLabel}Finished: Export pre tag variables`,
      );

      ({ runSettings, patternContext: memberPatternContext } =
        await executeHookWithOverride(
          provider,
          "preTag",
          resolvedConfig.commandHooks,
          runSettings,
          memberPatternContext,
          {
            nextVersion: memberData.nextVersion,
            currentVersion: memberData.currentVersion,
          },
        ));

      // Create tag
      logger.stepStart(`${memberLabel}Starting: Create tag`);
      const createdTag = await createTag(
        provider,
        commitResult.hash,
        runSettings.inputs,
        resolvedConfig,
        memberPatternContext,
      );
      logger.stepFinish(`${memberLabel}Finished: Create tag`);

      // preRelease hook
      logger.debugStepStart(
        `${memberLabel}Starting: Export pre release variables`,
      );
      await exportPreReleaseVariables(
        provider,
        createdTag.hash,
        memberPatternContext,
      );
      logger.debugStepFinish(
        `${memberLabel}Finished: Export pre release variables`,
      );

      ({ runSettings, patternContext: memberPatternContext } =
        await executeHookWithOverride(
          provider,
          "preRelease",
          resolvedConfig.commandHooks,
          runSettings,
          memberPatternContext,
          {
            nextVersion: memberData.nextVersion,
            currentVersion: memberData.currentVersion,
          },
        ));

      // Create release and attach assets
      logger.stepStart(`${memberLabel}Starting: Create release`);
      let createdReleaseNote: ProviderRelease | undefined;
      if (resolvedConfig.release.createRelease) {
        createdReleaseNote = await createRelease(
          provider,
          runSettings.inputs,
          resolvedConfig,
          memberPatternContext,
        );
        logger.stepFinish(`${memberLabel}Finished: Create release`);
      } else {
        logger.stepSkip(
          `${memberLabel}Skipped: Create release (config create release is false)`,
        );
      }

      logger.stepStart(`${memberLabel}Starting: Attach release assets`);
      if (createdReleaseNote?.id && resolvedConfig.release.assets) {
        await attachReleaseAssets(
          provider,
          createdReleaseNote.id,
          resolvedConfig.release.assets,
        );
        logger.stepFinish(`${memberLabel}Finished: Attach release assets`);
      } else {
        logger.stepSkip(
          `${memberLabel}Skipped: Attach release assets (no assets to attach or config create release is false)`,
        );
      }

      // postRelease hook
      logger.debugStepStart(
        `${memberLabel}Starting: Export post release variables`,
      );
      await exportPostReleaseVariables(
        provider,
        memberPatternContext,
        createdReleaseNote?.id,
        createdReleaseNote?.uploadUrl,
      );
      logger.debugStepFinish(
        `${memberLabel}Finished: Export post release variables`,
      );

      ({ runSettings, patternContext: memberPatternContext } =
        await executeHookWithOverride(
          provider,
          "postRelease",
          resolvedConfig.commandHooks,
          runSettings,
          memberPatternContext,
          {
            nextVersion: memberData.nextVersion,
            currentVersion: memberData.currentVersion,
          },
        ));

      // Preserve pattern context for next iteration
      patternContext = memberPatternContext;
    }
  } else {
    logger.title(
      "Auto release flow (publish): Skip create tag and release (disabled in config)",
    );
  }

  return runSettings;
}
