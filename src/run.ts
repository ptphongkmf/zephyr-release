import type { PlatformProvider } from "./types/providers/platform-provider.ts";
import { logger } from "./tasks/logger.ts";
import { getInputs } from "./tasks/inputs.ts";
import { loadRootConfig } from "./tasks/configs/root-config.ts";
import { runCommands } from "./tasks/command.ts";
import {
  exportBaseOperationVariables,
  exportFinalOperationVariables,
  restoreGlobalMemberVariables,
} from "./tasks/export-variables.ts";
import type { StringPatternContext } from "./types/string-patterns.ts";
import { initOperationRuntime } from "./tasks/operation.ts";
import { executeReviewReleaseFlow } from "./workflows/review.ts";
import type { OperationRunSettings } from "./types/operation-context.ts";
import { executeAutoReleaseFlow } from "./workflows/auto.ts";
import { SafeExit } from "./errors/safe-exit.ts";
import {
  bootstrapOperation,
  type BootstrapResult,
} from "./workflows/bootstrap.ts";
import { executeHookWithOverride } from "./workflows/hook-runner.ts";
import { resolveWorkspaceMembers } from "./tasks/workspace-member-resolver.ts";


export async function run(provider: PlatformProvider) {
  logger.stepStart("Starting: Get operation inputs");
  const inputsResult = getInputs(provider);
  logger.stepFinish("Finished: Get operation inputs");

  logger.stepStart("Starting: Initialize operation runtime");
  initOperationRuntime(provider, inputsResult.inputs);
  logger.stepFinish("Finished: Initialize operation runtime");

  logger.stepStart("Starting: Load root config from file and override");
  const rootConfigResult = await loadRootConfig(
    provider,
    inputsResult.inputs,
  );
  logger.stepFinish("Finished: Load root config from file and override");

  // Resolve workspace members //
  const workspaceMembersResult = resolveWorkspaceMembers(
    rootConfigResult.rootConfig,
  );

  // Init Run Settings //
  let runSettings: OperationRunSettings = {
    rawInputs: inputsResult.rawInputs,
    inputs: inputsResult.inputs,
    rawRootConfig: rootConfigResult.rawRootConfig,
    rootConfig: rootConfigResult.rootConfig,
    isMultiMember: workspaceMembersResult.isMultiMember,
    workspaceMembers: workspaceMembersResult.workspaceMembers,
  };

  let bootstrapData: BootstrapResult | undefined;
  let finalPatternContext: StringPatternContext | undefined;

  try {
    logger.title("Start Bootstrap Operation");
    bootstrapData = await bootstrapOperation(
      provider,
      runSettings.rootConfig,
      runSettings.inputs,
      runSettings.isMultiMember,
    );
    finalPatternContext = bootstrapData.patternContext;

    logger.debugStepStart("Starting: Export base operation variables");
    await exportBaseOperationVariables(provider, {
      triggerContext: bootstrapData.triggerContext,
      workingBranchResult: bootstrapData.workingBranchResult,
      proposalForCommit: bootstrapData.associatedProposalForCommit,
      proposalFromBranch: bootstrapData.associatedProposalFromBranch,
      rawInputs: runSettings.rawInputs,
      inputs: runSettings.inputs,
      rawRootConfig: runSettings.rawRootConfig,
      rootConfig: runSettings.rootConfig,
      isMultiMember: runSettings.isMultiMember,
      patternContext: bootstrapData.patternContext,
    });
    logger.debugStepFinish("Finished: Export base operation variables");

    {
      const hookResult = await executeHookWithOverride(
        provider,
        "preRun",
        runSettings.rootConfig.commandHooks,
        runSettings,
        bootstrapData.patternContext,
      );
      runSettings = hookResult.runSettings;
      bootstrapData = {
        ...bootstrapData,
        patternContext: hookResult.patternContext,
      };
      finalPatternContext = hookResult.patternContext;
    }

    // Main operation workflow //
    switch (runSettings.rootConfig.releaseFlow) {
      case "review":
        ({ runSettings, patternContext: finalPatternContext } =
          await executeReviewReleaseFlow(
            provider,
            runSettings,
            bootstrapData,
          ));
        break;
      case "auto":
        ({ runSettings, patternContext: finalPatternContext } =
          await executeAutoReleaseFlow(
            provider,
            runSettings,
            bootstrapData,
          ));
        break;
    }

    await exportFinalOperationVariables(
      provider,
      "success",
      finalPatternContext ?? bootstrapData.patternContext,
    );
  } catch (error) {
    if (runSettings.isMultiMember) {
      restoreGlobalMemberVariables(provider, runSettings.rootConfig);
    }

    if (error instanceof SafeExit) {
      await exportFinalOperationVariables(
        provider,
        "skipped",
        finalPatternContext ?? bootstrapData?.patternContext ?? {},
      );
    } else {
      await exportFinalOperationVariables(
        provider,
        "failure",
        finalPatternContext ?? bootstrapData?.patternContext ?? {},
      );
    }

    throw error;
  } finally {
    logger.stepStart("Starting: Execute base post commands");
    const postResult = await runCommands(
      runSettings.rootConfig.commandHooks,
      "postRun",
    );
    if (postResult.summary) {
      logger.stepFinish(
        `Finished: Execute base post commands. ${postResult.summary}`,
      );
    } else {
      logger.stepSkip("Skipped: Execute base post commands (empty)");
    }
  }
}
