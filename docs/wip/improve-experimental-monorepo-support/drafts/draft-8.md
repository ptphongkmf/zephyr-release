# Draft 8: Fix per-member pattern context scoping, context bleed, and export variables

## 1. Problems found

Auditing `bootstrap.ts`, `pattern-context.ts`, `export-variables.ts`, `run.ts`, `review.prepare.ts`, `review.publish.ts`, and `auto.ts` against `docs/string-templates-and-patterns.md` and `docs/export-variables.md` revealed six tightly coupled bugs in how per-member context and env/output variables are managed.

### Issue A: `memberPatternContext` never sets `name` to `resolvedConfig.name`

- **Where:**
  - `src/workflows/bootstrap.ts:58-64` (`addBasePatternContext` runs once globally with `RootConfigOutput`, setting `patternContext.name = rootConfig.name`, which is `undefined` in multi-member configs like `test-throwaway`)
  - `src/workflows/review.prepare.ts`
  - `src/workflows/auto.ts`
  - `src/workflows/review.publish.ts`

- **Problem:**
  - While `ZR_NAME` env var is re-injected per member (`provider.setEnv("ZR_NAME", resolvedConfig.name)`), `memberPatternContext` is never updated with `resolvedConfig.name`.
  - Consequences:
    1. Default multi-member `tag.nameTemplate` (`"{{ name }}-v{{ nextVersion }}"`) renders as `"-v1.1.0"` instead of `"core-v1.1.0"`.
    2. In `review.publish.ts`, `tagName = "-v1.1.0"` misses the exact marker match `"core-v1.1.0"` in `findWorkspaceMemberChangelogFromProposal`, and `createTag` tries to create a broken Git tag named `"-v1.1.0"` (plus members with the same version collide).
    3. Per-member templates (`memberHeaderTemplate`, `memberBodyTemplate`, `memberFooterTemplate`, `release.titleTemplate`, changelog templates) render `{{ name }}` as empty string instead of the workspace member name.
    4. `ZR_PATTERN_CONTEXT` exported to per-member hooks (`preCalculateVersion`, `postCalculateVersion`, `preTag`, `preRelease`, `postRelease`) has `name: undefined`.

---

### Issue B: Cross-member `patternContext` bleed across loop iterations

- **Where:**
  - `src/workflows/review.prepare.ts` (`patternContext = memberPatternContext;`)
  - `src/workflows/auto.ts` (`patternContext = memberPatternContext;`)
  - `src/workflows/review.publish.ts` (`patternContext = memberPatternContext;`)

- **Problem:**
  - At the end of each workspace member iteration, the workflow overwrites the outer `patternContext` with the finished member's `memberPatternContext`.
  - When member #2 starts its iteration:
    1. Its `preCalculateVersion` hook (which runs before `memberPatternContext` is even created) receives member #1's `currentVersion*`, `nextVersion*`, `tagName`, and `changelogRelease*` in `ZR_PATTERN_CONTEXT`.
    2. If member #2 is on its initial release (`currentVersion === undefined`), `if (currentVersion)` is skipped, so member #2 silently inherits member #1's `currentVersion`, `currentVersionCore`, `currentVersionPre`, and `currentVersionBld`.
    3. During `postCalculateVersion` for member #2, `ZR_PATTERN_CONTEXT` still carries member #1's `changelogRelease*` until changelog generation runs later in the iteration.
    4. In `review.prepare.ts` and `auto.ts`, `preCalculateVersion` passes and reassigns the outer `patternContext`, mixing global and per-member state.

---

### Issue C: Unused `review` field in `AddBaseContextConfigParams`

- **Status:** Parameter rename (`resolvedConfig` -> `rootConfig`) and typing (`RootConfigOutput`) were completed in Plan 7.
- **Remaining cleanup:** `AddBaseContextConfigParams` in `src/tasks/string-templates-and-patterns/pattern-context.ts:50-54` still includes an unused `review: Pick<RootConfigOutput["review"], "workingBranchNameTemplate">` field that `addBasePatternContext` never reads.

---

### Issue D: `ZR_IS_MULTI_MEMBER` is missing during `preRun` and per-member prepare hooks

- **Where:**
  - `src/tasks/export-variables.ts` (`exportBaseOperationVariables`, `exportWorkspaceSummaryVariables`)
  - `src/run.ts`

- **Problem:**
  - `ZR_IS_MULTI_MEMBER` / `zr-is-multi-member` is only exported inside `exportWorkspaceSummaryVariables`, which runs *after* all per-member prepare iterations finish.
  - As a result, `preRun`, `preCalculateVersion`, and `postCalculateVersion` hooks all see `$ZR_IS_MULTI_MEMBER` as empty (failing Test Case 9 in `real-world-test.md`, which expects `$ZR_IS_MULTI_MEMBER` in `preRun`).

---

### Issue E: `review.publish.ts` never exports workspace summary / namespaced variables, and `ZR_NAME` lifecycle is inconsistent

- **Where:**
  - `src/workflows/review.publish.ts` (never calls `exportWorkspaceSummaryVariables`)
  - `src/workflows/review.prepare.ts`, `src/workflows/auto.ts`, `src/workflows/review.publish.ts` (inline `provider.setEnv("ZR_NAME", resolvedConfig.name)` instead of a task helper in `export-variables.ts`)
  - `src/tasks/export-variables.ts:432-444` (`exportWorkspaceSummaryVariables` overwrites `ZR_NAME` and `zr-name` with `affectedMembers[0]` right before `preCommit`)

- **Problem:**
  - During the review publish phase (`preTag`, `preRelease`, `postRelease`, `postRun`), `ZR_WORKSPACE_MEMBERS`, `ZR_AFFECTED_WORKSPACE_MEMBERS`, and per-member `ZR__<name>__*` / `zr--<name>--*` are never exported.
  - Workflows call `provider.setEnv("ZR_NAME", ...)` directly instead of going through `export-variables.ts`.
  - After a per-member loop ends, global hooks (`preCommit`, `postCommit`, `postProposal`, `postRun`) see either `affectedMembers[0]` or the last iterated member in `ZR_NAME`, instead of restoring the root config's `name` (`runSettings.rootConfig.name ?? ""`).

---

### Issue F: `exportFinalOperationVariables` in `run.ts` resets `ZR_PATTERN_CONTEXT` back to bootstrap state

- **Where:**
  - `src/run.ts:92-113` (`executeReviewReleaseFlow` and `executeAutoReleaseFlow` only return `runSettings`, not the final `patternContext`)
  - `src/workflows/review.ts`, `src/workflows/review.prepare.ts`, `src/workflows/review.publish.ts`, `src/workflows/auto.ts`

- **Problem:**
  - After the workflow completes, `run.ts:109-113` calls `exportFinalOperationVariables(provider, "success", bootstrapData!.patternContext)`.
  - That overwrites `ZR_PATTERN_CONTEXT` and `zr-pattern-context` back to the pre-workflow bootstrap context right before `postRun`, wiping `releases`, `nextVersion`, `tagName`, and `changelogRelease`.

---

## 2. Full audit of string patterns (global vs per-member)

Checked every pattern in `src/types/string-patterns.ts` and `src/schemas/configs/workspace-member-config.ts`:

| Pattern | Scope | Changes per member? | Notes |
| --- | --- | --- | --- |
| `host`, `namespace`, `repository`, `commitPathPart`, `referencePathPart` | Global | No | Workspace-wide |
| `triggerBranchName`, `workingBranchName` | Global | No | Shared branch |
| `timeZone` | Global | No | Omitted from `WorkspaceMemberConfigSchema` |
| `isMultiMember` | Global | No | Run-wide boolean |
| `customStringPatterns` | Global | No | Omitted from `WorkspaceMemberConfigSchema` |
| `timestamp`, `YYYY`..`ss`, `now*` | Global | No | Same start time and global `timeZone` |
| **`name`** | **Per-member (root on global)** | **Yes** | `resolvedConfig.name` inside member loops; `rootConfig.name` on global phases |
| **`title`** *(new)* | **Per-member (root name fallback on global)** | **Yes** | `resolvedConfig.title` (`title \|\| name \|\| "root"`); falls back to `rootConfig.name` on global phases in multi-member mode |
| **`memberRelativePath`** *(new)* | **Per-member** | **Yes** | `member.relativePath` (`"packages/core"` or `"."`); cleared on global phases in multi-member mode |
| **`currentVersion`, `currentVersionCore`, `currentVersionPre`, `currentVersionBld`** | **Per-member** | **Yes** | Must reset between members when a member has no current version |
| **`nextVersion`, `nextVersionCore`, `nextVersionPre`, `nextVersionBld`** | **Per-member** | **Yes** | Must not bleed into the next member's `preCalculateVersion` |
| **`tagName`** | **Per-member** | **Yes** | Computed from `memberPatternContext` (requires `name` + `nextVersion`) |
| **`changelogRelease`, `changelogReleaseBody`, `changelogReleaseAlt`, `changelogReleaseBodyAlt`** | **Per-member** | **Yes** | Must not bleed into the next member's `preCalculateVersion` / `postCalculateVersion` |
| `releases` | Global (post-loop) | No | Aggregated across all released workspace members |

---

## 3. Architecture and locked decisions

### Why explicit per-member context beats dynamic injection in `resolveStringTemplate`

1. **Leaves `ZR_PATTERN_CONTEXT` broken.** `exportPreCalculateVersionVariables`, `exportPostCalculateVersionVariables`, `exportPreTagVariables`, `exportPreReleaseVariables`, `exportPostReleaseVariables`, and `executeHookWithOverride` serialize `patternContext` directly without calling `resolveStringTemplate`. Injecting `name` inside `resolveStringTemplate` would make templates and `$ZR_PATTERN_CONTEXT` disagree.
2. **Couples low-level renderers to workspace members.** `resolveStringTemplate(template, context)` is a clean pure wrapper over LiquidJS. Passing workspace member objects or keeping hidden ambient state inside it violates single responsibility.
3. **Does not fix Issue B (cross-member bleed).** Even if `resolveStringTemplate` injected `name`, mutating `patternContext = memberPatternContext` at the end of the loop would still leak `currentVersion`, `nextVersion`, `tagName`, and `changelogRelease` from member #1 to member #2.

### Locked design (ready for Plan 8)

1. **Immutable `basePatternContext` + `setMemberPatternContext` (`src/tasks/string-templates-and-patterns/pattern-context.ts`, `src/types/string-patterns.ts`):**
   - Drop the unused `review` field from `AddBaseContextConfigParams`.
   - Set `title: rootConfig.name` alongside `name: rootConfig.name` in `addBasePatternContext` so pre-loop global context (`workingBranchNameTemplate`, `preRun`) matches post-loop global context.
   - Treat `bootstrapData.patternContext` as immutable `basePatternContext` inside workflows; never overwrite it with a member's `memberPatternContext`.
   - Add `setMemberPatternContext(basePatternContext, member)` called at the **top** of every `for (const member of ...)` iteration (in both single-member and multi-member mode), setting:
     - `name: member.resolvedConfig.name`
     - `title: member.resolvedConfig.title`
     - `memberRelativePath: member.relativePath`
   - Update `docs/string-templates-and-patterns.md` (document `{{ title }}` and `{{ memberRelativePath }}`) and `docs/workspace-member-config-options.md:103` (note `title` is available via `{{ title }}`).

2. **Pure post-loop global context + return final `patternContext` to `run.ts`:**
   - Add a pure helper `buildGlobalPatternContext(basePatternContext, lastMemberPatternContext, releases, rootConfig, isMultiMember)` in `pattern-context.ts` that attaches `releases` onto `lastMemberPatternContext ?? basePatternContext` (preserving single-member root templates like `commit.bodyTemplate: "{{ changelogRelease }}"` and `string-templates-and-patterns.md:134-135`), and in multi-member mode calls `restoreGlobalPatternContext` to restore `name: rootConfig.name` and `title: rootConfig.name` and unset `memberRelativePath: undefined`.
   - Keep `const basePatternContext` untouched for seeding member loops, and keep one outer `let patternContext = basePatternContext` at the top of each workflow (matching `let runSettings = currentRunSettings`), updating it only at phase boundaries via `buildGlobalPatternContext` (never inside member loops). Keep loop-only variables (`memberPatternContext`, and `lastMemberPatternContext` where no list already stores member contexts) scoped right next to their loops.
   - In `run.ts`, update `bootstrapData` via shallow copy (`bootstrapData = { ...bootstrapData, patternContext: hookResult.patternContext }`) instead of mutating `bootstrapData.patternContext` in place.
   - Have `executeReviewPreparePhase`, `executeReviewPublishPhase`, `executeReviewReleaseFlow`, and `executeAutoReleaseFlow` return `{ runSettings, patternContext }` so `run.ts` passes the real final `patternContext` into `exportFinalOperationVariables`.

3. **Clean export variable lifecycle (`src/tasks/export-variables.ts`, `src/types/operation-variables.ts`, `src/run.ts`, workflows):**
   - Move `isMultiMember` (`ZR_IS_MULTI_MEMBER` / `zr-is-multi-member`) into `exportBaseOperationVariables` (passing `runSettings.isMultiMember` from `run.ts`) and remove it from `exportWorkspaceSummaryVariables`.
   - Remove `name` from `exportWorkspaceSummaryVariables`.
   - Export `name` (`ZR_NAME` env and `zr-name` output) in `exportBaseOperationVariables` from `rootConfig.name ?? ""`.
   - Add `exportCurrentMemberVariables(provider, member)` (env-only: sets `ZR_NAME` to `member.resolvedConfig.name ?? ""`) and `restoreGlobalMemberVariables(provider, rootConfig)` (env-only: restores `ZR_NAME` to `rootConfig.name ?? ""` after every per-member loop, before global hooks like `preCommit` and `postRun`, and in `run.ts` on `SafeExit` / error before `postRun`).
   - Call `exportWorkspaceSummaryVariables` in `review.publish.ts` right after Phase 1 (before Phase 2 tag/release hooks) so publish hooks and outputs match prepare/auto.
   - Update `docs/command-hooks.md:178` to reflect that on global hooks, `ZR_NAME` holds the root config's `name` (or empty string if omitted), rather than always being empty.

4. **Related future work (out of scope for Plan 8):**
   - Separating Hook Environment Variables from Action Step Outputs into two explicit channels is tracked in `docs/todo/separate-env-and-output-exports/draft-1.md`.
   - Adding env-only `ZR_RESOLVED_CONFIG` is deferred to a separate follow-up `feat` after that refactor finishes (tracked in the same todo draft).

---

## 4. Open questions

None. All decisions are locked and ready for `plan-8.md`.
