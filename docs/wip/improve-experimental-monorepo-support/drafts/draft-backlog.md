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
  - Runtime parsing, inferred TypeScript input/output types, and JSON Schema output are identical with or without the outer `v.optional(...)`. The only side effect is that `v.getMetadata(...)` on the workspace member entry returns `{}` because the outer `v.optional(...)` hides the inner `v.pipe(..., v.metadata(...))`.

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
  - Multi-member execution does not crash today only because `src/tasks/workspace-member-resolver.ts:86` re-parses the merged object through `ResolvedConfigSchema`, which uses `CommandHooksSchema` and re-applies the array transform on the second pass.

- **Docs mismatch:**
  - `plan-3-error-merged-config-type.md:39-43` justifies keeping `v.unwrap()` by claiming it strips only the outer metadata pipe and leaves the inner optional+transform schema intact. That description of Valibot's `v.unwrap()` is wrong, and the doc also counts 8 calls in `command-hook.ts` when the file actually has 7.

- **What should be done:**
  - For every hook kept on `CommandHooksWorkspaceMemberSchema`, should drop `v.optional(v.unwrap(...))` and reference `CommandHooksSchema.entries.<hook>` directly. If root and workspace member hook descriptions need to differ, share a helper schema instead, keeping Item 3 and Item 4 in mind.

---

## 3. Global-only command hooks (`preRun`, `postRun`) leaked into `CommandHooksWorkspaceMemberSchema`, plus description and doc mismatches

- **Where:**
  - `src/schemas/configs/modules/components/command-hook.ts:84-187, 192-241`
  - `src/schemas/configs/workspace-member-config.ts:116-128`
  - `src/run.ts:78-87, 130-133` (`preRun` and `postRun` execution)
  - `src/workflows/review.prepare.ts:364-467` and `src/workflows/auto.ts:369-418` (`preCommit`, `postCommit`, `postProposal` execution)
  - `src/tasks/workspace-member-resolver.ts:81-84` (`deepMerge(..., { arrays: "replace" })`)
  - `docs/command-hooks.md:149-181`
  - `docs/config-options.md` and `docs/workspace-member-config-options.md`

- **Problem and logic mismatch:**
  - At runtime, 5 hooks are global-only and always read `runSettings.rootConfig.commandHooks` (root config): `preRun`, `preCommit`, `postCommit`, `postProposal`, and `postRun`. Only the other 5 hooks (`preCalculateVersion`, `postCalculateVersion`, `preTag`, `preRelease`, `postRelease`) run per workspace member using `member.resolvedConfig.commandHooks`.
  - In commit `7a7b2ee` (Plan 1), `preCommit`, `postCommit`, and `postProposal` were removed from `CommandHooksWorkspaceMemberSchema`, and `workspace-member-config.ts:119-127` was updated to state that all 5 global hooks are omitted and strictly root-only. However, `preRun` and `postRun` were left on `CommandHooksWorkspaceMemberSchema` (`command-hook.ts:216, 229`).
  - Because they remain on the schema, the generated JSON Schema still offers `preRun` and `postRun` under `workspaceMembers.<path>.commandHooks`, even though configuring them there silently does nothing.
  - Also, `CommandHooksWorkspaceMemberSchema` is only referenced in `workspace-member-config.ts:121`. `ResolvedConfigSchema` uses root `CommandHooksSchema`, and `CommandHookKind` derives from `CommandHooksOutput`, so omitting `preRun` and `postRun` from `CommandHooksWorkspaceMemberSchema` has no downstream type fallout.

- **Schema description gaps and docs mismatches:**
  - Individual hook descriptions in `command-hook.ts:84-187` do not tell users whether a hook runs globally only in multi-member mode (monorepo) or per workspace member.
  - During config merge (`workspace-member-resolver.ts:81-84`), `deepMerge` uses `{ arrays: "replace" }`. If both root and a workspace member define a per-member hook (such as `preTag`), the workspace member's command list replaces (overrides) the root's list rather than appending to it. Hook descriptions do not currently mention this array-override behavior.
  - `docs/command-hooks.md:176-181` contradicts itself and is incomplete: line 176 says member-level definitions for global hooks are "ignored", while the note on lines 180-181 says `pre-commit`, `post-commit`, and `post-proposal` are "strictly invalid" and omits `pre-run` and `post-run`.

- **What should be done:**
  - Should remove `preRun` and `postRun` from `CommandHooksWorkspaceMemberSchema` and add them to the `Omit<CommandHooksOutput, ...>` type check (`"preRun" | "preCommit" | "postCommit" | "postProposal" | "postRun"`).
  - Should update hook descriptions in `command-hook.ts` to clarify multi-member mode behavior:
    - Global hooks (`preRun`, `preCommit`, `postCommit`, `postProposal`, `postRun`) should state that in multi-member mode (monorepo) they only fire globally (configured at root only).
    - Per-member hooks (`preCalculateVersion`, `postCalculateVersion`, `preTag`, `preRelease`, `postRelease`) should state that in multi-member mode (monorepo) they fire per workspace member, and explicitly note that defining them in a workspace member config replaces (overrides) the root array rather than merging/appending commands.
    - Check whether any other member-overridable array field descriptions could benefit from noting array replacement too, or whether the top-level workspace member inheritance note is enough outside `commandHooks`.
  - Should reconcile `docs/command-hooks.md:172-181` so all 5 global hooks are listed consistently and the text matches whether unknown workspace member hook keys are stripped/ignored vs rejected.
  - **Reminder:** any schema description updates should also be reflected in `docs/config-options.md` and `docs/workspace-member-config-options.md`, and the generated JSON schemas should be rebuilt with `deno task gen:json-schema`.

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

## 5. Global-only `commit.bodyTemplate` and `commit.bodyTemplatePath` leaked into `CommitConfigWorkspaceMemberSchema`

- **Where:**
  - `src/schemas/configs/modules/commit-config.ts:105-132` (`CommitConfigWorkspaceMemberSchema`)
  - `src/tasks/commit.ts:567-640` (`commitChangesToBranch`)
  - `src/workflows/review.prepare.ts:376-387` and `src/workflows/auto.ts:381-392`
  - `docs/workspace-member-config-options.md`

- **Problem:**
  - `commitChangesToBranch` runs once globally in Phase 2 using `runSettings.rootConfig` to create a single grouped release commit across all affected members.
  - `headerTemplate`, `headerTemplatePath`, `footerTemplate`, and `footerTemplatePath` were already omitted from `CommitConfigWorkspaceMemberSchema`, but `bodyTemplate` and `bodyTemplatePath` were left on it (`commit-config.ts:112-117`).
  - Configuring `commit.bodyTemplate` or `commit.bodyTemplatePath` on a workspace member silently does nothing at runtime.
  - By contrast, `commit.localChangesToCommit` is read per member inside `prepareChangesToCommit` (`src/tasks/commit.ts:430, 473-550`) and should remain on `CommitConfigWorkspaceMemberSchema`.

- **What should be done:**
  - Should remove `bodyTemplate` and `bodyTemplatePath` from `CommitConfigWorkspaceMemberSchema` and add them to its `Omit<CommitConfigOutput, ...>` type check so only `localChangesToCommit` remains. (This also reduces Item 1's redundant `v.optional(...)` entries in `commit-config.ts` from 3 to 1.)
  - Should rebuild JSON schemas with `deno task gen:json-schema` and remove `commit > body-template` / `body-template-path` from `docs/workspace-member-config-options.md`.

---

## 6. `tag.createTag` allowed per member in schema, but workflows only read `rootConfig.tag.createTag` (and `ZR_JOBS` ignores member overrides)

- **Where:**
  - `src/schemas/configs/modules/tag-config.ts:130-135` (`TagConfigWorkspaceMemberSchema.createTag`)
  - `src/workflows/review.ts:27`
  - `src/workflows/review.publish.ts:173`
  - `src/workflows/auto.ts:432`
  - `src/tasks/export-variables.ts:94-100, 283-289` (`operationJobs` / `ZR_JOBS`)

- **Problem:**
  - `TagConfigWorkspaceMemberSchema` allows overriding `tag.createTag` per workspace member (`Default: inherit from root`), but `review.ts:27`, `review.publish.ts:173`, and `auto.ts:432` only check `rootConfig.tag.createTag` at the outer phase gate and never check `member.resolvedConfig.tag.createTag` inside the publish loop.
  - Because `fetchRawCommitsFromTriggerToLastRelease` (`src/tasks/commit.ts:177-188`) relies on `provider.findLastReleaseTag` to find the previous release stop boundary, disabling tags without an external tagger or `resolveUntilCommitHash` causes subsequent runs (in both single-member and multi-member mode) to re-scan old commits, miscalculate version bumps, and duplicate changelog entries.
  - Separately, `exportBaseOperationVariables` and `exportPostProposalVariables` compute `ZR_JOBS` (`create-tag`, `create-release`) from `rootConfig.tag.createTag` and `rootConfig.release.createRelease` only, ignoring per-member `release.createRelease` overrides (see `draft-9.md` for `ZR_JOBS` refinement and doc restructuring).

- **What should be done:**
  - **Decision (schema):** make `tag.createTag` root-only (omit `createTag` from `TagConfigWorkspaceMemberSchema` and add it to the `Omit` guard, rebuild JSON schemas, and update `docs/workspace-member-config-options.md`). Users who want to skip GitHub Releases per member can use `release.createRelease: false`.
  - **Decision (docs and schema description for `tag.createTag: false`):** treat `tag.createTag: false` as an escape hatch where the user owns the stop boundary (not an app heuristic). Add a warning line to `createTagDesc` in `src/schemas/configs/modules/tag-config.ts` stating that when disabled, if you create tags externally you must ensure they match `tag.nameTemplate` or provide `tag.matchPatterns` so Zephyr Release can find them, otherwise dynamically inject `resolveUntilCommitHash` on each run; link to `${DOCS_EXT_REF_TOKEN}/docs/config-options.md#tag--create-tag-optional` (use `DOCS_EXT_REF_TOKEN`, not a relative link). Expand `docs/config-options.md` under `tag > create-tag` to explain what happens when neither matching tags nor `resolveUntilCommitHash` are provided (old commits re-scanned, version bumps miscalculated, changelog entries duplicated).

---

## 7. `auto.triggerStrategy` on `AutoConfigWorkspaceMemberSchema` materializes Valibot defaults that overwrite root subfields

- **Where:**
  - `src/schemas/configs/modules/auto-config.ts:40` (`AutoConfigWorkspaceMemberSchema`)
  - `src/schemas/configs/modules/components/auto-release-strategy.ts:40-62, 88-98`
  - `src/tasks/workspace-member-resolver.ts:81-84` (`deepMerge`)

- **Problem:**
  - `AutoConfigWorkspaceMemberSchema` reuses `AutoStrategySchema` directly. During `loadRootConfig`, Valibot materializes defaults onto any member `triggerStrategy` (`minCommitCount: 1` and `requireBreaking: false` on `"commit-types"`; `value: false` on `"flag"`).
  - If root defines `{ type: "commit-types", minCommitCount: 5 }` and a member defines `{ type: "commit-types", allowedTypes: ["feat"] }`, the materialized `minCommitCount: 1` overwrites root's `5` during `deepMerge`.
  - Also, `auto-release-strategy.ts:90` still mentions the removed hook name `prePrepare` instead of `preCalculateVersion` / `postCalculateVersion`.

- **What should be done:**
  - Should decide whether `auto.triggerStrategy` replaces the whole strategy object per member (if so, document that explicitly rather than implying subfield inheritance) or inherits subfields when both root and member share the same `type` (if so, add a default-free workspace-member variant of `AutoStrategySchema`).
  - Should update the stale `prePrepare` mention at `auto-release-strategy.ts:90` and rebuild JSON schemas.

---

## 8. `review.titleTemplatePath` declared in schema but never read at runtime

- **Where:**
  - `src/schemas/configs/modules/review-config.ts:61-69` (`ReviewConfigSchema.titleTemplatePath`)
  - `src/tasks/proposal.ts:264, 294-299` (`createOrUpdateProposal`)

- **Problem:**
  - `ReviewConfigSchema` accepts `titleTemplatePath`, and `CreateOrUpdateProposalConfigParams` picks `"titleTemplatePath"`, but `createOrUpdateProposal` only destructures `{ draft, titleTemplate }` and ignores `titleTemplatePath`.
  - Configuring `review.title-template-path` silently has no effect.

- **What should be done:**
  - **Decision:** keep the field and fix the runtime logic in `createOrUpdateProposal` to read `titleTemplatePath` via `getTextFile` when set and fall back to `titleTemplate`, matching `createRelease` (`src/tasks/release.ts:65-74`) and `createProposalContent` (`src/tasks/proposal.ts:94-148`).

---

## 9. Make `commitTypes` root-only (fixes bootstrap trigger rejection mismatch)

- **Where:**
  - `src/schemas/configs/workspace-member-config.ts:92-97` (`commitTypes`)
  - `src/workflows/bootstrap.ts:43-47, 97-101`
  - `src/tasks/operation.ts:24-85` (`validateCurrentOperationTriggerCtx`)

- **Problem:**
  - In `review` release flow, `bootstrapOperation` passes only `rootConfig.commitTypes` to `validateCurrentOperationTriggerCtx`.
  - If a workspace member overrides `commitTypes` to allow a custom type that is not in `rootConfig.commitTypes`, pushing a commit of that type triggers `SafeExit` at `bootstrap.ts:97` before per-member commit parsing ever runs.
  - Because `deepMerge` replaces arrays, overriding a single entry per member also requires copying the entire `commitTypes` array.

- **What should be done:**
  - **Decision:** make `commitTypes` root-only (remove from `WorkspaceMemberConfigSchema`, add to `Omit` in `WorkspaceMemberFields`, rebuild JSON schemas, and update `docs/workspace-member-config-options.md`) so root is the single source of truth for conventional commit types and `bootstrap.ts` needs no cross-level merge.
  - **Future design note:** revisit later if per-member changelog visibility or section renaming is ever desired (for example, separating the repo-wide commit-type allowlist from per-member changelog visibility/section overrides so members do not have to duplicate the whole allowlist).

---

## 10. `review.publish.ts` tags and releases every configured workspace member, not just those in the merged PR

- **Where (clues):**
  - `src/workflows/review.publish.ts:59-178` (iterates all `runSettings.workspaceMembers` and pushes every member into `workspacePublishDataList`)
  - `src/workflows/review.publish.ts:130-143` (`findWorkspaceMemberChangelogFromProposal` returns `undefined`, silently falls back to `""`)
  - `src/workflows/review.publish.ts:232-279` (unconditionally runs `createTag` and `createRelease` for every entry)

- **Problem:**
  - When a merged release PR only bumped a subset of workspace members, `executeReviewPublishPhase` still processes every configured workspace member in `runSettings.workspaceMembers`.
  - Previously released untouched members try to recreate their existing Git tag and fail (aborting remaining members in the loop).
  - Never-released untouched members get falsely tagged and released with an empty changelog even though the PR did not bump them.

---

## 11. Default `changelog.releaseHeaderTemplate` (`wrap_compare_latest_tag`) compares against repo-wide latest tag instead of member's own previous tag

- **Where (clues):**
  - `src/constants/defaults/config.ts:78-79` (default `releaseHeaderTemplate` calls `wrap_compare_latest_tag: tagName`)
  - `src/tasks/string-templates-and-patterns/transformers.ts:33-65` (`wrap_compare_latest_tag` calls `provider.getCompareTagUrlFromCurrentToLatest(currentTag, skip)`)
  - `src/providers/github/tag.ts:32-82` (`octokit.rest.repos.listTags` fetches repo-wide tags with no tag-pattern filtering and no commit-date ordering)
  - `src/tasks/commit.ts:48-52, 210-260` (`fetchWorkspaceMembersRawCommits` already resolves each member's `lastReleaseTagName` via `provider.findLastReleaseTag(matchPatterns)`)

- **Problem:**
  - In multi-member mode, `wrap_compare_latest_tag` picks the latest tag across the entire repository regardless of which workspace member owns it.
  - Member changelogs end up with broken cross-member compare URLs (for example, `compare/cli-v0.5.0...core-v1.2.0`).

---

## 12. `commit.localChangesToCommit` per-member deduplication lets Member B overwrite Member A's bumped files

- **Where (clues):**
  - `src/tasks/commit.ts:433, 473-550` (`prepareChangesToCommit` builds a fresh `changesData` map per member, runs `git status --porcelain` per member, and deduplicates only with `if (changesData.has(normalizedPath)) continue;` at line 543)
  - `src/workflows/review.prepare.ts:319-321` and `src/workflows/auto.ts:324-326` (`allChangesData.set(filePath, content)` overwrites prior members' entries)

- **Problem:**
  - If Member A's version file or changelog is also dirty on disk (for example from a `preRun` or `postCalculateVersion` hook) and Member B inherits or configures a broad `commit.localChangesToCommit` glob such as `["**/*"]`, Member B's local `changesData` does not contain Member A's paths.
  - Member B reads Member A's stale disk copy and overwrites Member A's in-memory bumped file in `allChangesData`.
  - Also runs `git status --porcelain` redundantly once per member instead of once.

---

## 13. Duplicate resolved `tagName` across workspace members is not detected before commit, PR, or publish

- **Where (clues):**
  - `src/workflows/review.prepare.ts:290-300, 376-423` (no uniqueness check on `releaseEntries[].tagName` before committing or creating/updating the proposal)
  - `src/workflows/auto.ts:234-240, 381-393, 484-490` (commits to trigger branch before Phase 3 attempts duplicate `createTag`)
  - `src/tasks/proposal.ts:332-343` (`extractChangelogFromProposal` keys `changelogMap` by `tagName`, so identical markers overwrite each other silently)
  - `src/workflows/review.publish.ts:117-123, 232-238` (crashes mid-publish on the second member's `createTag`)

- **Problem:**
  - Because `tag.nameTemplate` is not forced to include `{{ name }}` (users may rely on custom patterns), two members can resolve to the same `tagName` at runtime (for example, if root sets `tag.nameTemplate: "v{{ nextVersion }}"` and two members bump to `1.1.0`).
  - Today this produces zero errors during prepare: the commit and PR are pushed with duplicate `<!-- zephyr-release:body-start:... -->` markers, `extractChangelogFromProposal` silently drops the first member's changelog, and publish crashes halfway through after tagging the first member.

- **Direction:**
  - Compare the **resolved `tagName` strings** after template rendering (never compare raw templates, which fails both ways: identical root templates like `"{{ name }}-v{{ nextVersion }}"` resolve uniquely, while distinct templates with custom patterns can still collide).
  - Run the uniqueness check as late as possible right before side-effecting steps that depend on unique tags (not in bootstrap, since versions are not calculated yet and hooks can apply runtime config overrides): after Phase 1 finishes in `review.prepare.ts` and `auto.ts` (before `preCommit` / commit / PR), and after Phase 1 finishes in `review.publish.ts` (before `preTag` / `createTag`).
  - Note: ambiguous templates whose resolved tags happen not to collide on the current run (e.g. `v1.0.0` vs `v2.0.0`) but overlap on `findLastReleaseTag` in future runs are user configuration responsibility and belong in docs warnings, not static template restrictions.

---

## 14. `review.labels.onMerge` skipped when `tag.createTag: false`, and `"all-on-create"` removes `onMerge.add` instead of `onCreate`

- **Where (clues):**
  - `src/workflows/review.ts:27-41` (`executeReviewPublishPhase` is skipped completely when `tag.createTag` is `false`)
  - `src/workflows/review.publish.ts:173, 295-305` (`updateProposalLabelsOnMerge` sits inside `if (rootConfig.tag.createTag)` and only passes `onMerge?.add` and `onMerge?.remove`)
  - `src/tasks/label.ts:27-52` (line 46 checks `label.name === LabelOnMergeRemoveOptions.allOnCreate && labelsToAdd` and removes `labelsToAdd`, which is `onMerge.add`, instead of `review.labels.onCreate`)

- **Problem:**
  - Configuring `review.labels.onMerge.remove: "all-on-create"` removes the labels from `onMerge.add` instead of the labels from `onCreate`.
  - When `tag.createTag` is `false`, `review.labels.onMerge` never executes at all on merged proposals.

---

## 15. Default `release.setLatest` to `false` in multi-member mode

- **Where:**
  - `src/constants/defaults/config.ts:101, 112-122` (`SINGLE_MEMBER_CONFIG_DEFAULTS.release.setLatest`, `MULTI_MEMBER_CONFIG_DEFAULTS`)
  - `src/schemas/configs/modules/release-config.ts:65-74, 199-204` (`ReleaseConfigSchema`, `ReleaseConfigWorkspaceMemberSchema`, plus a new `ReleaseConfigResolvedSchema` mirroring `TagConfigSchema.nameTemplate` -> `TagConfigResolvedSchema`)
  - `src/schemas/configs/resolved-config.ts` (wire `ReleaseConfigResolvedSchema`)
  - `docs/config-options.md` and `docs/workspace-member-config-options.md`

- **Problem:**
  - GitHub allows only one "Latest" release badge per repository. Because `MULTI_MEMBER_CONFIG_DEFAULTS` currently inherits `release.setLatest: true`, every released member overwrites the repo's "Latest" badge, so whichever member runs last (often a small helper package) steals the badge from any flagship package.
  - Because `ReleaseConfigSchema.entries.setLatest` currently defines a Valibot default (`true`), `RootConfigOutput.release.setLatest` is always `true` even when omitted, which would overwrite `MULTI_MEMBER_CONFIG_DEFAULTS.release.setLatest: false` during `deepMerge`.

- **What should be done:**
  - **Decision:** keep `SINGLE_MEMBER_CONFIG_DEFAULTS.release.setLatest = true`, set `MULTI_MEMBER_CONFIG_DEFAULTS.release.setLatest = false`.
  - Follow the `TagConfigSchema.nameTemplate` -> `TagConfigResolvedSchema` pattern: remove the Valibot default from `ReleaseConfigSchema.entries.setLatest` so omitted root values remain `undefined` in `RootConfigOutput`, enforce required boolean `setLatest` in `ReleaseConfigResolvedSchema`, update the description to state `Default: true (single-member) or false (multi-member)`, rebuild JSON schemas, and document how monorepos with a primary package can opt in with `"set-latest": true` on that member.

---

## 16. Unify all config paths to always resolve relative to workspace root (remove member-directory auto-prefixing)

- **Where:**
  - `src/tasks/commit.ts:411-416, 447, 468` (`resolveWorkspaceMemberFilePath` auto-prepends member relative path onto `changelog.path` and `version-files[].path`)
  - `src/tasks/version-files/version-file.ts:46-54, 99-111` (auto-prepends member relative path, but looks up `sourceMode.overrides[vf.path]` with the unprefixed string)
  - `src/tasks/changelog.ts:747-758` (auto-prepends member relative path, but looks up `sourceMode.overrides[path]` with the unprefixed string)
  - `src/tasks/calculate-next-version/previous-version.ts:26, 39` (forwards member relative path for version-file reads)
  - `src/tasks/release.ts:144-168` (`attachReleaseAssets` passes `assetPaths` directly to `fsPromises.stat(path)` / `fs.createReadStream(path)` against `process.cwd()` instead of `resolveSafeFilePath(workspacePath, path)`)
  - `docs/input-options.md:131`, `docs/config-options.md:515, 841, 1834`, `docs/workspace-member-config-options.md`

- **Problem:**
  - Today, only `version-files[].path` and `changelog.path` auto-prepend the workspace member's relative directory (`packages/core`), while all 24 template `*-path` options, `commit.local-changes-to-commit`, `release.assets`, and `inputs.config-path` resolve relative to the workspace root.
  - This creates three concrete problems:
    1. Users cannot freely place version files or changelogs anywhere in the workspace (for example, `changelogs/core.md` or a shared root file) without awkward `..` traversal or hitting `resolveSafeFilePath` / normalization edge cases.
    2. `sourceMode.overrides` is broken for member files: `version-file.ts:51,104` and `changelog.ts:751` index `sourceMode.overrides[vf.path]` and `sourceMode.overrides[path]` with the unprefixed value (`"package.json"`, `"CHANGELOG.md"`), contradicting `docs/input-options.md:131` and making it impossible for two members with `package.json` to have different source-mode overrides.
    3. `release.assets` (`src/tasks/release.ts:146`) resolves against `process.cwd()` instead of `workspacePath`, so a CI step with a custom `working-directory` breaks asset lookup.

- **Target fix (breaking change):**
  - Every path field in config (`version-files[].path`, `changelog.path`, all template `*-path` fields, `commit.local-changes-to-commit`, `release.assets`, and `source-mode.overrides`) must always resolve relative to the **workspace root**, with no automatic member-directory prefixing.
  - Remove `resolveWorkspaceMemberFilePath` and stop threading `memberRelativePath` into `getCurrentVersion`, `getVersionSemVerFromVersionFile`, `prepareVersionFilesToCommit`, `prepareChangelogFileToCommit`, and `prepareChangesToCommit`.
  - Resolve `release.assets` through `resolveSafeFilePath(workspacePath, assetPath)` so asset paths anchor to `workspacePath` reliably rather than `process.cwd()`.
  - Because `version-files[].path` and `changelog.path` become workspace-root relative (e.g., `"packages/core/package.json"`), `sourceMode.overrides[vf.path]` and `sourceMode.overrides[path]` automatically match exact workspace-root paths per member.
  - Update schemas, JSON schemas, `docs/config-options.md`, `docs/workspace-member-config-options.md`, and `docs/input-options.md` to state one uniform rule: all config paths are relative to the workspace root.

---

## 17. Runtime stdout config override breaks multi-member mode (crashes on omitted root `tag.nameTemplate`, passes `[0]` in global hooks, wipes member context, leaves `workspaceMembers` stale)

- **Where:**
  - `src/workflows/auto.ts:401-404, 455-458` (global `preCommit` / `postCommit` pass `memberReleaseDataList[0]?.nextVersion` and `currentVersion` into `executeHookWithOverride`)
  - `src/workflows/review.prepare.ts:55-58, 123-126, 338-341, 380-381, 399-402, 437-440, 508-511` (`MemberVersionData`, `memberVersionDataMap`, and `firstMemberVersionData` exist solely to pass member `[0]`'s versions into global `preCommit` / `postCommit` / `postProposal`)
  - `src/workflows/hook-runner.ts:25-28, 142-155` (`HookRunnerOptions` takes `{ nextVersion, currentVersion }`, updates `rootConfig` without re-resolving `runSettings.workspaceMembers`, and has no distinction between global and per-member hooks)
  - `src/tasks/runtime-override.ts:76-129` (`synchronizeRuntimeStateAfterOverride` wipes `patternContext` with `createEmptyPatternContext()` and calls `addTagPatternContext(..., rootConfig.tag.nameTemplate as string)`)
  - Related earlier note: `docs/todo/fix-runtime-config-override-sync/draft-1.md` (covers the same subsystem and should be folded into this work when implemented)

- **Problem (genuine monorepo bug, including hard crash):**
  1. **Hard runtime crash on omitted root `tag.nameTemplate`:** In standard multi-member configs (and single-member configs that omit `tag.name-template`), `rootConfig.tag.nameTemplate` is `undefined` because mode defaults are applied only during `resolveWorkspaceMembers`. Whenever any hook with a truthy `nextVersion` emits a stdout config override, `runtime-override.ts:118` passes `undefined` into `resolveStringTemplate`, crashing LiquidJS.
  2. **Arbitrary member `[0]` bleed into global hooks:** Global hooks (`preCommit`, `postCommit`, `postProposal`) pass member `[0]`'s `nextVersion` and `currentVersion` into `executeHookWithOverride`. In multi-member mode, no single member owns a global hook, so an override in `preCommit` / `postCommit` / `postProposal` either crashes (via #1) or injects member `[0]`'s version into the global context.
  3. **Stale member configs after override:** `hook-runner.ts` updates `runSettings.rootConfig` but never re-runs `resolveWorkspaceMembers`, and workflow loops hold a stale local `resolvedConfig`, so member-level overrides (e.g. `bumpStrategy`, `changelog`, `tag`, `release`) are silently ignored.
  4. **Destructive context wipe:** Rebuilding `patternContext` from `createEmptyPatternContext()` using `rootConfig` destroys per-member `name`, `title`, `memberRelativePath`, and `changelogRelease*`, and re-resolves `workingBranchName` (which is immutable).

- **High-level direction (proper architectural fix, not a `!isMultiMember` band-aid):**
  - **Model hook scope explicitly** in the override pipeline (global hook vs member hook identified by `memberRelativePath`, or two dedicated runners such as `executeGlobalHookWithOverride` and `executeMemberHookWithOverride`) and consolidate `hook-runner.ts` + `runtime-override.ts` into one cohesive override pipeline.
  - **Re-resolve `runSettings.workspaceMembers` on every override** via `resolveWorkspaceMembers(newRootConfig)` and return the updated member's `resolvedConfig` for member hooks so loops never read stale configs.
  - **Stop wiping `patternContext` from empty:** preserve non-config / already-computed keys (`workingBranchName`, `currentVersion*`, `nextVersion*`, `changelogRelease*`, `releases`, `memberRelativePath`) and only recompute config-derived keys (`customStringPatterns`, `timeZone`/datetime, `name`/`title`, and `tagName` when applicable using the re-resolved `member.resolvedConfig.tag.nameTemplate`, never `rootConfig.tag.nameTemplate`).
  - **Remove `{ nextVersion, currentVersion }` from `HookRunnerOptions` entirely:** once `patternContext` preserves version keys instead of wiping them, delete `memberReleaseDataList[0]` from `auto.ts` global hooks and delete `MemberVersionData` / `memberVersionDataMap` / `firstMemberVersionData` from `review.prepare.ts` completely. For global hooks, recompute `tagName` only in single-member mode (from the single re-resolved member) and never in multi-member mode.
  - **Also check override targeting semantics (`docs/TODO.txt:46-48`):** decide when tackling this whether a per-member hook override applies to `rootConfig` (merged + re-resolved) or strictly to that member's overrides, and preserve `workspaceMembers` structure against accidental add/remove during overrides.
