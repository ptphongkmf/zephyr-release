# Draft 1: Fix runtime stdout config override sync (`hook-runner.ts` and `runtime-override.ts`)

## Problems

Runtime stdout config overrides currently span `src/workflows/hook-runner.ts` and `src/tasks/runtime-override.ts`. Auditing both files alongside the config schema descriptions turned up three separate problems.

### 1. Stale workspaces after override (genuine bug)

- `src/run.ts:40` calls `resolveWorkspaces(configResult.config)` once at startup.
- When any hook (`preRun` at `src/run.ts:79`, `preCalculateVersion` at `src/workflows/review.prepare.ts:174`, `postCalculateVersion`, `preTag`, `preRelease`, etc.) applies a stdout override in `src/workflows/hook-runner.ts:142-146`, it updates `runSettings.config` and `runSettings.rawConfig`, but **never re-resolves `runSettings.workspaces`**.
- Inside per-workspace loops (`src/workflows/review.prepare.ts`, `src/workflows/review.publish.ts`, `src/workflows/auto.ts`), callers also bind `const wsConfig = ws.config` at the top of the loop and keep reading that stale local reference after `executeHookWithOverride` returns.
- Result: stdout overrides to per-workspace settings (for example, overriding `bumpStrategy` during `preCalculateVersion`, which `command-hook.ts:83` specifically documents as a use case, or changing `changelog` / `tag` / `release` during `preRun`) are silently ignored by per-workspace steps.

### 2. Two different "preserve" blocks across two files, and a buggy `patternContext` rebuild

At first glance `hook-runner.ts` and `runtime-override.ts` look like they split field preservation arbitrarily. They are actually preserving two different layers, and the second layer has real bugs:

1. **`src/workflows/hook-runner.ts:124-126` (config immutability, intended):**
   ```ts
   // Preserve immutable fields
   merged.review.workingBranchNameTemplate =
     runSettings.config.review.workingBranchNameTemplate;
   ```
   Auditing all schema metadata under `src/schemas/configs/` confirmed `review.workingBranchNameTemplate` (`src/schemas/configs/modules/review-config.ts:42`) is the **only** config field documented as immutable at runtime (`"Note: This value is immutable at runtime and cannot be changed via stdout config override."`). Preserving it during config merge is intentional and belongs at the merge layer.

2. **`src/tasks/runtime-override.ts:116-122` (`patternContext` state preservation, incomplete/buggy):**
   `synchronizeRuntimeStateAfterOverride` wipes `patternContext` with `createEmptyPatternContext()` on line 75 and rebuilds it from root `ConfigOutput`, manually copying back only `currentPatternContext.releases`. That full rebuild introduces four bugs:
   - **Drops `changelogRelease*` keys:** `changelogRelease`, `changelogReleaseBody`, `changelogReleaseAlt`, and `changelogReleaseBodyAlt` are wiped whenever an override runs during `preRelease` or `postRelease`.
   - **Reads root `config.tag.nameTemplate` (line 112):** reads from root `ConfigOutput` instead of the active workspace's `ResolvedConfig`. In monorepo mode this produces the wrong `tagName` (`v1.1.0` instead of `core-v1.1.0`). Under Plan 5 (`TagConfigSchema` dropping its default on `nameTemplate`), line 112 also holds a temporary type cast (`config.tag.nameTemplate as string`) with a `TODO` pointing here so this task can fix it cleanly.
   - **Overwrites workspace `name` with root `config.name` (lines 81-87):** `addBasePatternContext` receives root `config`, replacing per-workspace `name` in monorepo mode.
   - **Re-resolves `workingBranchName` instead of preserving it (lines 89-97):** even though `hook-runner.ts` preserved `workingBranchNameTemplate`, if a hook overrides `name` or a custom pattern referenced by that template, re-resolving `workingBranchName` in `patternContext` causes it to drift from the branch already checked out by `bootstrapOperation`.

### 3. Scattered override flow across two files

Config merging and immutable config field preservation live in `src/workflows/hook-runner.ts`, while `patternContext` rebuilding and env/output re-exporting live in `src/tasks/runtime-override.ts`. Merging or co-locating the override pipeline will keep the full lifecycle easier to reason about.

---

## Quick solution direction

1. **Re-resolve workspaces on override:** in `hook-runner.ts`, call `resolveWorkspaces(result.output)` when updating `runSettings`, and in per-workspace workflow loops re-read the updated `wsConfig` (by workspace path) after `executeHookWithOverride` returns.
2. **Pass the active resolved workspace config into state sync (when inside a workspace hook):** use `ResolvedConfig` for workspace-scoped patterns (`name`, `tag.nameTemplate`), removing the temporary type cast at `src/tasks/runtime-override.ts:112`, while keeping root `ConfigOutput` for global exports (`ZR_INTERNAL_CONFIG`, `customStringPatterns`, `timeZone`).
3. **Preserve immutable and computed `patternContext` keys:** carry over `currentPatternContext.workingBranchName` (already checked out at bootstrap), `currentPatternContext.releases`, and `changelogRelease*` keys instead of dropping or re-computing them.
4. **Consolidate override handling:** combine the override merge, immutable-field guard, workspace re-resolution, and state sync into one cohesive module rather than splitting them across `hook-runner.ts` and `runtime-override.ts`.
