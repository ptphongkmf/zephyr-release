# Draft 5: Centralize Config Defaults & Unify Workspace Resolver Pipeline

## 1. Problems to solve

This draft combines three tightly coupled issues in the config defaults and workspace resolver layer.

### A. Current CI crash (`workspace` leaks into `ResolvedConfigSchema`)

In `src/tasks/workspace-resolver.ts`, `resolveWorkspaces` passes the full `rootConfig` (which still carries the `workspace` map) straight into `deepMerge(root, member, { arrays: "replace" })`. Because `ResolvedConfigSchema` uses `v.strictObject` without a `workspace` property, monorepo runs fail immediately after config parsing:

```text
Failed to merge workspace config for "core" at "packages/core": Validation error: Invalid key: Expected never but received "workspace"
  Field: workspace
  Expected: never
  Received: ""workspace""
```

### B. Split resolver pipeline, `as any`, and broken root `tag.nameTemplate` inheritance

In `src/tasks/workspace-resolver.ts`, `resolveWorkspaces` splits into two routes:

1. **Single-repo bypasses validation.** It returns `{ ...rootConfig, title: rootConfig.name ?? "root" } as any`, skipping `ResolvedConfigSchema`, duplicating `title` fallback logic, and relying on `as any`.
2. **Monorepo clobbers root `tag.nameTemplate`.** Lines 81-83 overwrite `result.output.tag.nameTemplate` with `DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE` whenever `!member.tag?.nameTemplate`, wiping out any custom root `tag.nameTemplate` the user configured to share across workspaces.

### C. Scattered, flat config defaults

Defaults currently live in two places:
- Four separate flat-constant files under `src/constants/defaults/` (`auto-release-strategy.ts`, `bump-strategy.ts`, `commit.ts`, `string-templates.ts`).
- Inline literals scattered across `src/schemas/configs/base-config.ts` and `src/schemas/configs/modules/*.ts` (such as `"UTC"`, `"0.1.0"`, `100`, `60 * 1000`, `"CHANGELOG.md"`, `"### ⚠ BREAKING CHANGES"`).

Because they are flat constants instead of config-shaped objects, the resolver cannot reuse them directly in `deepMerge` and would have to maintain separate mini default objects by hand.

---

## 2. Proposed design

### 2.1 Centralize defaults in `src/constants/defaults/config.ts`

Replace the four files in `src/constants/defaults/` (`auto-release-strategy.ts`, `bump-strategy.ts`, `commit.ts`, `string-templates.ts`) with a single `src/constants/defaults/config.ts` exporting two config-shaped objects:

- `SINGLE_REPO_CONFIG_DEFAULTS`
- `MONOREPO_CONFIG_DEFAULTS`

Use plural `DEFAULTS` (spelled out rather than `DEFS`) to match the `constants/defaults/` directory, avoid confusion with JSON Schema `$defs`, and reflect that each object holds the full set of config defaults.

`MONOREPO_CONFIG_DEFAULTS` spreads `SINGLE_REPO_CONFIG_DEFAULTS` and overrides only what differs in monorepo mode (nested spread for nested sections so sibling defaults are kept, with zero duplication):

```ts
import { CommitGroupModes, CommitSortOrders } from "../changelog-commit-options.ts";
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

Key design details for `src/constants/defaults/config.ts`:

- **Exact nested config shape.** Because every path mirrors the schema structure, `SINGLE_REPO_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS` work in two places with one source of truth:
  1. Individual field defaults in `src/schemas/configs/*.ts` (e.g. `SINGLE_REPO_CONFIG_DEFAULTS.changelog.path`, `SINGLE_REPO_CONFIG_DEFAULTS.commandHooks.timeout`).
  2. The lowest-priority `defaults` layer in `deepMerge` inside `src/tasks/workspace-resolver.ts`.
- **Single vs monorepo honesty.** `memberBodyTemplate` is a workspace-only field, so it lives strictly in `MONOREPO_CONFIG_DEFAULTS.review`, not in `SINGLE_REPO_CONFIG_DEFAULTS.review`.
- **No runtime circular imports.** If we add a `satisfies` check against schema input types (`Omit<BaseConfigInput, "versionFiles">`), import those types with `import type` only so there is no circular runtime dependency.
- **Keep arrays mutable (no top-level `as const`).** Valibot's `v.optional(v.array(...), defaultVal)` expects mutable arrays (`T[]`), not `readonly T[]`. Narrow literal fields (`type: "commit-types" as const`, `countBreakingAs: "commit" as const`, or enum constants) individually instead of freezing arrays with top-level `as const`.
- **Strict-object compatibility.** Every key on `SINGLE_REPO_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS` is a valid key on `ResolvedConfigSchema` (`v.strictObject`).

### 2.2 Schema updates (`src/schemas/configs/`)

1. **Pull field defaults from `SINGLE_REPO_CONFIG_DEFAULTS` (and `MONOREPO_CONFIG_DEFAULTS` for workspace-specific fields):**
   - `base-config.ts`: `timeZone`, `releaseFlow`, `initialVersion`, `commitTypes`, `maxCommitsToResolve`, `allowedReleaseAsCommitTypes`.
   - `modules/auto-config.ts`: `triggerStrategy`.
   - `modules/bump-strategy-config.ts`, `modules/components/bump-rule-core.ts`, `modules/components/bump-rule-extension.ts`: `treatMajorAsMinorPreStable`, `treatMinorAsPatchPreStable`, `major`, `minor`, `patch`, `countBreakingAs`, `commitsPerBump`, `enabled`, `treatOverrideAsSignificant`.
   - `modules/changelog-config.ts`: `writeToFile`, `path`, `commitGroupMode`, `commitSortOrder`, all default templates, `releaseBreakingSectionHeading`.
   - `modules/commit-config.ts`: `headerTemplate`.
   - `modules/review-config.ts`: root fields from `SINGLE_REPO_CONFIG_DEFAULTS.review`, `memberBodyTemplate` from `MONOREPO_CONFIG_DEFAULTS.review.memberBodyTemplate`.
   - `modules/tag-config.ts`: `createTag`, `type`, `messageTemplate`, and mode-specific `nameTemplate` description.
   - `modules/release-config.ts`: `createRelease`, `prerelease`, `draft`, `setLatest`, `titleTemplate`, `bodyTemplate`.
   - `modules/components/command-hook.ts`: `timeout`, `continueOnError`, `stdoutOverrideFormat`.

2. **Remove the Valibot default from `TagConfigSchema.entries.nameTemplate` (mode-dependent field):**
   - For fields whose default is identical in single-repo and monorepo (everything except `tag.nameTemplate`), keeping `v.optional(schema, SINGLE_REPO_CONFIG_DEFAULTS.<path>)` in root schemas works cleanly and preserves `"default"` metadata in JSON Schema.
   - For `tag.nameTemplate`, root `TagConfigSchema` must use `v.optional(nameTemplateSchema)` with **no default**, so omitted `tag.nameTemplate` stays `undefined` in `ConfigOutput` and lets `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` win during `deepMerge`. Update its description to document both defaults (`SINGLE_REPO_CONFIG_DEFAULTS.tag.nameTemplate` for single-repo, `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate` for monorepo).
   - Add `TagConfigResolvedSchema` as a plain `v.object(...)` (extending `TagConfigSchema.entries` with required `nameTemplate: nameTemplateSchema`, omitting `v.metadata(...)` since resolved schemas are internal only and are not converted to JSON Schema) and wire it into `ResolvedConfigSchema`, so `ResolvedConfig["tag"]["nameTemplate"]` stays guaranteed `string` everywhere downstream.
   - Keep `docs/config-options.md` and `docs/workspace-config-options.md` in sync with updated schema descriptions and point all default links to `src/constants/defaults/config.ts`.

3. **Temporary type cast in `src/tasks/runtime-override.ts:112` (deferred to separate todo):**
   - `synchronizeRuntimeStateAfterOverride` reads `config.tag.nameTemplate` from root `ConfigOutput`, which becomes `string | undefined` once `TagConfigSchema` drops its default.
   - Fixing runtime overrides properly requires re-resolving `runSettings.workspaces` in `src/workflows/hook-runner.ts` and fixing several `patternContext` rebuild bugs in `src/tasks/runtime-override.ts`, tracked separately in `docs/todo/fix-runtime-config-override-sync/draft-1.md`.
   - For this plan, cast `config.tag.nameTemplate as string` at line 112 with a `// TODO` comment pointing to `docs/todo/fix-runtime-config-override-sync/draft-1.md` so this refactor stays focused.

### 2.3 Unified resolver + defensive root field stripping (`src/tasks/workspace-resolver.ts`)

Unify single-repo and monorepo through one `defaults < rootBase < overrides` merge + `ResolvedConfigSchema` validation pipeline, and strip root-only fields before merging:

- **Always strip `workspace`:** fixes the `Invalid key: Expected never but received "workspace"` crash against `ResolvedConfigSchema`'s `v.strictObject`.
- **Also strip root `versionFiles` in monorepo mode:** defensive guard so workspace members can never inherit root `versionFiles` even if a synthetic or runtime-overridden config carries it. (In single-repo mode, root `versionFiles` is kept.)

```ts
export interface ResolveWorkspacesResult {
  isMonorepoMode: boolean;
  workspaces: ResolvedWorkspace[];
}

export function resolveWorkspaces(
  rootConfig: ConfigOutput,
): ResolveWorkspacesResult {
  const { workspace: workspaceEntries, ...rootWithoutWorkspace } = rootConfig;
  const isMonorepoMode = workspaceEntries !== undefined;

  const defaults = isMonorepoMode
    ? MONOREPO_CONFIG_DEFAULTS
    : SINGLE_REPO_CONFIG_DEFAULTS;

  // Strip `workspace` always (forbidden by ResolvedConfigSchema's strictObject).
  // In monorepo mode, also strip root `versionFiles` defensively so members
  // can never inherit root version files.
  const { versionFiles: _rootVersionFiles, ...monorepoRootBase } =
    rootWithoutWorkspace;
  const rootBase = isMonorepoMode ? monorepoRootBase : rootWithoutWorkspace;

  const members: [path: string, overrides: MemberOverrides][] = isMonorepoMode
    ? Object.entries(workspaceEntries)
    : [[".", {}]];

  const workspaces = members.map(([path, overrides]) => ({
    path,
    config: resolveWorkspaceConfig(rootBase, overrides, defaults, path),
  }));

  return { isMonorepoMode, workspaces };
}
```

Precedence inside `resolveWorkspaceConfig` (two sequential `@std/collections` `deepMerge` calls, since `deepMerge` only accepts two records per call):

```text
mode defaults (SINGLE_REPO_CONFIG_DEFAULTS / MONOREPO_CONFIG_DEFAULTS)
  < rootBase (root config minus `workspace`, and minus `versionFiles` in monorepo)
  < member overrides ({} in single-repo, workspace[path] in monorepo)
```

Then validate `merged` with `v.safeParse(ResolvedConfigSchema, merged)`:
- Eliminates `as any` completely.
- Computes `isMonorepoMode` once inside `resolveWorkspaces` and returns `{ isMonorepoMode, workspaces }` (`ResolveWorkspacesResult`), letting TypeScript narrow `workspaceEntries` natively and matching `getInputs` / `resolveConfig` in `src/run.ts`.
- Omits `for "<label>"` from validation error messages when neither `member.name` nor `root.name` is set (`Failed to merge workspace config at "<path>": ...`).
- `title` fallback (`input.title || input.name || "root"`) runs in one place (`ResolvedConfigSchema`).
- Custom root `tag.nameTemplate` is preserved in monorepo mode when a member does not override it, while omitted root + omitted member falls back to `MONOREPO_CONFIG_DEFAULTS.tag.nameTemplate`.
- Note on `bumpStrategy.major/minor/patch`: because `SINGLE_REPO_CONFIG_DEFAULTS.bumpStrategy.major` includes explicit `commitsPerBump: Infinity` (or minimal `{ countBreakingAs: "commit" }` since `BumpRuleCoreSchema` fills `commitsPerBump`), check JSON Schema `"Default: ..."` formatting in `bump-strategy-config.ts` so the generated description stays readable (`Infinity` becomes `null` under plain `JSON.stringify` unless omitted or formatted via `jsonValueNormalizer`). Keep `{ countBreakingAs: "commit" }`, `{ types: ["feat"] }`, `{ types: ["fix", "perf"] }` minimal (matching existing `DEFAULT_*_BUMP_STRATEGY`) so `JSON.stringify` in schema descriptions stays clean and `BumpRuleCoreSchema` fills the per-rule defaults (`countBreakingAs: "commit"`, `commitsPerBump: Infinity`).

---

## 3. Claude Conversation Reference

<!-- Paste Claude conversation / argument below as a point of reference -->

````md
# Workspace config resolution

Reference for refactoring `resolveWorkspaces` and the config schemas. File: the module that exports `resolveWorkspaces`.

## Goal

Single-repo and monorepo mode run through the same merge and validation path. Mode only decides which defaults object is used and which workspace entries are merged.

## Previous design and why it was replaced

The old code had two routes.

- Single-repo returned `{ ...rootConfig, title }` and skipped the merge and validation.
- Monorepo called `deepMergeWorkspaceConfig`, validated with `ResolvedConfigSchema`, then patched `tag.nameTemplate` on `result.output` when the member did not set one.

Two approaches were tried and rejected.

1. **Inject the monorepo default into the member overrides before merging.** The member layer wins over root, so a custom root `tag.nameTemplate` was overwritten for every workspace.
2. **Compare the root value to the single-repo default and swap it.** This needs a second `deepMerge` before the real one, and it cannot tell "user left it unset" from "user set it to the default string". It is a patch on a patch.

## Root cause

`ConfigSchema` fills in `tag.nameTemplate` with the single-repo default. After parsing, `ConfigOutput` always contains the key, so a merge cannot tell whether the user chose the value. Every workaround exists to reverse that. The fix is to remove the default from the root schema and apply it in one place, as a lowest-priority merge layer.

## Design

Precedence is encoded in merge order, so no code inspects or compares values.

```
mode defaults  <  root config  <  workspace member overrides
(lowest)                                       (highest)
```

Each layer overrides only the keys it sets.

| Situation | Result |
| --- | --- |
| Member sets `tag.nameTemplate` | Member value |
| Root sets a custom `tag.nameTemplate`, member does not | Root value |
| Neither sets it, monorepo | `DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE` |
| Neither sets it, single-repo | Single-repo default (`DEFAULT_TAG_NAME_TEMPLATE`, use the real constant name from the codebase) |

## Target code

```ts
import { deepMerge } from "@std/collections";
import * as v from "@valibot/valibot";
import { type ConfigOutput } from "../schemas/configs/config.ts";
import {
  type ResolvedConfig,
  ResolvedConfigSchema,
} from "../schemas/configs/resolved-config.ts";
import type { WorkspaceMemberConfigOutput } from "../schemas/configs/workspace-member-config.ts";
import type { ResolvedWorkspace } from "../types/workspace-context.ts";
import { formatValibotIssues } from "../utils/formatters/valibot.ts";
import {
  DEFAULT_TAG_NAME_TEMPLATE,
  DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE,
} from "../constants/defaults/string-templates.ts";

type MemberOverrides = Partial<WorkspaceMemberConfigOutput>;
type ModeDefaults = { tag: { nameTemplate: string } };

const SINGLE_REPO_DEFAULTS: ModeDefaults = {
  tag: { nameTemplate: DEFAULT_TAG_NAME_TEMPLATE },
};

const MONOREPO_DEFAULTS: ModeDefaults = {
  tag: { nameTemplate: DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE },
};

/**
 * Resolves workspace configs. Single-repo is one workspace at "." with no
 * overrides, so both modes share the same merge and validation path.
 */
export function resolveWorkspaces(
  rootConfig: ConfigOutput,
): ResolvedWorkspace[] {
  const isMonorepo = rootConfig.workspace !== undefined;

  const defaults = isMonorepo ? MONOREPO_DEFAULTS : SINGLE_REPO_DEFAULTS;
  const members: [path: string, overrides: MemberOverrides][] = isMonorepo
    ? Object.entries(rootConfig.workspace!)
    : [[".", {}]];

  return members.map(([path, overrides]) => ({
    path,
    config: resolveWorkspaceConfig(rootConfig, overrides, defaults, path),
  }));
}

/**
 * Merges defaults < root < member, then validates with ResolvedConfigSchema.
 * ResolvedConfigSchema (not ConfigSchema) keeps workspace-only fields such as
 * `title` and `review.member*Template`, which ConfigSchema strips as unknown keys.
 * `title` fallbacks come from ResolvedConfigSchema, not from this function.
 *
 * @throws if the merged config fails Valibot validation
 */
function resolveWorkspaceConfig(
  root: ConfigOutput,
  member: MemberOverrides,
  defaults: ModeDefaults,
  workspacePath: string,
): ResolvedConfig {
  const merged = structuredClone(
    deepMerge(
      deepMerge(defaults, root, { arrays: "replace" }),
      member,
      { arrays: "replace" },
    ),
  );

  const result = v.safeParse(ResolvedConfigSchema, merged);
  if (!result.success) {
    const label = member.name ?? root.name ?? workspacePath;
    throw new Error(
      `Failed to merge workspace config for "${label}" at "${workspacePath}": ` +
        formatValibotIssues(result.issues),
    );
  }

  return result.output;
}
```

## Required schema changes

1. Remove the default for `tag.nameTemplate` from the root `ConfigSchema`, so `ConfigOutput` leaves the key absent when the user does not set it. Without this, root always overrides the defaults layer and the old problem returns.
2. Keep `tag.nameTemplate` required in `ResolvedConfigSchema`. The defaults layer always supplies it, so validation still passes.
3. Make sure `ResolvedConfigSchema` supplies the `title` fallback (the root `name`, else `"root"`). The resolver no longer sets it.
4. If other fields have mode-dependent defaults, apply the same pattern. Move the default out of `ConfigSchema` and into `SINGLE_REPO_DEFAULTS` and `MONOREPO_DEFAULTS`.

## Edge cases

- **Explicit `undefined`.** A key present with the value `undefined` (for example `tag: { nameTemplate: undefined }`) may overwrite the default in `deepMerge`. Valibot output omits missing optional keys, so schema-parsed input is safe. Hand-built objects in tests are not.
- **Empty string.** The old `!member.tag?.nameTemplate` check replaced `""` with the default. `deepMerge` keeps `""`. If empty templates are invalid, reject them in the schema with `v.minLength(1)`.
- **`workspace` key leaks into each resolved workspace.** The merged config still carries the root's `workspace` map. This matches the old monorepo behavior. If `ResolvedConfigSchema` does not need it, strip it before merging with `const { workspace: _, ...rest } = root`.
- **`deepMerge` typing.** The recursive conditional type of `deepMerge<T, U>` can hit TypeScript instantiation limits on large schemas and loosen the result type. The function returns `result.output`, which Valibot types correctly, so the loose type does not leak out.
- **Arrays.** `{ arrays: "replace" }` is used on both merges, so a member array replaces the root array and does not concatenate.

## Tests to add

- Single-repo, root has no `tag.nameTemplate`. Expect the single-repo default.
- Single-repo, root sets a custom template. Expect the custom template.
- Monorepo, neither root nor member sets a template. Expect `DEFAULT_WORKSPACE_TAG_NAME_TEMPLATE`.
- Monorepo, root sets a custom template, member does not. Expect the root template.
- Monorepo, member sets a template. Expect the member template, regardless of root.
- Monorepo, two members where only one sets a template. Each resolves independently.
- Invalid merged config throws an error that includes the workspace name and path.
- Single-repo output has a `title` supplied by `ResolvedConfigSchema`.
````

---

## 4. Next Steps

- Review `SINGLE_REPO_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS` shape (especially keeping `bumpStrategy.major/minor/patch` minimal so `JSON.stringify` in schema descriptions stays readable without turning `Infinity` into `null`).
- Turn this draft into `plans/plan-5.md` with exact file-by-file steps for:
  1. Creating `src/constants/defaults/config.ts` and removing the four old files in `src/constants/defaults/`.
  2. Updating all config schemas under `src/schemas/configs/` (including `TagConfigSchema` / `TagConfigResolvedSchema` and `ResolvedConfigSchema`).
  3. Adding a temporary type cast at `src/tasks/runtime-override.ts:112` with a `TODO` pointing to `docs/todo/fix-runtime-config-override-sync/draft-1.md`.
  4. Refactoring `src/tasks/workspace-resolver.ts` (strip `workspace`, defensively strip root `versionFiles` in monorepo mode, unify merge + validation with `SINGLE_REPO_CONFIG_DEFAULTS` / `MONOREPO_CONFIG_DEFAULTS`, drop `as any`).
  5. Regenerating JSON Schemas (`deno task gen:json-schema`) and verifying `deno task check` + single-repo and monorepo resolution tests.
