import * as v from "@valibot/valibot";
import {
  BaseConfigSchema,
  versionFilesDesc,
  versionFilesSchema,
} from "./base-config.ts";
import { WorkspaceMemberConfigSchema } from "./workspace-member-config.ts";
import { trimNonEmptyStringSchema } from "../string.ts";

// Exported as constants (instead of inlined strings) so `scripts/gen-json-schema.ts`
// can match each inline `partialCheck` inside `overrideAction` by message without
// pulling the checks out of `v.pipe(...)` (which loses contextual type inference)
// or relying on fragile `RootConfigSchema.pipe[index]` positions.
export const ROOT_VERSION_FILES_REQUIRED_MSG =
  'Missing required "versionFiles" (required at root when "workspaceMembers" is not configured)';
export const ROOT_VERSION_FILES_FORBIDDEN_MSG =
  '"versionFiles" cannot be set at root when "workspaceMembers" is configured (define it inside each workspace member instead)';

export const RootConfigSchema = v.pipe(
  v.object({
    ...BaseConfigSchema.entries,

    // Overridden to optional here so multi-member configs can declare `versionFiles`
    // inside each `workspaceMembers` entry instead of at the root.
    // The actual logic for `versionFiles` (required in single-member mode, omitted and
    // disallowed at root when `workspaceMembers` is set) is enforced by the partial checks
    // below, and mirrored into JSON Schema via `overrideAction` in
    // `scripts/gen-json-schema.ts`.
    versionFiles: v.pipe(
      v.optional(versionFilesSchema),
      v.metadata({ description: versionFilesDesc }),
    ),

    workspaceMembers: v.pipe(
      v.optional(
        v.pipe(
          v.record(trimNonEmptyStringSchema, WorkspaceMemberConfigSchema),
          v.minEntries(1),
        ),
      ),
      v.metadata({
        description:
          "Workspace members for multi-member mode (monorepo). Each key is the relative path " +
          'from the workspace/repository root to the workspace member directory (e.g., "packages/core").\n' +
          "If omitted, Zephyr Release operates in single-member mode (a standard repository with one project/package/module).",
      }),
    ),
  }),
  v.forward(
    v.partialCheck(
      [["versionFiles"], ["workspaceMembers"]],
      (input) =>
        input.workspaceMembers !== undefined ||
        input.versionFiles !== undefined,
      ROOT_VERSION_FILES_REQUIRED_MSG,
    ),
    ["versionFiles"],
  ),
  v.forward(
    v.partialCheck(
      [["versionFiles"], ["workspaceMembers"]],
      (input) =>
        !(input.workspaceMembers !== undefined &&
          input.versionFiles !== undefined),
      ROOT_VERSION_FILES_FORBIDDEN_MSG,
    ),
    ["versionFiles"],
  ),
  v.metadata({
    title: "Zephyr Release configuration file",
    description:
      "A JSON representation of a Zephyr Release configuration file.",
  }),
);

type _RootConfigInput = v.InferInput<typeof RootConfigSchema>;
export type RootConfigOutput = v.InferOutput<typeof RootConfigSchema>;
