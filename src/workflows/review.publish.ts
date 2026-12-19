import { generatePublishChangelogReleaseContent } from "../tasks/changelog.ts";
import {
  exportCurrentMemberVariables,
  exportPostReleaseVariables,
  exportPreReleaseVariables,
  exportPreTagVariables,
  exportWorkspaceSummaryVariables,
  restoreGlobalMemberVariables,
} from "../tasks/export-variables.ts";
import { updateProposalLabelsOnMerge } from "../tasks/label.ts";
import { logger } from "../tasks/logger.ts";
import {
  extractChangelogFromProposal,
  findWorkspaceMemberChangelogFromProposal,
} from "../tasks/proposal.ts";
import { attachReleaseAssets, createRelease } from "../tasks/release.ts";
import {
  addChangelogPatternContext,
  addNextVersionPatternContext,
  addReleasesPatternContext,
  addTagPatternContext,
  type ReleaseContextEntry,
  restoreGlobalPatternContext,
  setMemberPatternContext,
  type StringPatternContext,
} from "../tasks/string-templates-and-patterns/pattern-context.ts";
import { createTag } from "../tasks/tag.ts";
import {
  getPrimaryVersionFile,
  getVersionSemVerFromVersionFile,
} from "../tasks/version-files/version-file.ts";
import { format } from "@std/semver";
import type {
  OperationRunSettings,
  WorkflowResult,
} from "../types/operation-context.ts";
import type { ResolvedWorkspaceMember } from "../types/workspace-member.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import type { ProviderProposal } from "../types/providers/proposal.ts";
import type { ProviderRelease } from "../types/providers/release.ts";
import { invariant } from "../utils/invariant.ts";
import { executeHookWithOverride } from "./hook-runner.ts";

export async function executeReviewPublishPhase(
  provider: PlatformProvider,
  currentRunSettings: OperationRunSettings,
  associatedProposalForCommit: ProviderProposal,
  basePatternContext: StringPatternContext,
): Promise<WorkflowResult> {
  /**
   * Publish phase run settings.
   */
  let runSettings: OperationRunSettings = currentRunSettings;

  // ═══════════════════════════════════════════════════════════════════
  // Phase 1: Per-member version extraction and pattern context
  // ═══════════════════════════════════════════════════════════════════

  // Extract changelog from proposal
  logger.stepStart("Starting: Extract changelog from proposal");
  const proposalChangelogs = extractChangelogFromProposal(
    associatedProposalForCommit,
  );
  logger.stepFinish("Finished: Extract changelog from proposal");

  const releaseEntries: ReleaseContextEntry[] = [];
  const workspaceMembers = runSettings.workspaceMembers;

  interface MemberPublishData {
    member: ResolvedWorkspaceMember;
    patternContext: StringPatternContext;
    nextVersionStr: string;
  }

  const memberPublishDataList: MemberPublishData[] = [];

  for (const member of workspaceMembers) {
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
    }

    // Get version from version file
    logger.stepStart(
      `${memberLabel}Starting: Extract next version from primary version file`,
    );
    const primaryVersionFile = getPrimaryVersionFile(
      resolvedConfig.versionFiles,
    );
    const nextVersion = await getVersionSemVerFromVersionFile(
      primaryVersionFile,
      runSettings.inputs.sourceMode,
      provider,
      runSettings.inputs.workspacePath,
      runSettings.inputs.triggerCommitHash,
      member.relativePath,
    );
    if (!nextVersion) {
      throw new Error(
        `${memberLabel}Failed to extract next version from primary version file`,
      );
    }
    logger.stepFinish(
      `${memberLabel}Finished: Extract next version from primary version file`,
    );

    // Build per-member pattern context
    logger.debugStepStart(
      `${memberLabel}Starting: Create fixed next version and tag string pattern context`,
    );
    memberPatternContext = addNextVersionPatternContext(
      memberPatternContext,
      nextVersion,
    );
    memberPatternContext = await addTagPatternContext(
      memberPatternContext,
      resolvedConfig.tag.nameTemplate,
    );

    const tagName = memberPatternContext.tagName as string;
    releaseEntries.push({
      name: resolvedConfig.name ?? "root",
      title: resolvedConfig.title,
      nextVersion: format(nextVersion),
      tagName,
    });

    logger.debugStepFinish(
      `${memberLabel}Finished: Create fixed next version and tag string pattern context`,
    );

    // Lookup extracted changelog for this workspace member
    const memberChangelog = findWorkspaceMemberChangelogFromProposal(
      proposalChangelogs,
      tagName,
      resolvedConfig.tag,
    );

    // Build per-member changelog
    const changelogReleaseResult = await generatePublishChangelogReleaseContent(
      provider,
      memberChangelog ?? "",
      runSettings.inputs,
      resolvedConfig,
      memberPatternContext,
    );

    logger.debugStepStart(
      `${memberLabel}Starting: Create dynamic changelog string pattern context`,
    );
    memberPatternContext = addChangelogPatternContext(
      memberPatternContext,
      changelogReleaseResult?.release,
      changelogReleaseResult?.releaseBody,
      changelogReleaseResult?.releaseAlt,
      changelogReleaseResult?.releaseBodyAlt,
    );
    logger.debugStepFinish(
      `${memberLabel}Finished: Create dynamic changelog string pattern context`,
    );

    memberPublishDataList.push({
      member,
      patternContext: memberPatternContext,
      nextVersionStr: format(nextVersion),
    });
  }

  // Export workspace summary variables (after all member versions are extracted)
  exportWorkspaceSummaryVariables(
    provider,
    runSettings.isMultiMember,
    releaseEntries.map((entry, i) => ({
      name: entry.name,
      nextVersion: entry.nextVersion,
      tagName: entry.tagName,
      relativePath: workspaceMembers[i]!.relativePath,
    })),
    workspaceMembers.map((member) => member.resolvedConfig.name ?? "root"),
  );

  let globalPatternContext = addReleasesPatternContext(
    memberPublishDataList.at(-1)?.patternContext ?? basePatternContext,
    releaseEntries,
  );
  if (runSettings.isMultiMember) {
    globalPatternContext = restoreGlobalPatternContext(
      globalPatternContext,
      runSettings.rootConfig,
    );
  }

  // ═══════════════════════════════════════════════════════════════════
  // Phase 2: Per-member tags and releases
  // ═══════════════════════════════════════════════════════════════════

  if (runSettings.rootConfig.tag.createTag) {
    logger.heading(
      "Review release flow (publish): Creating tag and release...",
    );

    let lastPublishMemberPatternContext: StringPatternContext | undefined;

    for (const memberData of memberPublishDataList) {
      const { resolvedConfig, relativePath } = memberData.member;
      let memberLabel = "";

      if (runSettings.isMultiMember) {
        invariant(
          resolvedConfig.name,
          "Workspace member name is required in multi-member mode",
        );
        memberLabel = `[${resolvedConfig.name}] `;
        logger.subHeading(`Workspace member: ${resolvedConfig.name}`);
        exportCurrentMemberVariables(provider, memberData.member);
      }

      // Apply releases context
      let memberPatternContext = addReleasesPatternContext(
        memberData.patternContext,
        releaseEntries,
      );

      // preTag hook
      logger.debugStepStart(
        `${memberLabel}Starting: Export pre tag variables`,
      );
      // Parse version back for the hook
      const nextVersion = await getVersionSemVerFromVersionFile(
        getPrimaryVersionFile(resolvedConfig.versionFiles),
        runSettings.inputs.sourceMode,
        provider,
        runSettings.inputs.workspacePath,
        runSettings.inputs.triggerCommitHash,
        relativePath,
      );
      await exportPreTagVariables(
        provider,
        nextVersion!,
        memberPatternContext,
        associatedProposalForCommit.id,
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
          { nextVersion: nextVersion! },
        ));

      // Create tag
      logger.stepStart(`${memberLabel}Starting: Create tag`);
      const createdTag = await createTag(
        provider,
        runSettings.inputs.triggerCommitHash,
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
          { nextVersion: nextVersion! },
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
          `${memberLabel}Skipped: Create release (config create release note is false)`,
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
          `${memberLabel}Skipped: Attach release assets (no assets to attach or config create release note is false)`,
        );
      }

      // Label management (only once for grouped proposals)
      if (memberPublishDataList.indexOf(memberData) === 0) {
        logger.stepStart("Starting: Update merged proposal labels");
        await updateProposalLabelsOnMerge(
          provider,
          associatedProposalForCommit.id,
          runSettings.rootConfig.review.labels.onMerge?.add,
          runSettings.rootConfig.review.labels.onMerge?.remove,
        );
        logger.stepFinish("Finished: Update merged proposal labels");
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
          { nextVersion: nextVersion! },
        ));

      lastPublishMemberPatternContext = memberPatternContext;
    }

    if (runSettings.isMultiMember) {
      restoreGlobalMemberVariables(provider, runSettings.rootConfig);
    }

    if (lastPublishMemberPatternContext) {
      globalPatternContext = runSettings.isMultiMember
        ? restoreGlobalPatternContext(
          lastPublishMemberPatternContext,
          runSettings.rootConfig,
        )
        : lastPublishMemberPatternContext;
    }
  } else {
    logger.heading(
      "Review release flow (publish): Skip create tag and release (disabled in config)",
    );
  }

  return { runSettings, patternContext: globalPatternContext };
}
