# Plan 5: Centralize Config Defaults & Unify Workspace Resolver Pipeline

> **Tracks**: `drafts/draft-5.md`
> **Status**: completed

---

## 1. Goal

1. **Fix the monorepo CI crash** in `src/tasks/workspace-resolver.ts` where `rootConfig`'s `workspace` key leaks into `deepMerge` and fails `ResolvedConfigSchema`'s `v.strictObject` validation (`Expected never but received "workspace"`).
2. **Defensively strip root `versionFiles`** when merging monorepo workspaces so members can never inherit root version files.
3. **Centralize all config defaults** into two nested, config-shaped objects (`SINGLE_REPO_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS`) in a single `src/constants/defaults/config.ts`, replacing the four existing flat default files under `src/constants/defaults/`.
4. **Unify single-repo and monorepo workspace resolution** through one `mode defaults < rootBase < member overrides` merge + `ResolvedConfigSchema` validation pipeline, eliminating `as any`, duplicate `title` defaulting, and the monorepo bug where a custom root `tag.nameTemplate` gets overwritten by `DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE`.

---

## 2. File-by-file changes

### Phase 1: Centralize config defaults (`src/constants/defaults/`)

1. **Create `src/constants/defaults/config.ts`** exporting `SINGLE_REPO_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS`:
   - Plain normal strings (no `const liquid = String.raw`).
   - Exact nested config shape matching `BaseConfigSchema` so every schema module can read defaults from `SINGLE_REPO_CONFIG_DEFAULTS.<path>` AND `workspace-resolver.ts` can pass `SINGLE_REPO_CONFIG_DEFAULTS` / `MONOREPO_CONFIG_DEFAULTS` straight into `deepMerge`.
   - `SINGLE_REPO_CONFIG_DEFAULTS` contains **only** single-repo fields (do **not** put monorepo-exclusive `review.memberBodyTemplate` in `SINGLE_REPO_CONFIG_DEFAULTS`).
   - `MONOREPO_CONFIG_DEFAULTS` spreads `SINGLE_REPO_CONFIG_DEFAULTS` and overrides/adds only monorepo-specific fields (`review.memberBodyTemplate` and `tag.nameTemplate`).
   - Keep `bumpStrategy.major/minor/patch` minimal (`{ countBreakingAs: "commit" as const }`, `{ types: ["feat"] }`, `{ types: ["fix", "perf"] }`) so `JSON.stringify` in schema metadata descriptions does not serialize `Infinity` as `null`.
   - Keep arrays mutable (do not apply top-level `as const`), narrowing literal fields (`"commit-types" as const`, `"commit" as const`, enum values) individually so Valibot `v.optional(v.array(...), defaultVal)` accepts them cleanly.
   - If validating the defaults shape with `satisfies`, use `import type` only to prevent any circular runtime import between `constants/defaults/` and `schemas/configs/`.

   ```ts
   import {
     CommitGroupModes,
     CommitSortOrders,
   } from "../changelog-commit-options.ts";
   import { ConfigFileFormatsWithAuto } from "../file-formats.ts";
   import { ReleaseFlows } from "../release-flows.ts";
   import { TagTypeOptions } from "../release-tag-options.ts";

   export const SINGLE_REPO_CONFIG_DEFAULTS = {
     timeZone: "UTC",
     releaseFlow: ReleaseFlows.review,
     review: {
       draft: false,
       workingBranchNameTemplate: "zephyr-release/{{ triggerBranchName }}",
       titleTemplate: "chore: release {{ releases | format_release_tags }}",
       headerTemplate: "# 🤖 Release Proposal",
       bodyTemplate: "{{ releases | format_proposal_body }}",
       footerTemplate:
         "---\n*This proposal was generated with [Zephyr Release](https://github.com/ptphongkmf/zephyr-release)*",
       labels: {},
     },
     auto: {
       triggerStrategy: {
         type: "commit-types" as const,
       },
     },
     initialVersion: "0.1.0",
     /** See: https://git.io/JqCZL */
     commitTypes: [
       { type: "feat", section: "Features" },
       { type: "fix", section: "Bug Fixes" },
       { type: "perf", section: "Performance Improvements" },
       { type: "revert", section: "Reverts" },
       { type: "docs", section: "Documentation", hidden: true },
       { type: "style", section: "Styles", hidden: true },
       { type: "chore", section: "Miscellaneous Chores", hidden: true },
       { type: "refactor", section: "Code Refactoring", hidden: true },
       { type: "test", section: "Tests", hidden: true },
       { type: "build", section: "Build System", hidden: true },
       { type: "ci", section: "Continuous Integration", hidden: true },
     ],
     maxCommitsToResolve: 100,
     allowedReleaseAsCommitTypes: "<ALL>",
     bumpStrategy: {
       treatMajorAsMinorPreStable: true,
       treatMinorAsPatchPreStable: true,
       major: {
         countBreakingAs: "commit" as const,
       },
       minor: {
         types: ["feat"],
       },
       patch: {
         types: ["fix", "perf"],
       },
       prerelease: {
         enabled: false,
         treatOverrideAsSignificant: false,
       },
       build: {
         enabled: false,
         treatOverrideAsSignificant: false,
       },
     },
     changelog: {
       writeToFile: true,
       path: "CHANGELOG.md",
       commitGroupMode: CommitGroupModes.scopeLast,
       commitSortOrder: CommitSortOrders.alphabetical,
       fileHeaderTemplate: "# Changelog\n\n<br>",
       fileReleaseTemplate: "{{ changelogRelease }}",
       releaseHeaderTemplate:
         "## {{ nextVersion | wrap_compare_latest_tag: tagName }} (\n    {{- YYYY }}-{{ MM }}-{{ DD }}) <!-- timezone: {{ timeZone }} -->",
       releaseSectionHeadingTemplate: "### {{ section }}",
       releaseSectionEntryTemplate:
         "- {% if scope %}**{{ scope }}:** {% endif %}{{ desc | format_commit_references: commit }} ([{{ hash | slice: 0, 7 }}](\n  {{- host }}/{{ namespace }}/{{ repository }}/{{ commitPathPart }}/{{ hash }}))",
       releaseBreakingSectionHeading: "### ⚠ BREAKING CHANGES",
       releaseBreakingSectionEntryTemplate:
         "- {% if scope %}**{{ scope }}:** {% endif %}{{ breakingDesc }}",
       releaseSectionHeadingTemplateAlt: "### {{ sectionAlt }}",
     },
     commit: {
       headerTemplate: "chore: release {{ releases | format_release_tags }}",
     },
     tag: {
       createTag: true,
       nameTemplate: "v{{ nextVersion }}",
       type: TagTypeOptions.lightweight,
       messageTemplate: "Release {{ tagName }}",
     },
     release: {
       createRelease: true,
       prerelease: false,
       draft: false,
       setLatest: true,
       titleTemplate: "{{ tagName }}",
       bodyTemplate: "{{ changelogRelease }}",
     },
     commandHooks: {
       timeout: 60 * 1000,
       continueOnError: false,
       stdoutOverrideFormat: ConfigFileFormatsWithAuto.auto,
     },
   };

   export const MONOREPO_CONFIG_DEFAULTS = {
     ...SINGLE_REPO_CONFIG_DEFAULTS,
     review: {
       ...SINGLE_REPO_CONFIG_DEFAULTS.review,
       memberBodyTemplate: "{{ changelogRelease }}",
     },
     tag: {
       ...SINGLE_REPO_CONFIG_DEFAULTS.tag,
       nameTemplate: "{{ name }}-v{{ nextVersion }}",
     },
   };
   ```

2. **Delete the four old default files under `src/constants/defaults/`:**
   - `src/constants/defaults/auto-release-strategy.ts`
   - `src/constants/defaults/bump-strategy.ts`
   - `src/constants/defaults/commit.ts`
   - `src/constants/defaults/string-templates.ts`

---

### Phase 2: Update config schemas (`src/schemas/configs/`)

Update each config schema to pull its defaults and `Default: ...` metadata descriptions from `SINGLE_REPO_CONFIG_DEFAULTS` (and `MONOREPO_CONFIG_DEFAULTS` for workspace-specific fields). Item-level component defaults (`label.ts`, `commit-type.ts`, `version-file.ts`, `semver-extension.ts`, `auto-release-strategy.ts`, `bump-rule-core.ts`'s `commitsPerBump: Infinity`) stay in their respective component files.

1. **`src/schemas/configs/base-config.ts`**:
   - Replace `DEFAULT_COMMIT_TYPES` import with `SINGLE_REPO_CONFIG_DEFAULTS` from `../../constants/defaults/config.ts`.
   - Use `SINGLE_REPO_CONFIG_DEFAULTS.timeZone`, `.releaseFlow`, `.initialVersion`, `.commitTypes`, `.maxCommitsToResolve`, `.allowedReleaseAsCommitTypes` for `v.optional(...)` defaults and metadata descriptions.

2. **`src/schemas/configs/modules/auto-config.ts`**:
   - Replace `DEFAULT_AUTO_RELEASE_STRATEGY` with `SINGLE_REPO_CONFIG_DEFAULTS.auto.triggerStrategy`.

3. **`src/schemas/configs/modules/bump-strategy-config.ts`**:
   - Replace `DEFAULT_MAJOR/MINOR/PATCH_BUMP_STRATEGY` and inline booleans with `SINGLE_REPO_CONFIG_DEFAULTS.bumpStrategy.treatMajorAsMinorPreStable`, `.treatMinorAsPatchPreStable`, `.major`, `.minor`, `.patch`, `.prerelease`, `.build`.
   - *(Note: `modules/components/bump-rule-core.ts` and `modules/components/bump-rule-extension.ts` keep their per-rule field defaults `countBreakingAs: "commit"`, `commitsPerBump: Infinity`, `enabled: false`, `treatOverrideAsSignificant: false`, or read `enabled` / `treatOverrideAsSignificant` from `SINGLE_REPO_CONFIG_DEFAULTS.bumpStrategy.prerelease`.)*

4. **`src/schemas/configs/modules/changelog-config.ts`**:
   - Replace `string-templates.ts` imports and inline literals with `SINGLE_REPO_CONFIG_DEFAULTS.changelog.*` (`writeToFile`, `path`, `commitGroupMode`, `commitSortOrder`, `fileHeaderTemplate`, `fileReleaseTemplate`, `releaseHeaderTemplate`, `releaseSectionHeadingTemplate`, `releaseSectionEntryTemplate`, `releaseBreakingSectionHeading`, `releaseBreakingSectionEntryTemplate`, `releaseSectionHeadingTemplateAlt`).

5. **`src/schemas/configs/modules/commit-config.ts`**:
   - Replace `DEFAULT_COMMIT_HEADER_TEMPLATE` with `SINGLE_REPO_CONFIG_DEFAULTS.commit.headerTemplate`.

6. **`src/schemas/configs/modules/release-config.ts`**:
   - Replace `DEFAULT_RELEASE_TITLE_TEMPLATE`, `DEFAULT_RELEASE_BODY_TEMPLATE`, and inline booleans with `SINGLE_REPO_CONFIG_DEFAULTS.release.*` (`createRelease`, `prerelease`, `draft`, `setLatest`, `titleTemplate`, `bodyTemplate`).

7. **`src/schemas/configs/modules/review-config.ts`**:
   - Root `ReviewConfigSchema`: replace `string-templates.ts` imports and inline `false` with `SINGLE_REPO_CONFIG_DEFAULTS.review.*` (`draft`, `workingBranchNameTemplate`, `titleTemplate`, `headerTemplate`, `bodyTemplate`, `footerTemplate`, `labels`).
   - `ReviewConfigWorkspaceMemberSchema`: replace `DEFAULT_MEMBER_BODY_TEMPLATE` with `MONOREPO_CONFIG_DEFAULTS.review.memberBodyTemplate`.

8. **`src/schemas/configs/modules/components/command-hook.ts`**:
   - Replace inline `60 * 1000`, `false`, `"auto"` with `SINGLE_REPO_CONFIG_DEFAULTS.commandHooks.timeout`, `.continueOnError`, `.stdoutOverrideFormat`.

9. **`src/schemas/configs/modules/tag-config.ts`** (key mode-dependent change):
   - Replace `DEFAULT_TAG_MESSAGE_TEMPLATE` and inline `true` / `TagTypeOptions.lightweight` with `SINGLE_REPO_CONFIG_DEFAULTS.tag.createTag`, `.type`, `.messageTemplate`.
   - In **`TagConfigSchema`**, remove the Valibot default on `nameTemplate` (`v.optional(nameTemplateSchema)` with no 2nd argument) so an omitted root `tag.nameTemplate` stays `undefined` in `ConfigOutput` instead of clobbering `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` during `deepMerge`. Update its description to document both defaults (`SINGLE_REPO_CONFIG_DEFAULTS.tag.nameTemplate` in single-repo mode, `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` in monorepo mode).
   - In **`TagConfigWorkspaceMemberSchema`**, reference `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` in `nameTemplate`'s description (noting it inherits root `tag.nameTemplate` if explicitly set at root, otherwise defaults to `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate`).
   - Export **`TagConfigResolvedSchema`** as a plain `v.object(...)` (spreading `TagConfigSchema.entries` and overriding `nameTemplate` to required `nameTemplateSchema`, matching `ReviewConfigResolvedSchema` with no `v.metadata(...)` because resolved schemas are only used for internal validation, not JSON Schema generation), and export `TagConfigResolvedOutput = v.InferOutput<typeof TagConfigResolvedSchema>` so `ResolvedConfig["tag"]["nameTemplate"]` remains guaranteed `string`.

10. **`src/schemas/configs/resolved-config.ts`**:
    - Wire `tag: TagConfigResolvedSchema` into `ResolvedConfigSchema` alongside `review: v.optional(ReviewConfigResolvedSchema, {})`.
    - `satisfies Record<keyof BaseConfigOutput | keyof WorkspaceMemberConfigOutput, unknown>` continues to hold with zero changes.

---

### Phase 3: Temporary cast in `src/tasks/runtime-override.ts`

In `src/tasks/runtime-override.ts:108-114`, `config` is typed as `ConfigOutput` (where `config.tag.nameTemplate` is now `string | undefined`). Add a temporary type cast with a `TODO` pointing to the dedicated override sync todo so Plan 5 stays scoped:

```ts
  if (nextVersion) {
    patternContext = addNextVersionPatternContext(patternContext, nextVersion);
    patternContext = await addTagPatternContext(
      patternContext,
      // TODO: remove cast once runtime override sync resolves workspace configs
      // properly (see docs/todo/fix-runtime-config-override-sync/draft-1.md).
      config.tag.nameTemplate as string,
    );
  }
```

---

### Phase 4: Unify resolver and strip root-only keys (`src/run.ts`, `src/tasks/workspace-resolver.ts`)

1. **`src/run.ts`**:
   - Remove the standalone `configResult.config.workspace !== undefined` check and read `{ isMonorepoMode, workspaces }` from `const workspacesResult = resolveWorkspaces(configResult.config)` (matching `inputsResult` and `configResult`). Pass `runSettings.isMonorepoMode` into `bootstrapOperation`.

2. **`src/tasks/workspace-resolver.ts`**:
   - Import `MONOREPO_CONFIG_DEFAULTS` and `SINGLE_REPO_CONFIG_DEFAULTS` from `../constants/defaults/config.ts`.
   - Export `ResolveWorkspacesResult` (`{ isMonorepoMode: boolean; workspaces: ResolvedWorkspace[] }`) and have `resolveWorkspaces(rootConfig)` compute `isMonorepoMode = workspaceEntries !== undefined` once, narrowing `workspaceEntries` natively with no `invariant` or casts.
   - Destructure `workspace` off `rootConfig` unconditionally (fixes the `Invalid key: Expected never but received "workspace"` CI crash).
   - In monorepo mode, defensively strip root `versionFiles` as well (keeps root `versionFiles` in single-repo mode).
   - Route both single-repo (`[[".", {}]]`) and monorepo (`Object.entries(workspaceEntries)`) through `resolveWorkspaceConfig(rootBase, overrides, defaults, path)`:
     - Two sequential `deepMerge` calls with `{ arrays: "replace" }` (`defaults < rootBase`, then `< member`), since `@std/collections`'s `deepMerge` only merges two records per call.
     - `v.safeParse(ResolvedConfigSchema, merged)`
     - Error message: include `for "${label}"` only when `member.name ?? root.name` is set; otherwise emit `Failed to merge workspace config at "${workspacePath}": ...`.
   - Remove `as any`, the duplicate `title` fallback, and the post-parse `if (!member.tag?.nameTemplate)` override.

```ts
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
```

---

### Phase 5: Sync user-facing docs (`docs/config-options.md`, `docs/workspace-config-options.md`)

1. **`docs/config-options.md`**:
   - Repoint all 20 `Default:` links from the four deleted files under `src/constants/defaults/` (`string-templates.ts`, `commit.ts`, `bump-strategy.ts`) to their new paths in `src/constants/defaults/config.ts`.
   - Mirror the updated `TagConfigSchema.entries.nameTemplate` description (both single-repo and monorepo defaults, plus auto-derived match pattern note).
   - Add a note under `version-files` clarifying that it is required at root in single-repo mode and disallowed at root in monorepo mode.

2. **`docs/workspace-config-options.md`**:
   - Mirror `TagConfigWorkspaceMemberSchema.entries.nameTemplate` default (`inherit from root`, or `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` if not set at root).
   - Link `review > member-body-template` default to `MONOREPO_CONFIG_DEFAULTS.review.memberBodyTemplate`.
   - Remove the invalid root `"version-files"` entry from the top-level monorepo example.

---

## 3. Order of execution & verification

1. Create `src/constants/defaults/config.ts` and remove the 4 old files in `src/constants/defaults/`.
2. Update all config schemas in `src/schemas/configs/` (including `TagConfigSchema` / `TagConfigResolvedSchema` without `v.metadata`, and `ResolvedConfigSchema`).
3. Add the temporary `as string` cast + `TODO` comment in `src/tasks/runtime-override.ts:112`.
4. Refactor `src/run.ts` and `src/tasks/workspace-resolver.ts`.
5. Update `docs/config-options.md` and `docs/workspace-config-options.md` to mirror changed descriptions and updated default links.
6. Run `deno task check` and `deno check scripts/gen-json-schema.ts` (verify 0 errors and zero leftover imports from the deleted default files).
7. Run `deno task gen:json-schema` and verify `schemas/v1/config-v1.{kebab,camel,snake}.json`.
8. Run a verification script against `ConfigSchema` + `resolveWorkspaces` covering:
   - Single-repo without `tag.nameTemplate` -> `"v{{ nextVersion }}"`, `title` set by `ResolvedConfigSchema`, no `workspace` key.
   - Single-repo with custom `tag.nameTemplate` -> preserves custom template.
   - Monorepo (`test-throwaway/.zephyr-release.json`), neither root nor member sets `tag.nameTemplate` -> `"{{ name }}-v{{ nextVersion }}"`, no `workspace` key.
   - Monorepo, custom root `tag.nameTemplate`, member omits it -> inherits custom root template.
   - Monorepo, member sets `tag.nameTemplate` -> member wins regardless of root.
   - Monorepo, two members where only one overrides `tag.nameTemplate` -> each resolves independently.
   - Monorepo synthetic input carrying root `versionFiles` + member missing `versionFiles` -> fails validation (proves root `versionFiles` is stripped defensively).
   - Invalid merged config throws with `for "<name>" at "<path>"` when named, and `at "<path>"` (omitting `for ...`) when unnamed.
