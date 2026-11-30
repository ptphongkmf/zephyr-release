import { deepMerge } from "@std/collections";
import * as v from "@valibot/valibot";
import type { ConfigOutput } from "../schemas/configs/config.ts";
import {
  type ResolvedConfig,
  ResolvedConfigSchema,
} from "../schemas/configs/resolved-config.ts";
import type { WorkspaceMemberConfigOutput } from "../schemas/configs/workspace-member-config.ts";
import type { ResolvedWorkspace } from "../types/workspace-context.ts";
import { formatValibotIssues } from "../utils/formatters/valibot.ts";
import {
  MONOREPO_CONFIG_DEFAULTS,
  SINGLE_REPO_CONFIG_DEFAULTS,
} from "../constants/defaults/config.ts";

export interface ResolveWorkspacesResult {
  isMonorepoMode: boolean;
  workspaces: ResolvedWorkspace[];
}

type MemberOverrides = Partial<WorkspaceMemberConfigOutput>;
type RootBaseConfig = Omit<ConfigOutput, "workspace">;
type ModeDefaults =
  | typeof SINGLE_REPO_CONFIG_DEFAULTS
  | typeof MONOREPO_CONFIG_DEFAULTS;

/**
 * Resolves workspace configs by merging mode defaults < root config < member overrides,
 * then validating through ResolvedConfigSchema. Single-repo is treated as one workspace
 * at "." with empty overrides so both modes share the same pipeline.
 */
export function resolveWorkspaces(
  rootConfig: ConfigOutput,
): ResolveWorkspacesResult {
  const { workspace: workspaceEntries, ...rootWithoutWorkspace } = rootConfig;
  const isMonorepoMode = workspaceEntries !== undefined;

  const defaults: ModeDefaults = isMonorepoMode
    ? MONOREPO_CONFIG_DEFAULTS
    : SINGLE_REPO_CONFIG_DEFAULTS;

  // Strip `workspace` always (forbidden by ResolvedConfigSchema's strictObject).
  // In monorepo mode, also strip root `versionFiles` defensively so members
  // can never inherit root version files.
  const { versionFiles: _rootVersionFiles, ...monorepoRootBase } =
    rootWithoutWorkspace;
  const rootBase: RootBaseConfig = isMonorepoMode
    ? monorepoRootBase
    : rootWithoutWorkspace;

  const members: [path: string, overrides: MemberOverrides][] = isMonorepoMode
    ? Object.entries(workspaceEntries)
    : [[".", {}]];

  const workspaces = members.map(([path, overrides]) => ({
    path,
    config: resolveWorkspaceConfig(rootBase, overrides, defaults, path),
  }));

  return { isMonorepoMode, workspaces };
}

/**
 * Deep-merge mode defaults < root config < workspace member overrides, then validate
 * through ResolvedConfigSchema (which preserves workspace-only fields like `title`
 * and `review.member*Template` and applies `title` fallback).
 *
 * @throws if the merged config fails Valibot validation
 */
function resolveWorkspaceConfig(
  root: RootBaseConfig,
  member: MemberOverrides,
  defaults: ModeDefaults,
  workspacePath: string,
): ResolvedConfig {
  const withDefaults = deepMerge(defaults, root, { arrays: "replace" });
  const merged = structuredClone(
    deepMerge(withDefaults, member, { arrays: "replace" }),
  );

  const result = v.safeParse(ResolvedConfigSchema, merged);
  if (!result.success) {
    const label = member.name ?? root.name;
    const target = label
      ? `for "${label}" at "${workspacePath}"`
      : `at "${workspacePath}"`;
    throw new Error(
      `Failed to merge workspace config ${target}: ` +
        formatValibotIssues(result.issues),
    );
  }

  return result.output;
}
