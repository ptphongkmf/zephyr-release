import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import { logger } from "../tasks/logger.ts";
import type {
  OperationRunSettings,
  WorkflowResult,
} from "../types/operation-context.ts";
import { executeReviewPreparePhase } from "./review.prepare.ts";
import { executeReviewPublishPhase } from "./review.publish.ts";
import type { BootstrapResult } from "./bootstrap.ts";

export async function executeReviewReleaseFlow(
  provider: PlatformProvider,
  currentRunSettings: OperationRunSettings,
  bootstrapData: BootstrapResult,
): Promise<WorkflowResult> {
  /**
   * Review release flow run settings.
   */
  let runSettings: OperationRunSettings = currentRunSettings;
  let patternContext = bootstrapData.patternContext;

  if (!bootstrapData.associatedProposalForCommit) {
    logger.title(
      "Review release flow (prepare): Creating/Updating release proposal",
    );
    ({ runSettings, patternContext } = await executeReviewPreparePhase(
      provider,
      runSettings,
      bootstrapData,
    ));
  } else if (runSettings.rootConfig.tag.createTag) {
    logger.title(
      "Review release flow (publish): Creating tag and release",
    );
    ({ runSettings, patternContext } = await executeReviewPublishPhase(
      provider,
      runSettings,
      bootstrapData.associatedProposalForCommit,
      bootstrapData.patternContext,
    ));
  } else {
    logger.subHeading(
      "Review release flow (publish): Skip create tag and release (disabled in config)",
    );
  }

  return { runSettings, patternContext };
}
