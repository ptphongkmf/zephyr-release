# Draft Backlog: Experimental Monorepo Support

Potential issues spotted during code inspection, deferred until observed in real-world test runs.

---

## 1. `buildTagMatchPatterns` wildcards `{{ name }}`, matching tags from any workspace

- **Where:**
  - `src/tasks/tag.ts:106-128` (`templateToRegexPattern`, `buildTagMatchPatterns`)
  - Callers: `src/tasks/workspace-detection.ts:29-33`, `src/tasks/commit.ts:167-171`

- **Problem:**
  - `buildTagMatchPatterns` receives the raw template `"{{ name }}-v{{ nextVersion }}"` without substituting workspace-fixed patterns like `{{ name }}`.
  - `templateToRegexPattern` splits on every `{{ ... }}` token and joins with `.*`, turning `"{{ name }}-v{{ nextVersion }}"` into `/^.*\-v.*$/`.
  - As a result, `provider.findLastReleaseTag(patterns)` matches tags belonging to **any** workspace (for example, `core` can match a newer `cli-v0.6.0` tag as its own last release boundary instead of `core-v*`).
  - Even the comment on `src/tasks/tag.ts:100` describes producing `/^name\-v.*$/`, while the implementation wildcards `{{ name }}` as well.

- **When this will surface:**
  - Once baseline tags (`core-v1.0.0`, `cli-v0.5.0`, `shared-utils-v0.1.0`) are pushed to `origin` and workspaces start releasing at different times (for example, Test Case 4 where `core` releases after `cli` and `shared-utils`).

---

## 2. Per-workspace `SafeExit` aborts the entire monorepo run

- **Where:**
  - `src/workflows/review.prepare.ts:194-197` (`compareNextVersionToCurrentVersion`)
  - `src/workflows/auto.ts:190-193` (`compareNextVersionToCurrentVersion`) and `src/workflows/auto.ts:258-261` (`evaluateAutoReleaseFlowTriggerStrategy`)
  - `src/tasks/calculate-next-version/calculate-version.ts:187-190` (throws `SafeExit` when `nextVersion === currentVersion`)

- **Problem:**
  - In monorepo mode, the `for (const ws of affectedWorkspaces)` loop does not catch `SafeExit` per workspace.
  - If any affected workspace only received non-bumping commits (for example, `chore:` or `docs:`), `compareNextVersionToCurrentVersion` throws `SafeExit`, which exits the entire loop and cancels proposals/releases for all other workspaces that did bump.
  - The same happens in `auto` flow if one workspace does not satisfy `evaluateAutoReleaseFlowTriggerStrategy`.

- **When this will surface:**
  - Any monorepo run where one workspace has only non-bumping commits (such as `chore:` or `docs:`) while another workspace has a `feat:` or `fix:` bump (or in Test 1 before baseline tags are pushed, because `shared-utils` only has `chore: initial repository setup`).
