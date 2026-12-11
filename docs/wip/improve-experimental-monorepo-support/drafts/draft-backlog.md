# Draft Backlog: Experimental Monorepo Support

Potential issues spotted during code inspection, kept here as reference notes. Recommendations below use "should" as suggested direction, not a rigid prescription; pick a different fix if a better one comes up when tackling them.

---

## 1. Redundant double `v.optional(...)` on workspace member schemas

- **Where:**
  - `src/schemas/configs/modules/tag-config.ts:146-169` (3 fields: `matchPatterns`, `messageTemplatePath`, `tagger`)
  - `src/schemas/configs/modules/commit-config.ts:108-117` (3 fields: `localChangesToCommit`, `bodyTemplate`, `bodyTemplatePath`)
  - `src/schemas/configs/modules/release-config.ts:213-240` (7 fields: `titleTemplatePath`, `headerTemplate`, `headerTemplatePath`, `bodyTemplatePath`, `footerTemplate`, `footerTemplatePath`, `assets`)
  - `src/schemas/configs/modules/changelog-config.ts:518-640` (24 fields: all `...Path` fields, `fileFooterTemplate`, `releaseBodyOverride`, `releaseFooterTemplate`, and all `...Alt` / `...AltPath` fields except `releaseSectionHeadingTemplateAlt`)
  - Contrast with clean direct reuse in `src/schemas/configs/modules/components/bump-rule-core.ts:52`, `src/schemas/configs/modules/components/bump-rule-extension.ts:70,79`, and `src/schemas/configs/resolved-config.ts:15`
  - Related doc: `docs/wip/improve-experimental-monorepo-support/plans/plan-3-error-merged-config-type.md:37-43`

- **Problem and origin:**
  - All 37 fields above are already optional with no Valibot default on their root schema (`v.pipe(v.optional(...), ...)` has `.type === "optional"` and `default === undefined`).
  - In commit `9a5e62c`, these entries were written as `v.optional(v.unwrap(BaseSchema.entries.field))`. Commit `9efaf1e` removed the `v.unwrap(...)` calls but left the outer `v.optional(...)` wrappers behind.
  - Runtime parsing, inferred TypeScript input/output types, and JSON Schema output are identical with or without the outer `v.optional(...)`. The only side effect is that `v.getMetadata(...)` on the workspace entry returns `{}` because the outer `v.optional(...)` hides the inner `v.pipe(..., v.metadata(...))`.

- **Docs mismatch:**
  - `plan-3-error-merged-config-type.md:41` states that these entries "now reference the base entry directly", which is inaccurate while the outer `v.optional(...)` wrapper remains.

- **What should be done:**
  - Should remove the outer `v.optional(...)` across all 37 entries so they reference `BaseSchema.entries.<field>` directly, matching `bump-rule-core.ts` and `bump-rule-extension.ts`.

---

## 2. Misused `v.optional(v.unwrap(...))` in `CommandHooksWorkspaceMemberSchema` drops array transform

- **Where:**
  - `src/schemas/configs/modules/components/command-hook.ts:216-229` (`CommandHooksWorkspaceMemberSchema`)
  - Related doc: `docs/wip/improve-experimental-monorepo-support/plans/plan-3-error-merged-config-type.md:39-43`

- **Problem and logic detail:**
  - In `@valibot/valibot`, `v.unwrap(schema)` simply returns `schema.wrapped`. It does not peel off one layer of `v.pipe(...)`.
  - Root hook entries are `v.pipe(commandHookCommandsSchema, v.metadata(...))`, where `commandHookCommandsSchema` is `v.pipe(v.optional(v.union([...])), v.transform(...))`. Calling `v.unwrap(CommandHooksSchema.entries.<hook>)` jumps straight to the raw `v.union([CommandSchema, v.pipe(v.array(CommandSchema), v.nonEmpty())])`, stripping the optional wrapper, the array-normalization `v.transform(...)`, and `v.metadata(...)`.
  - At runtime, parsing `{ preTag: "echo hi" }` through `CommandHooksSchema` produces `[{ cmd: "echo hi" }]`, while parsing the same input through `CommandHooksWorkspaceMemberSchema` produces `{ cmd: "echo hi" }`, not an array. This also widens `WorkspaceMemberConfigOutput["commandHooks"]` to allow bare non-array command objects.
  - Monorepo execution does not crash today only because `src/tasks/workspace-resolver.ts:81` re-parses the merged object through `ResolvedConfigSchema`, which uses `CommandHooksSchema` and re-applies the array transform on the second pass.

- **Docs mismatch:**
  - `plan-3-error-merged-config-type.md:39-43` justifies keeping `v.unwrap()` by claiming it strips only the outer metadata pipe and leaves the inner optional+transform schema intact. That description of Valibot's `v.unwrap()` is wrong, and the doc also counts 8 calls in `command-hook.ts` when the file actually has 7.

- **What should be done:**
  - For every hook kept on `CommandHooksWorkspaceMemberSchema`, should drop `v.optional(v.unwrap(...))` and reference `CommandHooksSchema.entries.<hook>` directly. If root and workspace hook descriptions need to differ, share a helper schema instead, keeping Item 3 and Item 4 in mind.

---

## 3. Global-only command hooks (`preRun`, `postRun`) leaked into `CommandHooksWorkspaceMemberSchema`, plus description and doc mismatches

- **Where:**
  - `src/schemas/configs/modules/components/command-hook.ts:84-187, 192-241`
  - `src/schemas/configs/workspace-member-config.ts:116-128`
  - `src/run.ts:78-87, 130-133` (`preRun` and `postRun` execution)
  - `src/workflows/review.prepare.ts:364-467` and `src/workflows/auto.ts:369-418` (`preCommit`, `postCommit`, `postProposal` execution)
  - `src/tasks/workspace-resolver.ts:76-79` (`deepMerge(..., { arrays: "replace" })`)
  - `docs/command-hooks.md:149-181`
  - `docs/config-options.md` and `docs/workspace-config-options.md`

- **Problem and logic mismatch:**
  - At runtime, 5 hooks are global-only and always read `runSettings.config.commandHooks` (root config): `preRun`, `preCommit`, `postCommit`, `postProposal`, and `postRun`. Only the other 5 hooks (`preCalculateVersion`, `postCalculateVersion`, `preTag`, `preRelease`, `postRelease`) run per workspace using `ws.config.commandHooks`.
  - In commit `7a7b2ee` (Plan 1), `preCommit`, `postCommit`, and `postProposal` were removed from `CommandHooksWorkspaceMemberSchema`, and `workspace-member-config.ts:119-127` was updated to state that all 5 global hooks are omitted and strictly root-only. However, `preRun` and `postRun` were left on `CommandHooksWorkspaceMemberSchema` (`command-hook.ts:216, 229`).
  - Because they remain on the schema, the generated JSON Schema still offers `preRun` and `postRun` under `workspace.<path>.commandHooks`, even though configuring them there silently does nothing.
  - Also, `CommandHooksWorkspaceMemberSchema` is only referenced in `workspace-member-config.ts:121`. `ResolvedConfigSchema` uses root `CommandHooksSchema`, and `CommandHookKind` derives from `CommandHooksOutput`, so omitting `preRun` and `postRun` from `CommandHooksWorkspaceMemberSchema` has no downstream type fallout.

- **Schema description gaps and docs mismatches:**
  - Individual hook descriptions in `command-hook.ts:84-187` do not tell users whether a hook runs globally only in monorepo mode or per workspace.
  - During config merge (`workspace-resolver.ts:76-79`), `deepMerge` uses `{ arrays: "replace" }`. If both root and a workspace member define a per-workspace hook (such as `preTag`), the workspace's command list replaces (overrides) the root's list rather than appending to it. Hook descriptions do not currently mention this array-override behavior.
  - `docs/command-hooks.md:176-181` contradicts itself and is incomplete: line 176 says workspace-level definitions for global hooks are "ignored", while the note on lines 180-181 says `pre-commit`, `post-commit`, and `post-proposal` are "strictly invalid" and omits `pre-run` and `post-run`.

- **What should be done:**
  - Should remove `preRun` and `postRun` from `CommandHooksWorkspaceMemberSchema` and add them to the `Omit<CommandHooksOutput, ...>` type check (`"preRun" | "preCommit" | "postCommit" | "postProposal" | "postRun"`).
  - Should update hook descriptions in `command-hook.ts` to clarify monorepo behavior:
    - Global hooks (`preRun`, `preCommit`, `postCommit`, `postProposal`, `postRun`) should state that in monorepo mode they only fire globally (configured at root only).
    - Per-workspace hooks (`preCalculateVersion`, `postCalculateVersion`, `preTag`, `preRelease`, `postRelease`) should state that in monorepo mode they fire per workspace, and explicitly note that defining them in a workspace member config replaces (overrides) the root array rather than merging/appending commands.
    - Check whether any other workspace-overridable array field descriptions could benefit from noting array replacement too, or whether the top-level workspace inheritance note is enough outside `commandHooks`.
  - Should reconcile `docs/command-hooks.md:172-181` so all 5 global hooks are listed consistently and the text matches whether unknown workspace hook keys are stripped/ignored vs rejected.
  - **Reminder:** any schema description updates should also be reflected in `docs/config-options.md` and `docs/workspace-config-options.md`, and the generated JSON schemas should be rebuilt with `deno task gen:json-schema`.

---

## 4. `v.metadata(...)` placed after `v.transform(...)` is dropped by `toJsonSchema` (`typeMode: "input"`)

- **Where:**
  - `scripts/gen-json-schema.ts:41-42` (`typeMode: "input"`)
  - All 10 hooks in `src/schemas/configs/modules/components/command-hook.ts:84-187` (`commandHookCommandsSchema` ends in `v.transform(...)`, and each hook wraps it in `v.pipe(commandHookCommandsSchema, v.metadata(...))`)
  - Other affected fields where `v.metadata(...)` follows `v.transform(...)` in the same pipe:
    - `src/schemas/configs/modules/tag-config.ts:59-79` (`matchPatterns`)
    - `src/schemas/configs/modules/commit-config.ts:10-29` (`localChangesToCommit`)
    - `src/schemas/configs/modules/release-config.ts:153-167` (`assets`)
    - `src/schemas/configs/modules/review-config.ts:146-183` (`assignees`, `reviewers`)
    - `src/schemas/configs/modules/components/review-labels.ts:6-22, 41-58` (`onCreate`, `onMerge.remove`)
    - `src/schemas/configs/modules/components/auto-release-strategy.ts:23-39` (`allowedTypes`)
    - `src/schemas/configs/modules/components/bump-rule-extension.ts:23-40` (`override`)
    - `src/schemas/configs/modules/components/semver-extension.ts:72-90` (`resetOn`)

- **Problem:**
  - With `typeMode: "input"`, `@valibot/to-json-schema` stops walking a schema's pipe as soon as it reaches `v.transform(...)`.
  - Every `v.metadata(...)` action placed after `v.transform(...)` on the same pipe is silently dropped from the generated JSON Schema, so both `description` and `examples` vanish.
  - This directly affects Item 3. Updating hook descriptions in `command-hook.ts` will not show up in the generated JSON Schema until `v.metadata(...)` runs before `v.transform(...)`, or sits on an outer wrapper outside the transforming inner schema. That outer wrapper is why `versionFiles` and `allowedReleaseAsCommitTypes` in `base-config.ts` keep their descriptions today.

- **What should be done:**
  - Should move `v.metadata(...)` before `v.transform(...)` in affected pipes, or wrap the non-optional transforming inner schema inside `v.optional(...)` first and attach `v.metadata(...)` on the outer `v.pipe(v.optional(innerWithTransform), v.metadata(...))`, matching `allowedReleaseAsCommitTypes` in `src/schemas/configs/base-config.ts:144-156`.
  - After rebuilding via `deno task gen:json-schema`, should verify that `description` and `examples` appear in the generated `schemas/v1/config-v1.*.json` files for all fields listed above.


---

## 5. Unify all config paths to always resolve relative to workspace root (remove member-directory auto-prefixing)

- **Where:**
  - `src/tasks/commit.ts:408-414, 444, 465` (`resolveWorkspaceFilePath` auto-prepends member relative path onto `changelog.path` and `version-files[].path`)
  - `src/tasks/version-files/version-file.ts:46-54, 99-111` (auto-prepends member relative path, but looks up `sourceMode.overrides[vf.path]` with the unprefixed string)
  - `src/tasks/changelog.ts:747-758` (auto-prepends member relative path, but looks up `sourceMode.overrides[path]` with the unprefixed string)
  - `src/tasks/calculate-next-version/previous-version.ts:26, 39` (forwards member relative path for version-file reads)
  - `src/tasks/release.ts:144-168` (`attachReleaseAssets` passes `assetPaths` directly to `fsPromises.stat(path)` / `fs.createReadStream(path)` against `process.cwd()` instead of `resolveSafeFilePath(workspacePath, path)`)
  - `docs/input-options.md:131`, `docs/config-options.md:514, 840, 1888`, `docs/workspace-member-config-options.md` (currently `docs/workspace-config-options.md`)

- **Problem:**
  - Today, only `version-files[].path` and `changelog.path` auto-prepend the workspace member's relative directory (`packages/core`), while all 24 template `*-path` options, `commit.local-changes-to-commit`, `release.assets`, and `inputs.config-path` resolve relative to the workspace root.
  - This creates three concrete problems:
    1. Users cannot freely place version files or changelogs anywhere in the workspace (for example, `changelogs/core.md` or a shared root file) without awkward `..` traversal or hitting `resolveSafeFilePath` / normalization edge cases.
    2. `sourceMode.overrides` is broken for member files: `version-file.ts:51,104` and `changelog.ts:751` index `sourceMode.overrides[vf.path]` and `sourceMode.overrides[path]` with the unprefixed value (`"package.json"`, `"CHANGELOG.md"`), contradicting `docs/input-options.md:131` and making it impossible for two members with `package.json` to have different source-mode overrides.
    3. `release.assets` (`src/tasks/release.ts:146`) resolves against `process.cwd()` instead of `workspacePath`, so a CI step with a custom `working-directory` breaks asset lookup.

- **Target fix (breaking change):**
  - Every path field in config (`version-files[].path`, `changelog.path`, all template `*-path` fields, `commit.local-changes-to-commit`, `release.assets`, and `source-mode.overrides`) must always resolve relative to the **workspace root**, with no automatic member-directory prefixing.
  - Remove `resolveWorkspaceFilePath` / `resolveWorkspaceMemberFilePath` and stop threading `memberRelativePath` into `getCurrentVersion`, `getVersionSemVerFromVersionFile`, `prepareVersionFilesToCommit`, `prepareChangelogFileToCommit`, and `prepareChangesToCommit`.
  - Resolve `release.assets` through `resolveSafeFilePath(workspacePath, assetPath)` so asset paths anchor to `workspacePath` reliably rather than `process.cwd()`.
  - Because `version-files[].path` and `changelog.path` become workspace-root relative (e.g., `"packages/core/package.json"`), `sourceMode.overrides[vf.path]` and `sourceMode.overrides[path]` automatically match exact workspace-root paths per member.
  - Update schemas, JSON schemas, `docs/config-options.md`, `docs/workspace-member-config-options.md`, and `docs/input-options.md` to state one uniform rule: all config paths are relative to the workspace root.
