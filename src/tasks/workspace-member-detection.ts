import type { Commit } from "conventional-commits-parser";
import type { WorkspaceMemberWithRawCommits } from "./commit.ts";
import { resolveManualReleaseAsVersion } from "./calculate-next-version/calculate-version.ts";
import { taskLogger } from "./logger.ts";

export type AffectedWorkspaceMember = WorkspaceMemberWithRawCommits;

/**
 * Filters workspace members down to those affected since their stop hash:
 * members with new commits, or members targeted by a valid
 * Release-As footer on the trigger commit.
 */
export function detectAffectedWorkspaceMembers(
  membersWithCommits: WorkspaceMemberWithRawCommits[],
  triggerCommit: Commit,
  isMultiMember: boolean,
): AffectedWorkspaceMember[] {
  return membersWithCommits.filter((member) => {
    const prefix = isMultiMember ? `[${member.resolvedConfig.name}] ` : "";

    if (member.rawCommits.length > 0) {
      taskLogger.info(
        `${prefix}${member.rawCommits.length} commit(s) detected - affected`,
      );
      return true;
    }

    if (
      resolveManualReleaseAsVersion(
        triggerCommit,
        member.resolvedConfig,
        isMultiMember,
      )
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
