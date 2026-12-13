import { deepMerge } from "@std/collections";
import * as v from "@valibot/valibot";
import type { RootConfigOutput } from "../schemas/configs/root-config.ts";
import {
  type ResolvedConfig,
  ResolvedConfigSchema,
} from "../schemas/configs/resolved-config.ts";
import type { WorkspaceMemberConfigOutput } from "../schemas/configs/workspace-member-config.ts";
import type { ResolvedWorkspaceMember } from "../types/workspace-member.ts";
import { formatValibotIssues } from "../utils/formatters/valibot.ts";
import {
  MULTI_MEMBER_CONFIG_DEFAULTS,
  SINGLE_MEMBER_CONFIG_DEFAULTS,
} from "../constants/defaults/config.ts";

export interface ResolveWorkspaceMembersResult {
  isMultiMember: boolean;
  workspaceMembers: ResolvedWorkspaceMember[];
}

type MemberOverrides = Partial<WorkspaceMemberConfigOutput>;
type RootBaseConfig = Omit<RootConfigOutput, "workspaceMembers">;
type ModeDefaults =
  | typeof SINGLE_MEMBER_CONFIG_DEFAULTS
  | typeof MULTI_MEMBER_CONFIG_DEFAULTS;

/**
 * Resolves workspace member configs by merging mode defaults < root config < member overrides,
 * then validating through ResolvedConfigSchema. Single-member mode is treated as one member
 * at "." with empty overrides so both modes share the same pipeline.
 */
export function resolveWorkspaceMembers(
  rootConfig: RootConfigOutput,
): ResolveWorkspaceMembersResult {
  const { workspaceMembers: workspaceMemberEntries, ...rootWithoutMembers } =
    rootConfig;
  const isMultiMember = workspaceMemberEntries !== undefined;

  const defaults: ModeDefaults = isMultiMember
    ? MULTI_MEMBER_CONFIG_DEFAULTS
    : SINGLE_MEMBER_CONFIG_DEFAULTS;

  // Strip `workspaceMembers` always (forbidden by ResolvedConfigSchema's strictObject).
  // In multi-member mode, also strip root `versionFiles` defensively so members
  // can never inherit root version files.
  const { versionFiles: _rootVersionFiles, ...multiMemberRootBase } =
    rootWithoutMembers;
  const rootBase: RootBaseConfig = isMultiMember
    ? multiMemberRootBase
    : rootWithoutMembers;

  const members: [relativePath: string, overrides: MemberOverrides][] =
    isMultiMember ? Object.entries(workspaceMemberEntries) : [[".", {}]];

  const workspaceMembers = members.map(([relativePath, overrides]) => ({
    relativePath,
    resolvedConfig: resolveWorkspaceMemberConfig(
      rootBase,
      overrides,
      defaults,
      relativePath,
    ),
  }));

  return { isMultiMember, workspaceMembers };
}

/**
 * Deep-merge mode defaults < root config < workspace member overrides, then validate
 * through ResolvedConfigSchema (which preserves member-only fields like `title`
 * and `review.member*Template` and applies `title` fallback).
 *
 * @throws if the merged config fails Valibot validation
 */
function resolveWorkspaceMemberConfig(
  rootBase: RootBaseConfig,
  memberOverrides: MemberOverrides,
  defaults: ModeDefaults,
  memberRelativePath: string,
): ResolvedConfig {
  const withDefaults = deepMerge(defaults, rootBase, { arrays: "replace" });
  const merged = structuredClone(
    deepMerge(withDefaults, memberOverrides, { arrays: "replace" }),
  );

  const result = v.safeParse(ResolvedConfigSchema, merged);
  if (!result.success) {
    const label = memberOverrides.name ?? rootBase.name;
    const target = label
      ? `for "${label}" at "${memberRelativePath}"`
      : `at "${memberRelativePath}"`;
    throw new Error(
      `Failed to merge workspace member config ${target}: ` +
        formatValibotIssues(result.issues),
    );
  }

  return result.output;
}
