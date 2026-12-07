# Draft 6: Fix Monorepo Commit Resolution, Release-As Wiring, and Version Log

## 1. Observed CI failure

Test log: `tests/real-world/test-1-baseline/3_error-trigger-commit-not-found-in-workspace/job-logs.txt`

After Plan 5 fixed the `workspace` key leak in `resolveWorkspaces`, Test 1 progressed into `executeReviewPreparePhase`. Workspace `core` completed cleanly, then workspace `cli` crashed during commit resolution:

```text
Error: ❌ Operation Failed! • An error occurred:
  Critical Error: Trigger commit a256becde8c362e0662d115b7f1d232affd958a8 not found after resolved commit entries
Stack trace:
  Error: Critical Error: Trigger commit a256becde8c362e0662d115b7f1d232affd958a8 not found after resolved commit entries
      at resolveCommitsFromTriggerToLastRelease (file:///home/runner/work/_actions/ptphongkmf/zephyr-release/canary/dist/main.mjs:103472:11)
      at async executeReviewPreparePhase (file:///home/runner/work/_actions/ptphongkmf/zephyr-release/canary/dist/main.mjs:104404:35)
```

This is a pre-existing monorepo bug in Zephyr Release, not a GitHub API failure and not a regression from Plan 5.

*(Context note: `test-throwaway` also logged `"no previous release found"` for all 3 workspaces because the local baseline tags `core-v1.0.0`, `cli-v0.5.0`, `shared-utils-v0.1.0` on `9a8e96c0` were not pushed to `origin`. A related tag-matching issue spotted during inspection is deferred to the backlog until observed in CI.)*

---

## 2. Issues inspected

### Issue A (Primary crash): `resolveCommitsFromTriggerToLastRelease` assumes `triggerCommitHash` is in every workspace's filtered commits

- **Where:**
  - `src/tasks/commit.ts:154-265` (matching at `:214-216`, throwing at `:245-249`)
  - Callers: `src/workflows/review.prepare.ts:150-156`, `src/workflows/auto.ts:146-152`
  - Consumer: `src/tasks/calculate-next-version/calculate-version.ts:26-45` (`resolveManualReleaseAsVersion`)

- **Why it happened in `test-throwaway`:**
  - Trigger commit `a256becd` (`"fix: retry test"`) only modified `packages/core/test.txt`.
  - Workspace `core` ran with `pathFilter = "packages/core"` and received 3 commits (`a256becd`, `ef537c30`, `9a8e96c0`). Because `a256becd` was present, `resolvedTriggerCommit` was set and `core` succeeded.
  - Workspace `cli` ran with `pathFilter = "packages/cli"` and received 2 commits (`35f37f6b`, `9a8e96c0`). Because `a256becd` did not touch `packages/cli`, it was excluded by the path filter, leaving `resolvedTriggerCommit === undefined` and hitting the throw at `src/tasks/commit.ts:245-249`.

- **Why the assumption is invalid in monorepo mode:**
  - Any affected workspace whose changes came from an earlier commit (not the HEAD trigger commit itself) will never contain `triggerCommitHash` in its path-filtered commit list. This happens in normal multi-commit pushes and incremental proposal updates.

- **Consumer note:**
  - `resolvedTriggerCommit` is only passed to `resolveManualReleaseAsVersion` (`src/tasks/calculate-next-version/calculate-version.ts:38-42`) to check `Release-As` footers on the trigger commit.
  - `bootstrapData.triggerContext.latestTriggerCommit.parsedCommit` already holds the parsed trigger commit from bootstrap (`src/tasks/operation.ts:39-41`).

---

### Issue B (Related, found while tracing `resolvedTriggerCommit`): `parseReleaseAsFooter` is not wired into `resolveManualReleaseAsVersion`

- **Where:**
  - Defined: `src/tasks/commit.ts:638-660` (`parseReleaseAsFooter`)
  - Not called: `src/tasks/calculate-next-version/calculate-version.ts:116-146` (`resolveManualReleaseAsVersion`)

- **Problem:**
  - `parseReleaseAsFooter` parses monorepo syntax (`Release-As: core@2.0.0`, `Release-As: core@2.0.0, cli@1.5.0`, `Release-As: @scope/pkg@1.0.0`, and global `Release-As: 2.0.0`), but `resolveManualReleaseAsVersion` still calls `canParse(releaseAsNote.text)` directly.
  - `resolveManualReleaseAsVersion` also uses `.find(...)` on `triggerCommit.notes`, which drops any second `Release-As:` line (such as the two-line monorepo example in `README.md`).
  - Targeted monorepo footers like `Release-As: core@2.0.0-rc.1` (Test Case 6 in `real-world-test.md`) will fail `canParse` and be silently ignored.

---

### Issue C (Minor log bug): `currentVersion` logs as `[object Object]`

- **Where:**
  - `src/tasks/calculate-next-version/calculate-version.ts:85-87`

- **Problem:**
  - Logs ``Current version got from version file is ${currentVersion}`` where `currentVersion` is a `SemVer` object, producing:
    `Current version got from version file is [object Object]`.
  - Should format with `format(currentVersion)` (already imported in that file).

---

## 3. Proposed design

1. **Decouple trigger commit from workspace commit resolution:**
   - Use `bootstrapData.triggerContext.latestTriggerCommit.parsedCommit` as the single source of truth for the trigger commit (cleaning nested commit blocks via `cleanCommitMessage` in `src/tasks/operation.ts`).
   - Split `src/tasks/commit.ts` into raw commit fetching and pure `parseAndFilterCommits(...)`. Drop `ResolvedCommitsResult`, drop `resolvedTriggerCommit`, and delete the `if (!resolvedTriggerCommit) throw ...` check.
2. **Wire `Release-As` end-to-end:**
   - Centralize `RELEASE_AS_KEYWORDS` in `src/constants/commit.ts` alongside `ZEPHYR_RELEASE_COMMIT_SIGN` and import it into `src/constants/conventional-commit-parser-options.ts`.
   - Replace standalone `parseReleaseAsFooter` with `extractReleaseAsFromCommit(commit)` in `src/tasks/commit.ts` to read all `release-as` / `release as` notes (line 1 of each `note.text` so trailing trailers like `Signed-off-by:` do not corrupt values) and parse multi-line and comma-separated targets in one pass.
   - Pass `resolvedCommits`, `triggerCommit`, `resolvedConfig` (including `name`), `currentVersion`, and `isMonorepoMode` explicitly into `calculateNextVersion`. Export `resolveManualReleaseAsVersion` so `workspace-detection.ts` reuses the exact same rule.
3. **Unify commit fetching in `commit.ts` and make `detectAffectedWorkspaces` pure sync:**
   - Replace `resolveCommitsFromTriggerToLastRelease` with `fetchRawCommitsFromTriggerToLastRelease` and `fetchWorkspacesRawCommits` in `src/tasks/commit.ts`, used by both single-repo and monorepo workflows.
   - Make `detectAffectedWorkspaces` a pure synchronous filter on `WorkspaceWithRawCommits[]` (required `rawCommits`, no `null`, no `ws.rawCommits !== undefined` branch), and have `review.prepare.ts` / `auto.ts` call `parseAndFilterCommits(ws.rawCommits, ...)` directly (eliminating duplicate `findLastReleaseTag` and `listCommitsInRange` API calls).
   - Respect per-workspace `resolveUntilCommitHash` and `maxCommitsToResolve`, catch only `NoCommitFoundError`, and include workspaces targeted by a valid `Release-As` even when `rawCommits` is empty.
4. **Fix version log formatting:**
   - Use `format(currentVersion)` in `src/tasks/calculate-next-version/calculate-version.ts:86`.

See `plans/plan-6.md` for the phased execution plan.
