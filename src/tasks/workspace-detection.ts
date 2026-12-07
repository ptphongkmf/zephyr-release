import type { Commit } from "conventional-commits-parser";
import type { WorkspaceWithRawCommits } from "./commit.ts";
import { resolveManualReleaseAsVersion } from "./calculate-next-version/calculate-version.ts";
import { taskLogger } from "./logger.ts";

export type AffectedWorkspace = WorkspaceWithRawCommits;

/**
 * Filters workspaces down to those affected since their stop hash:
 * workspaces with new commits, or workspaces targeted by a valid
 * Release-As footer on the trigger commit.
 */
export function detectAffectedWorkspaces(
  workspacesWithCommits: WorkspaceWithRawCommits[],
  triggerCommit: Commit,
  isMonorepoMode: boolean,
): AffectedWorkspace[] {
  return workspacesWithCommits.filter((ws) => {
    const prefix = isMonorepoMode ? `Workspace "${ws.config.name}": ` : "";

    if (ws.rawCommits.length > 0) {
      taskLogger.info(
        `${prefix}${ws.rawCommits.length} commit(s) detected - affected`,
      );
      return true;
    }

    if (
      resolveManualReleaseAsVersion(triggerCommit, ws.config, isMonorepoMode)
    ) {
      taskLogger.info(
        `${prefix}0 commit(s), triggered by Release-As - affected`,
      );
      return true;
    }

    taskLogger.info(`${prefix}no new commits - skipping`);
    return false;
  });
}
