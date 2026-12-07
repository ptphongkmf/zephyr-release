# Plan 6: Decouple Trigger Commit Resolution, Wire Monorepo Release-As, and Reuse Fetched Commits

> **Tracks**: `drafts/draft-6.md`
> **Status**: completed

---

## 1. Goal

1. **Fix the monorepo commit-resolution crash** (`Critical Error: Trigger commit ... not found after resolved commit entries`) by making `triggerContext.latestTriggerCommit.parsedCommit` the single source of truth for the trigger commit instead of expecting HEAD inside every workspace's path-filtered commits.
2. **Wire `Release-As` cleanly for both single-repo and monorepo**, supporting multi-line footers, comma-separated targets, scoped workspace names (`@scope/pkg@1.0.0`), workspace-over-global precedence, trailing non-keyword trailers (`Signed-off-by:`), and empty-commit `Release-As` triggers.
3. **Eliminate redundant GitHub API calls** by preserving `rawCommits` fetched during `detectAffectedWorkspaces` and passing them straight into a pure `parseAndFilterCommits` helper in monorepo mode.
4. **Fix `[object Object]` logging** for `currentVersion` in `calculateNextVersion`.

---

## 2. Phased implementation plan

Each phase is small, self-contained, and leaves `deno task check` passing with 0 errors so changes can be reviewed one phase at a time.

---

### Phase 1: Pure commit-parsing and `Release-As` extraction helpers

**Files (4):** `src/constants/commit.ts`, `src/constants/conventional-commit-parser-options.ts`, `src/tasks/commit.ts`, `src/tasks/operation.ts`
**Risk:** Additive / non-breaking (existing callers stay untouched in this phase).

1. **`src/constants/commit.ts` & `src/constants/conventional-commit-parser-options.ts`**:
   - Define `RELEASE_AS_KEYWORDS = { space: "release as", hyphen: "release-as" } as const` in `src/constants/commit.ts` next to `ZEPHYR_RELEASE_COMMIT_SIGN` (app-specific commit tokens stay in `commit.ts`, while standard Conventional Commits `breakingChangeKeywords` stay in `conventional-commit-parser-options.ts`).
   - Import `RELEASE_AS_KEYWORDS` into `src/constants/conventional-commit-parser-options.ts` and use it in `noteKeywords`.

2. **`src/tasks/commit.ts`**:
   - Rename and export existing `cleanMessage` as `cleanCommitMessage(text: string): string` so `operation.ts` can strip `START_OVERRIDE_CHANGES` / `START_APPEND_CHANGES` blocks before parsing the trigger commit.
   - Extract a pure `parseAndFilterCommits` helper (reusing `processRawCommits`, `CommitParser`, breaking-change note normalization, and `filterRevertedCommitsSync`):

     ```ts
     export function parseAndFilterCommits(
       rawCommits: ProviderCommit[],
       commitTypes: ResolveCommitsConfigParams["commitTypes"],
       parserOptions: ParserOptions,
     ): ResolvedCommit[]
     ```

   - Merge `parseReleaseAsFooter` into `extractReleaseAsFromCommit(commit: Commit): ParsedReleaseAs`:
     - Collect **all** notes in `commit.notes` whose `title.toLowerCase()` matches `RELEASE_AS_KEYWORDS.space` or `RELEASE_AS_KEYWORDS.hyphen` (not `.find(...)`).
     - For each matching note, take only line 1 (`note.text.split(/\r?\n/)[0]?.trim() ?? ""`) so trailing non-keyword trailers like `Signed-off-by:` do not corrupt the parsed version string.
     - Parse comma-separated and multi-line targets (`2.0.0`, `core@2.0.0`, `@scope/pkg@1.0.0`) directly into one `ParsedReleaseAs` (`global` + `workspaces` map, with later entries overriding earlier ones if duplicated).

3. **`src/tasks/operation.ts`**:
   - Import `cleanCommitMessage` from `./commit.ts`.
   - Pass `cleanCommitMessage(operationContext.latestTriggerCommit.message)` into `commitParser.parse(...)` when building `parsedLatestTriggerCommit` so bootstrap trigger parsing matches `processRawCommits`.

4. **Phase 1 verification checkpoint:**
   - Run `deno task check`.
   - Run a small verification script checking `cleanCommitMessage`, `parseAndFilterCommits`, and `extractReleaseAsFromCommit` across:
     - Single-line `release-as: 2.0.0`
     - Multi-line `release-as: core@2.0.0\nrelease-as: cli@1.5.0`
     - Comma-separated `Release-As: core@2.0.0, cli@1.5.0`
     - Mixed global + targeted `Release-As: 3.0.0\nRelease-As: core@2.0.0-rc.1`
     - Scoped package `Release-As: @scope/pkg@1.2.3`
     - Trailing unrelated trailer `Release-As: core@2.0.0\nSigned-off-by: Alice <a@b.com>`
   - **Pause for user review before Phase 2.**

---

### Phase 2: Decouple `resolveCommitsFromTriggerToLastRelease` and `calculateNextVersion`, wire `Release-As`, fix version log

**Files (4):** `src/tasks/commit.ts`, `src/tasks/calculate-next-version/calculate-version.ts`, `src/workflows/review.prepare.ts`, `src/workflows/auto.ts`
**Outcome:** Fixes all three bugs from `draft-6.md` (Issues A, B, and C).

1. **`src/tasks/commit.ts`**:
   - Remove `export interface ResolvedCommitsResult`.
   - Update `resolveCommitsFromTriggerToLastRelease(...)` to return `Promise<ResolvedCommit[]>` directly by calling `parseAndFilterCommits(rawCommits, commitTypes, provider.getConventionalCommitParserOptions())`.
   - Remove all `resolvedTriggerCommit` tracking and delete the `if (!resolvedTriggerCommit) throw ...` crash.

2. **`src/tasks/calculate-next-version/calculate-version.ts`**:
   - Replace `ResolvedCommitsResult` import with `extractReleaseAsFromCommit` and `type ResolvedCommit` from `../commit.ts`.
   - Add `"name"` to `CalculateNextVersionConfigParams`.
   - Update `calculateNextVersion` signature:

     ```ts
     export function calculateNextVersion(
       resolvedCommits: ResolvedCommit[],
       triggerCommit: Commit,
       resolvedConfig: CalculateNextVersionConfigParams,
       currentVersion: SemVer | undefined,
       isMonorepoMode: boolean,
     ): SemVer
     ```

   - Export `resolveManualReleaseAsVersion` (so Phase 3 can reuse the exact same logic in `workspace-detection.ts` with zero duplication):

     ```ts
     export function resolveManualReleaseAsVersion(
       triggerCommit: Commit,
       resolvedConfig: Pick<
         ResolvedConfig,
         "name" | "commitTypes" | "allowedReleaseAsCommitTypes"
       >,
       isMonorepoMode: boolean,
     ): SemVer | undefined
     ```

     - Call `extractReleaseAsFromCommit(triggerCommit)`.
     - Resolve `rawVersion`:
       - Monorepo mode: `(name ? parsed.workspaces.get(name) : undefined) ?? parsed.global` (workspace-scoped takes precedence over global).
       - Single-repo mode: `parsed.global`.
     - If `!rawVersion`, return `undefined` (avoid logging "not allowed" noise for unaffected workspaces).
     - Check `isReleaseAsAllowed(triggerCommit.type, allowedReleaseAsCommitTypes, commitTypes)`.
     - Check `canParse(rawVersion)`: if invalid, log a warning via `taskLogger.warn` (without pushing to `failedNonCriticalTasks`) and return `undefined`; otherwise return `parse(rawVersion)`.
   - Fix line 86 log:

     ```ts
     taskLogger.info(
       `Current version got from version file is ${format(currentVersion)}`,
     );
     ```

3. **`src/workflows/review.prepare.ts` & `src/workflows/auto.ts`**:
   - Rename `resolvedCommitsResult` to `resolvedCommits` (now `ResolvedCommit[]`) and pass it directly instead of `resolvedCommitsResult.entries`.
   - Update `calculateNextVersion(...)` call to pass `resolvedCommits`, `triggerContext.latestTriggerCommit.parsedCommit`, `wsConfig`, `currentVersion`, and `runSettings.isMonorepoMode`.

4. **Phase 2 verification checkpoint:**
   - Run `deno task check`.
   - Run a verification script checking:
     - `resolveCommitsFromTriggerToLastRelease` succeeds when `triggerCommitHash` is absent from the returned commits (reproducing Test 1 `cli` scenario).
     - `calculateNextVersion` handles single-repo `Release-As`, monorepo multi-line/comma/scoped `Release-As`, workspace-over-global precedence, disallowed commit type, invalid semver, and logs formatted `currentVersion` (not `[object Object]`).
   - **Pause for user review before Phase 3.**

---

### Phase 3: Extract unified commit fetching to `commit.ts` and make `detectAffectedWorkspaces` pure sync

**Files (4):** `src/tasks/commit.ts`, `src/tasks/workspace-detection.ts`, `src/workflows/review.prepare.ts`, `src/workflows/auto.ts`
**Outcome:** Centralizes commit fetching in `src/tasks/commit.ts` (eliminating duplicate `findLastReleaseTag` / `listCommitsInRange` API calls and the old `resolveCommitsFromTriggerToLastRelease` / `ws.rawCommits !== undefined` branch), unifies single-repo and monorepo commit fetching, makes `detectAffectedWorkspaces` a pure synchronous filter with no `null`, honors per-workspace `resolveUntilCommitHash` / `maxCommitsToResolve`, stops swallowing non-`NoCommitFoundError` errors, and supports empty-commit `Release-As` in both modes.

1. **`src/tasks/commit.ts`**:
   - Export `WorkspaceWithRawCommits` (`ResolvedWorkspace` + `lastReleaseHash`, `lastReleaseTagName`, required `rawCommits: ProviderCommit[]`).
   - Replace `resolveCommitsFromTriggerToLastRelease` with:
     - `fetchRawCommitsFromTriggerToLastRelease(provider, triggerCommitHash, resolvedConfig, pathFilter?)`: resolves stop hash (`resolveUntilCommitHash` first, else `findLastReleaseTag`), fetches `listCommitsInRange`, catches only `NoCommitFoundError` (returns `[]`), and rethrows any other error.
     - `fetchWorkspacesRawCommits(provider, workspaces, triggerCommitHash, isMonorepoMode)`: runs `fetchRawCommitsFromTriggerToLastRelease` in parallel across all workspaces (1 workspace at `"."` in single-repo, N workspaces in monorepo), logs stop hash info + raw commits debug group, and returns `WorkspaceWithRawCommits[]`.

2. **`src/tasks/workspace-detection.ts`**:
   - Export `type AffectedWorkspace = WorkspaceWithRawCommits`.
   - Make `detectAffectedWorkspaces(workspacesWithCommits, triggerCommit, isMonorepoMode): AffectedWorkspace[]` a pure synchronous `.filter(...)` (zero `null`, zero `provider.*` calls):
     - Keeps a workspace if `ws.rawCommits.length > 0` or `resolveManualReleaseAsVersion(triggerCommit, ws.config, isMonorepoMode)` is defined.
     - Uses hyphen ` - ` separators in status logs (`detected - affected`, `no new commits - skipping`).

3. **`src/workflows/review.prepare.ts` & `src/workflows/auto.ts`**:
   - Unify both single-repo and monorepo through `fetchWorkspacesRawCommits(...)` -> `detectAffectedWorkspaces(...)`.
   - When `affectedWorkspaces.length === 0`: throw `SafeExit` in single-repo mode (preserving `skipped` outcome), or log `stepSkip` (`No affected workspaces detected - nothing to release`) and return in monorepo mode.
   - Inside the per-workspace loop, call `parseAndFilterCommits(ws.rawCommits, wsConfig.commitTypes, provider.getConventionalCommitParserOptions())` directly (no `ws.rawCommits !== undefined` check).

4. **Phase 3 verification checkpoint:**
   - Run `deno task check`.
   - Run a verification script with a mock `PlatformProvider` verifying:
     - `fetchWorkspacesRawCommits` calls `findLastReleaseTag` and `listCommitsInRange` at most once per workspace, and `detectAffectedWorkspaces` is pure sync.
     - `ws.config.resolveUntilCommitHash` skips `findLastReleaseTag`.
     - `NoCommitFoundError` yields `[]`, while other errors propagate instead of being swallowed.
     - Empty-commit `Release-As` marks targeted workspaces affected with `rawCommits: []` in both monorepo (`core@2.0.0`) and single-repo (`2.0.0`) modes, and `parseAndFilterCommits([])` + `calculateNextVersion` resolves the forced version.
   - Mark `plan-6.md` status as `completed`.
