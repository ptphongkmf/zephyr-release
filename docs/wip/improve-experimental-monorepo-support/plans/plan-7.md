# Plan 7: Breaking terminology and naming refactor

> **Tracks**: `drafts/draft-7.md`
> **Status**: ready (all open questions resolved)

---

## 1. Goal

Enforce one consistent vocabulary across source code, schemas, generated JSON Schemas, exported env/output variables, template patterns, logs, user docs, and active WIP docs:

1. **`workspace` vs `workspace member`**: `workspace` (singular) means the whole repository root (`GITHUB_WORKSPACE`, `inputs.workspacePath`, `ZR_WORKSPACE_PATH`). Each project, package, or module configured inside it is a `workspace member` (local variables: `member*`, or `wsMember*` only when another unrelated `member` exists in scope).
2. **`single-member` vs `multi-member`**: replaces the contradictory `"single-repo"` vs `"monorepo"` pair across defaults (`SINGLE_MEMBER_CONFIG_DEFAULTS` / `MULTI_MEMBER_CONFIG_DEFAULTS`), flags (`isMultiMember`), template patterns (`{{ isMultiMember }}`), env/output vars (`ZR_IS_MULTI_MEMBER` / `zr-is-multi-member`), and `docs/` prose (with familiar parentheticals like `single-member mode (a standard repository with one project/package/module)` and `multi-member mode (monorepo)`). `README.md` keeps everyday user-facing wording ("Monorepo Support").
3. **Top-level config key**: renames `workspace` to `workspace-members` (`workspaceMembers` in TypeScript / camelCase, `workspace_members` in snake_case).
4. **Three-tier config naming**: separates raw unparsed root config (`rawRootConfig`), validated root config (`rootConfig: RootConfigOutput` from `RootConfigSchema` in `src/schemas/configs/root-config.ts`, loaded via `loadRootConfig`), and merged execution config (`resolvedConfig: ResolvedConfig` on `ResolvedWorkspaceMember.resolvedConfig`). Eliminates bare `config` from function signatures and runtime structs, and removes the misleading `"internal"` prefix from public exports (`ZR_RAW_ROOT_CONFIG` / `ZR_ROOT_CONFIG`, `ZR_RAW_SOURCE_MODE` / `ZR_SOURCE_MODE`).
5. **Member relative paths**: renames `workspaceRelativePath` (and colliding `workspacePath` in `workspace-resolver.ts:74`) to `memberRelativePath`, renames `path` on member structs/exports to `relativePath`, and renames `ZR__<name>__PATH` / `zr--<name>--path` to `ZR__<name>__RELATIVE_PATH` / `zr--<name>--relative-path`.
6. **Log uniformity**: standardizes all per-member log prefixes (`commit.ts`, `workspace-member-detection.ts`, workflows) to `[${name}] ` (omitted in single-member mode) and subheading banners to `Workspace member: ${name}`.
7. **Doc structural and factual fixes**: renames `docs/workspace-config-options.md` to `docs/workspace-member-config-options.md`, fixes inverted `"workspace root"` wording, puts `workspace-members` under `## Properties` and `WorkspaceMemberConfig` under `## Type Definitions` in `docs/config-options.md`, fixes the required-fields sentence in `docs/workspace-member-config-options.md:9`, and converts camelCase hook names to kebab-case in its hook table.

---

## 2. Corrections and missed items caught during pre-plan verification sweep

Re-reading every target file live and running a full shortform sweep (`ws`, `work`, `cfg`, `conf`, `pkg`, `proj`, `mono`, `single`, `multi`, `repo`, `root`, `internal`, `raw`, `resolved`, `sourceMode`, `ZR_`, `zr-`) caught these items missing or drifted from `draft-7.md`:

1. **Two missed source files**: `src/tasks/operation.ts:5,26-27` (imports `ConfigOutput` from `config.ts`) and `src/workflows/review.ts:27` (`runSettings.config.tag.createTag`).
2. **Three config-tier typing mismatches**: functions receiving `rootConfig` were still importing or picking from `ResolvedConfig` / `*ResolvedOutput`:
   - `src/tasks/string-templates-and-patterns/pattern-context.ts:8,22,37,51-55` (`addCustomPatternContext` and `AddBaseContextConfigParams`)
   - `src/tasks/commit.ts:564-575` (`CommitChangesConfigParams` for `commitChangesToBranch`)
   - `src/tasks/proposal.ts:61-71,258-271` (`CreateProposalContentConfigParams` and `CreateOrUpdateProposalConfigParams`)
3. **Function name corrections from `draft-7.md:145-146`**: `src/tasks/auto-trigger-strategy.ts` exports `evaluateAutoReleaseFlowTriggerStrategy` (already uses `resolvedConfig`, no change needed), and `src/tasks/changelog.ts` exports `generatePrepareChangelogReleaseContent` / `generatePublishChangelogReleaseContent` (both already use `resolvedConfig`; only `prepareChangelogFileToCommit` needs `workspaceRelativePath` -> `memberRelativePath`).
4. **22 missed default-constant references in docs**: `SINGLE_REPO_CONFIG_DEFAULTS` (20 lines in `docs/config-options.md`) and `MONOREPO_CONFIG_DEFAULTS` (1 line in `docs/config-options.md:1295`, 2 lines in `docs/workspace-config-options.md:146,273`).
5. **Missed `"workspace"` JSON keys and links**: 5 JSON blocks in `real-world-test.md` (L146, 473, 656, 713, 799) plus L865/884, `docs/config-options.md:506,1871`, `docs/workspace-config-options.md:5,20`, `docs/export-variables.md:332,359` (`"path"` -> `"relativePath"`), `README.md:42` (`#monorepo-mode-hook-scoping` anchor), `docs/export-variables.md:34-35,50-51` Lifecycle Overview links, and `docs/export-variables.md:332` accuracy mismatch (summary vars export in both modes).
6. **Live working-tree update on `docs/workspace-config-options.md:114-120`**: the fenced code block was already replaced with `<!-- no toc -->` + the 6 plain bullets (shrinking the file to 310 lines; the camelCase hook table is now at L295-306).
7. **Schema test count**: there are 7 files under `tests/schemas/` (`schema-test-1..6` need updates; `schema-test-7-unknown-root-key.jsonc` is already clean). `docs/examples/*` (3 files) has zero affected terms.
8. **Phase 1 verification caveat**: `deno task check` will fail after Phase 1 alone because Phase 1 renames files and exports imported by Phases 2 and 3. Verify Phase 1 with `deno task gen:json-schema` + `deno check scripts/gen-json-schema.ts`, then run full `deno task check` and `deno task build` after Phase 3.

---

## 3. Explicit KEEP list (do not rename)

Do not touch any of these during edits or grep sweeps:

- **Git working branch / proposal**: `workingBranch*`, `setupWorkingBranch`, `WorkingBranchResult`, `workingBranchNameTemplate`, `"working branch"`, `"working proposal"`.
- **Commit working entries**: `WorkingCommitEntry`, `workingEntries`, `"working entries"`, `"working commit entries"` (`src/tasks/commit.ts:143,268-278,325-355`).
- **Workspace root on disk**: `inputs.workspacePath`, `GITHUB_WORKSPACE`, `ZR_WORKSPACE_PATH` / `zr-workspace-path`, `workspace` param in `src/utils/validations/file-path.ts`.
- **Already-canonical member identifiers**: `WorkspaceMemberConfigSchema`, `WorkspaceMemberConfigOutput`, `WorkspaceMemberFields`, all `*WorkspaceMemberSchema` exports, `memberHeaderTemplate*`, `memberBodyTemplate*`, `memberFooterTemplate*`, `memberHeader`, `memberBody`, `memberFooter`, `memberBlock`, `WorkspaceMemberBlockResult`, `resolveWorkspaceMemberBlock`, `WorkspaceSummaryVariables`, `exportWorkspaceSummaryVariables`.
- **GitHub / platform repository API**: `repo`, `repository`, `githubGetRepositoryName`, `{{ repository }}` template pattern (`src/providers/github/*`, `platform-provider.ts:29`, `string-patterns.ts:6`, `defaults/config.ts:82`).
- **Sub-scoped or generic config helpers**: `src/tasks/configs/config-parser.ts` (`parseConfig`, `parsedConfig`, `configStr`, `configFormat`, `configPath`), `changelogConfig` (`changelog.ts:730`), `tagConfig` (`proposal.ts:357`), `countConfig` (`auto-trigger-strategy.ts:117`), `configPath`/`configFormat`/`configOverride`/`configOverrideFormat` input keys, `ZR_CONFIG_OVERRIDE_START`/`END`.
- **Unrelated `"internal"` / `"root"` / `"package"` terms**: `"(internal key name):"` debug headings in `src/tasks/export-variables.ts`, `"internal commands"` in `docs/export-variables.md:3,10,12`, JSON/CST `root` nodes (`json5-parser/update.ts`, `vf-transformer.ts`, `valibot.ts`, `json.ts`, `object.ts`), `?? "root"` fallbacks (deferred to `docs/todo/separate-workspace-id-from-name/`), `"publishing packages to external registries"` (`command-hook.ts:170`), `"@scope/pkg@1.0.0"` (`commit.ts:695,718`).
- **Historical archives**: `docs/archive/*`, `docs/wip/improve-experimental-monorepo-support/plans/plan-1..6.md`, `drafts/draft-3..6.md`, `tests/real-world/test-1-baseline/*`.

---

## 4. Phased implementation plan

### Phase 1: Constants, schemas, core types, and JSON Schema generation

**Files (20 source/script files + 3 regenerated JSON Schemas):**
`src/constants/defaults/config.ts`, `src/schemas/configs/config.ts` (-> `root-config.ts`), `src/schemas/configs/config-preserve-keys.ts`, `src/schemas/configs/base-config.ts`, `src/schemas/configs/workspace-member-config.ts`, `src/schemas/configs/modules/{auto,bump-strategy,changelog,commit,release,review,tag}-config.ts`, `src/schemas/configs/modules/components/{command-hook,version-file}.ts`, `src/types/workspace-context.ts` (-> `workspace-member.ts`), `src/types/{operation-context,operation-variables,release-context,string-patterns}.ts`, `scripts/gen-json-schema.ts`, `schemas/v1/config-v1.{camel,kebab,snake}.json`.

1. **`src/constants/defaults/config.ts`**
   - Rename `SINGLE_REPO_CONFIG_DEFAULTS` -> `SINGLE_MEMBER_CONFIG_DEFAULTS` (L13) and `MONOREPO_CONFIG_DEFAULTS` -> `MULTI_MEMBER_CONFIG_DEFAULTS` (L112-119).

2. **Rename `src/schemas/configs/config.ts` -> `src/schemas/configs/root-config.ts`** (delete old `config.ts`)
   - Merge the inner `const RootConfigSchema = v.object({ ... })` (L10-38) directly into a single exported `export const RootConfigSchema = v.pipe(v.object({ ... }), ...)` (removing `ConfigSchema`).
   - Rename inferred types to `type _RootConfigInput = v.InferInput<typeof RootConfigSchema>;` and `export type RootConfigOutput = v.InferOutput<typeof RootConfigSchema>;`.
   - Rename property key `workspace` -> `workspaceMembers` (L24, L53, L55, L62, L64).
   - Update `ROOT_VERSION_FILES_REQUIRED_MSG` and `ROOT_VERSION_FILES_FORBIDDEN_MSG` (L44-47): replace `"workspace"` with `"workspaceMembers"`.
   - Update comments (L13-18, L43) and `workspaceMembers` description (L32-36): `"Workspace members for multi-member mode (monorepo). Each key is the relative path from the workspace/repository root to the workspace member directory (e.g., \"packages/core\").\nIf omitted, Zephyr Release operates in single-member mode (a standard repository with one project/package/module)."`

3. **`src/schemas/configs/config-preserve-keys.ts`**
   - Update import to `import type { RootConfigOutput } from "./root-config.ts";`.
   - Change L6 `"workspace" satisfies keyof ConfigOutput` -> `"workspaceMembers" satisfies keyof RootConfigOutput`.

4. **All schema files importing defaults (9 files)**
   - Update `SINGLE_REPO_CONFIG_DEFAULTS` -> `SINGLE_MEMBER_CONFIG_DEFAULTS` and `MONOREPO_CONFIG_DEFAULTS` -> `MULTI_MEMBER_CONFIG_DEFAULTS` across:
     - `src/schemas/configs/base-config.ts` (L8, 65, 69, 84, 90, 97, 100, 113, 119, 127, 131, 147, 152)
     - `src/schemas/configs/modules/auto-config.ts` (L2, 19, 24)
     - `src/schemas/configs/modules/bump-strategy-config.ts` (L10, 37, 41, 47, 51, 58, 65, 76, 83, 94, 101, 113, 122)
     - `src/schemas/configs/modules/changelog-config.ts`
     - `src/schemas/configs/modules/commit-config.ts`
     - `src/schemas/configs/modules/release-config.ts`
     - `src/schemas/configs/modules/review-config.ts`
     - `src/schemas/configs/modules/tag-config.ts`
     - `src/schemas/configs/modules/components/command-hook.ts` (L5, 52, 56, 62, 66, 72, 78)

5. **Schema descriptions and comments** (hover tooltips use `workspace/repository root` so users have full clarity without surrounding doc context)
   - `src/schemas/configs/base-config.ts`: L61 `name` description -> `"Project/package/module name, available in string templates as {{ name }}."`.
   - `src/schemas/configs/workspace-member-config.ts`: update L25 (`BaseCoreConfigSchema` -> `BaseConfigSchema`, `per-workspace` -> `per-member`), L59 (`member section heading`), L65 (`this workspace member's`), L71-72 (`Per-member`, `multi-member mode`), L76 (`Per-member`), L87 (`per workspace member`), L116-117 & L124-125 (`Per-member`, `per-member`), L134 (`in multi-member mode (monorepo).`).
   - `src/schemas/configs/modules/changelog-config.ts`: L17-18 (`workspace/repository root`, `multi-member mode (monorepo)`, `workspace member directory`, `workspace member path key`); L169, 192, 209, 233, 257, 280, 320, 338, 355, 372, 396, 412, 435, 451, 467 (`repository root` -> `workspace/repository root`, `monorepo mode` -> `multi-member mode (monorepo)`).
   - `src/schemas/configs/modules/components/version-file.ts`: L11-12 (`workspace/repository root`, `multi-member mode (monorepo)`, `workspace member directory`, `workspace member path key`).
   - `src/schemas/configs/modules/commit-config.ts`: L26 (`repo root` -> `workspace/repository root`); L53, 73, 93 (`repository root` -> `workspace/repository root`, `monorepo mode` -> `multi-member mode (monorepo)`).
   - `src/schemas/configs/modules/release-config.ts`: L94, 111, 132, 149 (`repository root` -> `workspace/repository root`, `monorepo mode` -> `multi-member mode (monorepo)`).
   - `src/schemas/configs/modules/review-config.ts`: L200, 202, 222-224, 244, 246 (`per-member section ...`, `per-member markers`, `for this workspace member`); L67, 90, 111, 134, 211, 236, 255 (`repository root` -> `workspace/repository root`, `monorepo mode` -> `multi-member mode (monorepo)`).
   - `src/schemas/configs/modules/tag-config.ts`: L46-47 comment (`RootConfigOutput`, `workspace-member-resolver.ts`, `SINGLE_MEMBER_CONFIG_DEFAULTS` vs `MULTI_MEMBER_CONFIG_DEFAULTS`); L54, 56 (`(single-member)` / `(multi-member)`); L107 (`repository root` -> `workspace/repository root`, `monorepo mode` -> `multi-member mode (monorepo)`).
   - `src/schemas/configs/modules/components/command-hook.ts`: L88, 98, 108, 119, 129, 138, 149, 159, 169, 180 (`repository root` -> `workspace/repository root`).

6. **Core type files (`src/types/**`)**
   - Rename `src/types/workspace-context.ts` -> `src/types/workspace-member.ts` (delete old file):
     ```ts
     export interface ResolvedWorkspaceMember {
       /** Relative path from workspace root (e.g. "packages/core", or "." in single-member mode) */
       relativePath: string;
       /**
        * Fully merged config (mode defaults < root config < workspace member overrides),
        * validated through ResolvedConfigSchema in both single-member and multi-member modes.
        */
       resolvedConfig: ResolvedConfig;
     }
     ```
   - `src/types/operation-context.ts`: import `RootConfigOutput` from `../schemas/configs/root-config.ts` and `ResolvedWorkspaceMember` from `./workspace-member.ts`. Update `OperationRunSettings`:
     ```ts
     export interface OperationRunSettings {
       rawInputs: ProviderInputs;
       inputs: InputsOutput;
       rawRootConfig: object;
       rootConfig: RootConfigOutput;
       isMultiMember: boolean;
       workspaceMembers: ResolvedWorkspaceMember[];
     }
     ```
   - `src/types/operation-variables.ts`:
     - In `OperationVariables`, `BaseOperationVariables`, and `DynamicOperationVariables`: rename `sourceMode` -> `rawSourceMode`, `internalSourceMode` -> `sourceMode`, `config` -> `rawRootConfig`, `internalConfig` -> `rootConfig`.
     - Rename `WorkspaceVariableData` -> `WorkspaceMemberVariableData`; fix L122 JSDoc (`/** Workspace member name */`), rename `path` -> `relativePath` (L128-129 JSDoc: `/** Relative path from workspace root */`).
     - In `WorkspaceSummaryVariables`: rename `isMonorepo` -> `isMultiMember`, `workspaces` -> `workspaceMembers`, `affectedWorkspaces` -> `affectedWorkspaceMembers`; update L133-145 JSDoc to multi-member / workspace member wording.
   - `src/types/release-context.ts`: update L2-5 JSDoc (`Per-member release data`, `one workspace member`, `single-member mode`, `member loop`).
   - `src/types/string-patterns.ts`: L14 `"isMonorepo"` -> `"isMultiMember"`.

7. **`scripts/gen-json-schema.ts` & JSON Schema regeneration**
   - Update import (L8-11) to `RootConfigSchema` from `../src/schemas/configs/root-config.ts`.
   - Update L41 `toJsonSchema(RootConfigSchema, ...)` and L53 `if: { not: { required: ["workspaceMembers"] } }`.
   - Run `deno check scripts/gen-json-schema.ts` and `deno task gen:json-schema`.
   - Verify generated `schemas/v1/config-v1.{camel,kebab,snake}.json` contain `"workspaceMembers"`, `"workspace-members"`, and `"workspace_members"` in both `properties` and `if.not.required`.

---

### Phase 2: Utils, tasks, and transformers

**Files (18 files):**
`src/utils/transformers/case.ts`, `src/tasks/configs/config.ts` (-> `root-config.ts`), `src/tasks/operation.ts`, `src/tasks/workspace-resolver.ts` (-> `workspace-member-resolver.ts`), `src/tasks/workspace-detection.ts` (-> `workspace-member-detection.ts`), `src/tasks/commit.ts`, `src/tasks/changelog.ts`, `src/tasks/calculate-next-version/{previous-version,calculate-version}.ts`, `src/tasks/version-files/version-file.ts`, `src/tasks/file.ts`, `src/tasks/proposal.ts`, `src/tasks/tag.ts`, `src/tasks/release.ts`, `src/tasks/export-variables.ts`, `src/tasks/runtime-override.ts`, `src/tasks/string-templates-and-patterns/{pattern-context,transformers}.ts`.

1. **`src/utils/transformers/case.ts`**
   - Rename `toWorkspaceEnvKey(workspaceName, varName)` -> `toWorkspaceMemberEnvKey(memberName, varName)` and `toWorkspaceOutputKey(workspaceName, varName)` -> `toWorkspaceMemberOutputKey(memberName, varName)`.
   - Update JSDoc on L13, 22, 30, 39 (`workspace member name`, `Workspace-member-specific env/output key`).

2. **Rename `src/tasks/configs/config.ts` -> `src/tasks/configs/root-config.ts`** (delete old file)
   - Import `RootConfigOutput`, `RootConfigSchema` from `../../schemas/configs/root-config.ts`.
   - Rename `ResolveConfigInputsParams` -> `LoadRootConfigInputsParams`, `ResolvedConfigContext` -> `LoadRootConfigResult { rawRootConfig: object; rootConfig: RootConfigOutput }`, and `resolveConfig` -> `loadRootConfig`.
   - Rename local `resolvedFinalConfigResult` -> `parsedRootConfigResult`; update logs at L109 (`"Merging and validating root config..."`), L147 (`loadRootConfig.name`), L152 (`"Loaded root config:"`).

3. **`src/tasks/operation.ts`**
   - Import `RootConfigOutput` from `../schemas/configs/root-config.ts` and update L26-27 (`RootConfigOutput["commitTypes"]`, `RootConfigOutput["releaseFlow"]`).

4. **Rename `src/tasks/workspace-resolver.ts` -> `src/tasks/workspace-member-resolver.ts`** (delete old file)
   - Update imports: `RootConfigOutput` (`root-config.ts`), `ResolvedWorkspaceMember` (`workspace-member.ts`), `SINGLE_MEMBER_CONFIG_DEFAULTS`, `MULTI_MEMBER_CONFIG_DEFAULTS`.
   - Rename `ResolveWorkspacesResult` -> `ResolveWorkspaceMembersResult { isMultiMember: boolean; workspaceMembers: ResolvedWorkspaceMember[] }`.
   - Update `type RootBaseConfig = Omit<RootConfigOutput, "workspaceMembers">;`.
   - Rename `resolveWorkspaces` -> `resolveWorkspaceMembers(rootConfig: RootConfigOutput)` and `resolveWorkspaceConfig` -> `resolveWorkspaceMemberConfig(rootBase, memberOverrides, defaults, memberRelativePath)`.
   - Destructure `{ workspaceMembers: workspaceMemberEntries, ...rootWithoutMembers } = rootConfig;`, rename `monorepoRootBase` -> `multiMemberRootBase`, map entries to `{ relativePath, resolvedConfig: resolveWorkspaceMemberConfig(...) }`.
   - Update error string (L88): `` `Failed to merge workspace member config ${target}: ` ``; update JSDoc/comments (L28-30, 42-44, 64-66).

5. **Rename `src/tasks/workspace-detection.ts` -> `src/tasks/workspace-member-detection.ts`** (delete old file)
   - Import `WorkspaceMemberWithRawCommits` from `./commit.ts`.
   - Rename `AffectedWorkspace` -> `AffectedWorkspaceMember` and `detectAffectedWorkspaces` -> `detectAffectedWorkspaceMembers(membersWithCommits, triggerCommit, isMultiMember)`.
   - Loop var `member`; update L19 log prefix to `` const prefix = isMultiMember ? `[${member.resolvedConfig.name}] ` : ""; ``; update L29 `member.resolvedConfig` and JSDoc (L8-12).

6. **`src/tasks/commit.ts`**
   - Import `ResolvedWorkspaceMember` from `../types/workspace-member.ts` and `RootConfigOutput` from `../schemas/configs/root-config.ts`.
   - Rename `WorkspaceWithRawCommits` -> `WorkspaceMemberWithRawCommits` (extends `ResolvedWorkspaceMember`).
   - Rename `fetchWorkspacesRawCommits` -> `fetchWorkspaceMembersRawCommits(provider, workspaceMembers, triggerCommitHash, isMultiMember)`; loop var `member`, read `member.relativePath` and `member.resolvedConfig`, update L226 log prefix to `` const prefix = isMultiMember ? `[${member.resolvedConfig.name}] ` : ""; ``.
   - Rename `resolveWorkspaceFilePath` -> `resolveWorkspaceMemberFilePath(filePath, memberRelativePath)` (L408-414) and `prepareChangesToCommit` param `workspaceRelativePath` -> `memberRelativePath` (L423, 441, 444, 461, 465).
   - Fix `CommitChangesConfigParams` (L564-575) to pick from `RootConfigOutput` (`RootConfigOutput["releaseFlow"]`, `RootConfigOutput["commit"]`), and rename `commitChangesToBranch` param `resolvedConfig` -> `rootConfig` (L581, 591, 599).
   - Rename `ParsedReleaseAs.workspaces` -> `workspaceMembers` (L686, 700, 724) and update JSDoc (L204-205, 403-407, 693-694).

7. **Member-path and version/changelog tasks**
   - `src/tasks/changelog.ts`: rename `workspaceRelativePath` -> `memberRelativePath` in `prepareChangelogFileToCommit` (L735, 747, 749).
   - `src/tasks/calculate-next-version/previous-version.ts`: rename `workspaceRelativePath` -> `memberRelativePath` (L26, 39).
   - `src/tasks/calculate-next-version/calculate-version.ts`: rename `isMonorepoMode` -> `isMultiMember` (L30, 44, 130, 135) and L136 `parsed.workspaceMembers.get(name)`.
   - `src/tasks/version-files/version-file.ts`: rename `workspaceRelativePath` -> `memberRelativePath` in `getVersionSemVerFromVersionFile` (L44, 46, 48) and `prepareVersionFilesToCommit` (L94, 99, 101).
   - `src/tasks/file.ts`: L48 `"outside the repository"` -> `"outside the workspace/repository root"`.

8. **Proposal, tag, and release tasks**
   - `src/tasks/proposal.ts`: import `RootConfigOutput` from `../schemas/configs/root-config.ts`; type `CreateProposalContentConfigParams` (L61-71) and `CreateOrUpdateProposalConfigParams` (L258-271) from `RootConfigOutput["review"]`; rename `config` -> `rootConfig` in `createProposalContent` (L79, 89) and `createOrUpdateProposal` (L285, 293, 302); keep `ReviewConfigResolvedOutput` and `resolvedConfig` on `resolveWorkspaceMemberBlock` (L161-194); update L244 comment (`per-member markers`), L346 log (`workspace member(s)`), and rename `findWorkspaceChangelogFromProposal` -> `findWorkspaceMemberChangelogFromProposal` (L354).
   - `src/tasks/tag.ts`: rename `createTag` param `config` -> `resolvedConfig` (L33, 43).
   - `src/tasks/release.ts`: rename `createRelease` param `config` -> `resolvedConfig` (L45, 49, 62).

9. **Export variables, runtime override, and pattern context**
   - `src/tasks/export-variables.ts`:
     - Update imports: `RootConfigOutput` (`root-config.ts`), `WorkspaceMemberVariableData`, `toWorkspaceMemberEnvKey`, `toWorkspaceMemberOutputKey`.
     - `exportBaseOperationVariables`: rename options `rawConfig` -> `rawRootConfig`, `config` -> `rootConfig`; export keys `rawSourceMode: rawInputs.sourceMode ?? ""`, `sourceMode: JSON.stringify(inputs.sourceMode)`, `rawRootConfig: JSON.stringify(rawRootConfig, jsonValueNormalizer)`, `rootConfig: JSON.stringify(rootConfig, jsonValueNormalizer)`.
     - `exportPostProposalVariables`: rename option `config` -> `rootConfig`.
     - `exportWorkspaceSummaryVariables`: params `isMultiMember`, `currentMemberName`, `allMemberData: WorkspaceMemberVariableData[]`, `affectedMemberNames: string[]`; export keys `isMultiMember`, `name`, `workspaceMembers`, `affectedWorkspaceMembers`; loop var `member`, `memberVars` with `relativePath: member.relativePath` using `toWorkspaceMemberEnvKey` / `toWorkspaceMemberOutputKey`; update L476 debug log to `relativePath=${member.relativePath}`; fix L424-432 JSDoc (including removing the false L431 single-member claim).
   - `src/tasks/runtime-override.ts`:
     - Import `RootConfigOutput` (`root-config.ts`) and `DynamicOperationVariables` (`operation-variables.ts`).
     - Rename `SynchronizeRuntimeStateParams` fields `config` -> `rootConfig`, `rawConfig` -> `rawRootConfig`.
     - Update L55 JSDoc (`ZR_RAW_ROOT_CONFIG`, `ZR_ROOT_CONFIG`), L86 `currentPatternContext.isMultiMember`, L112 comment (`workspace member configs`), and L126-130 `staleExports` keys to `rawRootConfig`, `rootConfig`, `patternContext` (adding `satisfies Pick<DynamicOperationVariables, "rawRootConfig" | "rootConfig" | "patternContext">`).
   - `src/tasks/string-templates-and-patterns/pattern-context.ts`:
     - Replace `ResolvedConfig` and `ReviewConfigResolvedOutput` imports (L8, 22) with `RootConfigOutput` from `../../schemas/configs/root-config.ts`.
     - Update `addCustomPatternContext` (L37) and `AddBaseContextConfigParams` (L51-55) to pick from `RootConfigOutput`.
     - In `addBasePatternContext`: rename `resolvedConfig` -> `rootConfig`, `isMonorepoMode` -> `isMultiMember`, emit shorthand property `isMultiMember`.
   - `src/tasks/string-templates-and-patterns/transformers.ts`: L163-165 `isMonorepo` -> `isMultiMember`.

---

### Phase 3: Workflows and entrypoint (`src/run.ts`, `src/workflows/**`)

**Files (7 files):**
`src/run.ts`, `src/workflows/{bootstrap,hook-runner,review,auto,review.prepare,review.publish}.ts`.

1. **`src/run.ts`**
   - Import `loadRootConfig` (`./tasks/configs/root-config.ts`) and `resolveWorkspaceMembers` (`./tasks/workspace-member-resolver.ts`).
   - Update step logs L32/37 (`"Starting/Finished: Load root config from file and override"`), comment L39 (`// Resolve workspace members //`), locals `rootConfigResult`, `workspaceMembersResult`.
   - Update `runSettings` construction and every access (`rawRootConfig`, `rootConfig`, `isMultiMember`, `workspaceMembers`) across L43-131.

2. **`src/workflows/bootstrap.ts`**
   - Import `RootConfigOutput` (`../schemas/configs/root-config.ts`); rename params `config` -> `rootConfig` and `isMonorepoMode` -> `isMultiMember` (L38-89).

3. **`src/workflows/hook-runner.ts`**
   - Import `RootConfigSchema` (`../schemas/configs/root-config.ts`).
   - Update all `runSettings.rawConfig` -> `runSettings.rawRootConfig`, `runSettings.config` -> `runSettings.rootConfig`, L128 `RootConfigSchema`, L144-150 object properties, and logs L108 (`"Merging stdout override with current root config..."`) / L136 (`"Validated stdout override root config:"`).

4. **`src/workflows/review.ts`**
   - L27: `runSettings.config.tag.createTag` -> `runSettings.rootConfig.tag.createTag`.

5. **`src/workflows/auto.ts`**
   - Update imports: `fetchWorkspaceMembersRawCommits`, `AffectedWorkspaceMember`, `detectAffectedWorkspaceMembers` (`../tasks/workspace-member-detection.ts`).
   - Rename `WorkspaceReleaseData` -> `MemberReleaseData` (`member: AffectedWorkspaceMember`).
   - Rename locals: `workspacesWithCommits` -> `membersWithCommits`, `affectedWorkspaces` -> `affectedMembers`, `workspaceReleaseDataList` -> `memberReleaseDataList`, `ws` -> `member`, `wsConfig` -> `resolvedConfig`, `wsLabel` -> `memberLabel`, `wsPatternContext` & `wsPatternCtx` -> `memberPatternContext`, `wsChangesData` -> `memberChangesData`, `wsData` -> `memberData`.
   - Update property accesses: `runSettings.rootConfig`, `runSettings.isMultiMember`, `runSettings.workspaceMembers`, `member.relativePath`, `member.resolvedConfig`, `memberData.member.resolvedConfig`, summary data `relativePath: affectedMembers[i]!.relativePath` (L350), `exportPostProposalVariables` `{ rootConfig: runSettings.rootConfig }` (L408).
   - Update subheadings (L144, 452) to `logger.subHeading(\`Workspace member: ${resolvedConfig.name}\`)`, step logs (L109, 121, 130), invariants (L142, 442, 451) to `"Workspace member name is required in multi-member mode"`, and phase/inline comments.

6. **`src/workflows/review.prepare.ts`**
   - Update imports: `fetchWorkspaceMembersRawCommits`, `detectAffectedWorkspaceMembers` (`../tasks/workspace-member-detection.ts`).
   - Rename `WorkspaceVersionData` -> `MemberVersionData`.
   - Rename locals: `workspacesWithCommits` -> `membersWithCommits`, `affectedWorkspaces` -> `affectedMembers`, `workspaceVersionDataMap` -> `memberVersionDataMap`, `firstWsVersionData` -> `firstMemberVersionData`, `ws` -> `member`, `wsConfig` -> `resolvedConfig`, `wsLabel` -> `memberLabel`, `wsPatternContext` -> `memberPatternContext`, `wsChangesData` -> `memberChangesData`.
   - Update property accesses: `runSettings.rootConfig`, `runSettings.isMultiMember`, `runSettings.workspaceMembers`, `member.relativePath`, `member.resolvedConfig`, summary data `relativePath: affectedMembers[i]!.relativePath` (L342).
   - Update subheading (L129) to `logger.subHeading(\`Workspace member: ${resolvedConfig.name}\`)`, step logs (L91, 103, 112), invariant (L127), and comments.

7. **`src/workflows/review.publish.ts`**
   - Update import: `findWorkspaceMemberChangelogFromProposal`.
   - Rename `workspaces` -> `workspaceMembers`, `WorkspacePublishData` -> `MemberPublishData { resolvedConfig: ResolvedConfig; relativePath: string; patternContext: StringPatternContext; nextVersionStr: string }`, `workspacePublishDataList` -> `memberPublishDataList`.
   - Rename locals: `ws` -> `member`, `wsConfig` -> `resolvedConfig`, `wsLabel` -> `memberLabel`, `wsPatternContext` & `wsPatternCtx` -> `memberPatternContext`, `wsChangelog` -> `memberChangelog`, `wsData` -> `memberData`.
   - Update property accesses: `runSettings.rootConfig` (L173, 301-302), `runSettings.isMultiMember`, `runSettings.workspaceMembers`, `member.relativePath`, `member.resolvedConfig`, `memberData.relativePath`, `memberData.resolvedConfig`.
   - Update subheadings (L77, 193) to `logger.subHeading(\`Workspace member: ${resolvedConfig.name}\`)`, invariants (L75, 183, 192), and comments.

8. **Code verification checkpoint (after Phases 1-3)**
   - Run `deno task check` (expect 0 errors).
   - Run `deno task build` (expect clean bundle).
   - Run a post-refactor sweep across `src/` and `scripts/` checking for any lingering `ws[A-Z_]`, `\bws\b`, `SINGLE_REPO_CONFIG_DEFAULTS`, `MONOREPO_CONFIG_DEFAULTS`, `isMonorepo`, `ConfigOutput`, `ConfigSchema`, `ResolvedWorkspace\b`, `AffectedWorkspace\b`, `resolveWorkspaces`, `detectAffectedWorkspaces`, `fetchWorkspacesRawCommits`, `workspaceRelativePath`, `internalConfig`, `internalSourceMode`, `ZR_WORKSPACES`, `ZR_AFFECTED_WORKSPACES`, `ZR_IS_MONOREPO`, `ZR_CONFIG\b`, `ZR_INTERNAL_`.

---

### Phase 4: User-facing docs, `action.yml`, and `README.md`

**Files (8 files; `docs/examples/*` verified clean and unchanged):**
`action.yml`, `README.md`, `docs/command-hooks.md`, `docs/config-options.md`, `docs/export-variables.md`, `docs/input-options.md`, `docs/string-templates-and-patterns.md`, `docs/workspace-config-options.md` (-> `docs/workspace-member-config-options.md`).

1. **`action.yml`**
   - L15: `project root` -> `workspace root`.

2. **`README.md`** (keeps everyday "Monorepo Support" framing while fixing member misnomers and updated links)
   - L40: ``[`workspace-members`](./docs/config-options.md#workspace-members-optional)``; `Each workspace` -> `Each workspace member`; `[full workspace member config reference](./docs/workspace-member-config-options.md)`.
   - L41: `Affected Member Detection`; `Only workspace members`.
   - L42: `Per-Member Hooks`; `once per workspace member`; `Each workspace member`; update link anchor to `./docs/command-hooks.md#multi-member-mode-monorepo-hook-scoping`.
   - L43: `per-member data`; update link anchor to `./docs/export-variables.md#workspace-member-variables-multi-member--monorepo-mode` (double hyphen from GitHub slugifying ` / `).
   - L200: `**Single-repo:**` -> `**Standard repository (single project/package/module):**`.
   - L210, 219-221: `specific workspace members`, `all workspace members`, `specific workspace member`, `Member-scoped overrides`.

3. **`docs/command-hooks.md`** (terminology only; keep L176 `"ignored"` and L181 `"strictly invalid"` / hook list untouched for the separate command-hook schema cleanup)
   - L143: `## Multi-Member Mode (Monorepo): Hook Scoping`.
   - L145, 152-153, 157-159, 162, 164, 166, 168, 170, 176, 178, 181: replace `per-workspace` / `Per-workspace` -> `per-member` / `Per-member`, `Workspace-level` -> `Member-level`, `workspace('s)` / `workspaces` -> `workspace member('s)` / `workspace members`, `single-repo mode` -> `single-member mode`, `monorepo mode` -> `multi-member mode (monorepo)`.

4. **`docs/config-options.md`**
   - TOC: add `  - [workspace-members (Optional)](#workspace-members-optional)` after L182 (end of `Properties`), and replace L186 (`workspace (Optional)`) with `  - [WorkspaceMemberConfig](#workspacememberconfig)`.
   - L240: `multi-member mode (monorepo)`, `per-member`, link `./workspace-member-config-options.md#review-optional`.
   - L256, 268, 287, 306, 325, 556, 673, 711, 730, 875, 895, 954, 979, 1026, 1101, 1219, 1337, 1439, 1478 (19 lines): `SINGLE_REPO_CONFIG_DEFAULTS.*` -> `SINGLE_MEMBER_CONFIG_DEFAULTS.*`.
   - L506: `single-member mode (when \`workspace-members\` is not set)` and `multi-member mode (monorepo)`.
   - L514 & L840: `project root` -> `workspace root`, noting that in multi-member mode `version-files > path` and `changelog > path` currently resolve relative to the workspace member directory.
   - L1210: `repo root` -> `workspace root`.
   - L1295: `SINGLE_MEMBER_CONFIG_DEFAULTS.tag.nameTemplate` `(single-member mode)` and `MULTI_MEMBER_CONFIG_DEFAULTS.tag.nameTemplate` `(multi-member mode)`.
   - L1518 and L1527..1777 (12 local-disk lines): `repository root` -> `workspace root`.
   - After L1792 (end of `## Properties`, deleting duplicate `[⬆ Back to top]` on L1794): insert `### workspace-members (Optional)` with `Type: Record<string, [WorkspaceMemberConfig](#workspacememberconfig)>`, `Default: not set (single-member mode)`, description (`multi-member mode (monorepo)`, `workspace root` to `workspace member directory`, link to `./workspace-member-config-options.md`), JSON example using `"workspace-members": {`, and `[!IMPORTANT]` note covering unique member names and current member-directory resolution for `version-files > path` and `changelog > path`.
   - L1856-1890 (under `## Type Definitions`): replace `### workspace (Optional)` with `### WorkspaceMemberConfig` summarizing the member config shape and linking to `./workspace-member-config-options.md`.

5. **`docs/export-variables.md`**
   - Keep L3, 10, 12 (`internal commands`) untouched.
   - Lifecycle Overview TOC: L34-35 -> `[rawSourceMode](#rawsourcemode)`, `[sourceMode](#sourcemode)`; L50-51 -> `[rawRootConfig](#rawrootconfig)`, `[rootConfig](#rootconfig)`.
   - L129: `Workspace path` -> `Absolute path to the local workspace (repository) root directory`.
   - L162-167: `#### rawSourceMode` (`zr-raw-source-mode`, `ZR_RAW_SOURCE_MODE`, drop stale `ZR_SOURCE_MODE_STR` typo and inaccurate `(JSON stringified)` note).
   - L169-174: `#### sourceMode` (`zr-source-mode`, `ZR_SOURCE_MODE`, replace `"Internally resolved"` with `"Validated and normalized"`).
   - L239-244: `#### rawRootConfig` (`zr-raw-root-config`, `ZR_RAW_ROOT_CONFIG`, raw root config object preserved as-is).
   - L246-251: `#### rootConfig` (`zr-root-config`, `ZR_ROOT_CONFIG`, validated and normalized root config object; update schema link to `[root-config.ts](../src/schemas/configs/root-config.ts)`).
   - L330: `## Workspace Member Variables (Multi-Member / Monorepo Mode)` (anchor `#workspace-member-variables-multi-member--monorepo-mode`).
   - L332: update `[workspace-members](./config-options.md#workspace-members-optional)`, mention `"monorepo"`, and clarify that summary variables export in both modes while per-member namespaced variables export only in multi-member mode (monorepo).
   - L336-403: `isMultiMember` (`zr-is-multi-member` / `ZR_IS_MULTI_MEMBER`, include `"monorepo"` in description), `name` (member wording), `workspaceMembers` (`zr-workspace-members` / `ZR_WORKSPACE_MEMBERS`, JSON example `"relativePath":"packages/core"`), `affectedWorkspaceMembers` (`zr-affected-workspace-members` / `ZR_AFFECTED_WORKSPACE_MEMBERS`, `single-member mode` / `multi-member mode`), `### Per-Member Namespaced Variables`, member prose, fix L392 sanitization typo (`zr--@scope_pkg--` -> `zr--_scope_pkg--`), and L403 ``| `relativePath` | `ZR__core__RELATIVE_PATH` | `zr--core--relative-path` |``.

6. **`docs/input-options.md`**
   - L29: `project root` -> `workspace root`.
   - L131: `**Multi-member mode (monorepo):**`, `workspace root`, `workspace member directory`, link `[workspace-member-config-options.md](./workspace-member-config-options.md)`.

7. **`docs/string-templates-and-patterns.md`**
   - L36 & L99: `isMonorepo` -> `isMultiMember` (include `"monorepo"` in description).
   - L84: `"Project/package/module name (set via \`name\`)"` (clarifying workspace member name in multi-member mode).
   - L128-135 & L221-230: `multi-member mode (monorepo)`, `single-member mode (a standard repository with one project/package/module)`, `workspace member` / `per-member` wording, `isMultiMember`.
   - Re-verify source line links on L175 (`commit.ts#L128-L137`) and L213 (`transformers.ts#L185-L187`) after Phase 2 edits.

8. **Rename `docs/workspace-config-options.md` -> `docs/workspace-member-config-options.md`** (delete old file)
   - L1: `# Workspace Member Configuration Options <!-- omit from toc -->`.
   - L3, 5, 11, 20: `multi-member mode (monorepo)`, ``root `workspace-members` property``, `workspace root`, `"workspace-members": {`, member wording.
   - L9: `All properties are **optional** (except \`name\` and \`version-files\`).`
   - L40: replace inverted `"relative to the workspace root"` with `"relative to the workspace member directory"`, noting `changelog > path` currently matches this while template `*-path` and `commit > local-changes-to-commit` resolve relative to the workspace root.
   - L92: fix sanitization typo (`zr--@scope_pkg--next-version` -> `zr--_scope_pkg--next-version`).
   - L114-120: keep `<!-- no toc -->` and the 6-item bullet list intact.
   - L146 & L273: `MONOREPO_CONFIG_DEFAULTS.*` -> `MULTI_MEMBER_CONFIG_DEFAULTS.*`.
   - L100, 112, 128-130, 148-150, 171-173, 191, 200, 208-210, 219, 228, 237, 246, 255, 268, 275, 284, 293, 308: update all member wording (`for this workspace member`, `per-member`, `workspace member directory`), note `changelog > path` member-directory resolution and template `*-path` / `local-changes-to-commit` workspace-root resolution.
   - L295-306: header `Fires from member config?`, convert all 10 hook names from camelCase to kebab-case (`pre-calculate-version`, `post-calculate-version`, `pre-tag`, `pre-release`, `post-release`, `pre-run`, `post-run`, `pre-commit`, `post-commit`, `post-proposal`), and `✅ Per-workspace` -> `✅ Per-member`.

---

### Phase 5: Active WIP docs, schema tests, `docs/TODO.txt`, and `separate-workspace-id-from-name` reminder

**Files (14 files):**
`docs/TODO.txt`, `docs/todo/separate-workspace-id-from-name/plans/plan-1.md`, `docs/wip/improve-experimental-monorepo-support/drafts/{draft-8,draft-X,draft-backlog}.md`, `docs/wip/improve-experimental-monorepo-support/plans/plan-X.md`, `docs/wip/improve-experimental-monorepo-support/tests/real-world/real-world-test.md`, `docs/wip/improve-experimental-monorepo-support/tests/schemas/schema-test-{1..6}-*.jsonc`.

1. **`docs/TODO.txt`**
   - Remove L46-49 and L55-56 (completed by Plan 7); remove L61 (solved by `<!-- no toc -->`).
   - Keep L40, 43-44, 51-53, 58-59 (sync quoted identifiers `wsConfig.name` -> `resolvedConfig.name`, `wsPatternContext` -> `memberPatternContext`, `workspace field` -> `workspace-members field`).

2. **`docs/todo/separate-workspace-id-from-name/plans/plan-1.md`**
   - Add a `> [!NOTE]` reminder noting Plan 7 renamed symbols/files (`ResolvedWorkspaceMember`, `workspace-member-detection.ts`, `workspace-member-resolver.ts`, `workspaceMembers`, `relativePath`, `ZR_WORKSPACE_MEMBERS`, `ZR_AFFECTED_WORKSPACE_MEMBERS`, `docs/workspace-member-config-options.md`) and standardized per-member log prefixes to `[${member.resolvedConfig.name}] ` and subheadings to `Workspace member: ${name}`, so Phase 3 and Phase 5 must update those logs and doc log examples when implementing `id`.

3. **`docs/wip/improve-experimental-monorepo-support/drafts/draft-8.md`**
   - Sync L1-130 to Draft 7 names (`per-member`, `memberPatternContext`, `resolvedConfig`, `RootConfigOutput`, `findWorkspaceMemberChangelogFromProposal`, `setMemberPatternContext`, `lastMemberPatternContext`, `runSettings.rootConfig.name`, `ZR_IS_MULTI_MEMBER`, `ZR_WORKSPACE_MEMBERS`, `ZR_AFFECTED_WORKSPACE_MEMBERS`, `ZR__<name>__RELATIVE_PATH`, `isMultiMember`, `member.relativePath`, `workspace-member-config-options.md`, `single-member`, `multi-member`, `exportCurrentMemberVariables`).
   - Drop `workspacePath` / `workspaceRelPath` / `packagePath` candidates on L102-104 in favor of `memberRelativePath`.
   - Mark Issue C (L42-48) and L122 as already resolved by Plan 7 (leaving only the unused `review` field cleanup note if still present).

4. **`docs/wip/improve-experimental-monorepo-support/drafts/draft-X.md` & `plans/plan-X.md`**
   - Sync prose, headings, planned symbols (`buildMemberStaticPatternContext`, `"isMultiMember"`, `resolvedConfig`, `fetchWorkspaceMembersRawCommits`, `findWorkspaceMemberChangelogFromProposal`, `memberPatternContext`, `AffectedWorkspaceMember`, `affectedWorkspaceMembers`, `member`, `memberLabel`, `releasedMembers`, `memberReleaseDataList`, `relativePath`), and planned `SafeExit` strings (`"No workspace members had a version bump - nothing to release"`, `"No workspace members qualified for auto release - nothing to release"`).

5. **`docs/wip/improve-experimental-monorepo-support/drafts/draft-backlog.md`**
   - Update Items 1-3 (L20, 40, 46, 57, 59, 62, 64, 68-70, 74-79), Items 5-6 (`docs/workspace-member-config-options.md` notes), and Item 16 (path unification): member / multi-member wording, `workspace-member-resolver.ts`, `resolveWorkspaceMemberFilePath`, `runSettings.rootConfig.commandHooks`, `member.resolvedConfig.commandHooks`, `workspaceMembers.<path>.commandHooks`, `docs/workspace-member-config-options.md`, and updated `docs/config-options.md` line reference.

6. **`docs/wip/improve-experimental-monorepo-support/tests/real-world/real-world-test.md`**
   - Update TOC (L20, 23, 28, 29) and matching headings (L197, 393, 768, 863) with synced anchors.
   - Update all 5 JSON config blocks (L146, 473, 656, 713, 799) from `"workspace": {` to `"workspace-members": {`, plus L865/884 prose references.
   - Fix inverted L454 `(not workspace root)` -> `(not the workspace member directory)`.
   - Fix L775 sanitization typo (`ZR____throwaway_core__NEXT_VERSION` and `zr--@throwaway_core--next-version` -> `ZR___throwaway_core__NEXT_VERSION` and `zr--_throwaway_core--next-version`).
   - Update L402 (`workspace-member-detection.ts`), L460 & L777 (`docs/workspace-member-config-options.md` + refreshed line ranges), prose across Test Cases 1-10, and env/pattern assertions (`ZR_IS_MULTI_MEMBER`, `ZR_AFFECTED_WORKSPACE_MEMBERS`, `ZR_WORKSPACE_MEMBERS`, `isMultiMember`). Keep historical `- **Plan Reference**:` archive citations untouched.

7. **`docs/wip/improve-experimental-monorepo-support/tests/schemas/schema-test-{1..6}-*.jsonc`**
   - Update comments (`single-repo` -> `single-member`, `monorepo` -> `multi-member`, `` `workspace` `` -> `` `workspaceMembers` ``) across tests 1-6, and JSON key `"workspace"` -> `"workspaceMembers"` in tests 3-6. (`schema-test-7-unknown-root-key.jsonc` needs no changes.)

---

## 5. Final verification checklist

1. `deno task gen:json-schema` produces clean `schemas/v1/config-v1.{camel,kebab,snake}.json` with `workspaceMembers` / `workspace-members` / `workspace_members` in `properties` and `if.not.required`.
2. `deno task check` passes with 0 errors.
3. `deno task build` succeeds cleanly.
4. Post-rename sweep across `src/`, `scripts/`, `README.md`, `action.yml`, `docs/*.md`, and active WIP docs confirms zero unintended leftovers of:
   - `ws[A-Z_]`, `\bws\b`, `ResolvedWorkspace\b`, `AffectedWorkspace\b`, `WorkspaceWithRawCommits`, `WorkspaceVariableData`
   - `SINGLE_REPO_CONFIG_DEFAULTS`, `MONOREPO_CONFIG_DEFAULTS`, `isMonorepo`, `ZR_IS_MONOREPO`, `zr-is-monorepo`
   - `ZR_WORKSPACES`, `zr-workspaces`, `ZR_AFFECTED_WORKSPACES`, `zr-affected-workspaces`, `__PATH`, `--path` (on member vars)
   - `ZR_CONFIG\b`, `zr-config\b`, `ZR_INTERNAL_`, `zr-internal-`, `internalConfig`, `internalSourceMode`
   - `workspace-config-options.md`, `workspace-context.ts`, `workspace-detection.ts`, `workspace-resolver.ts`, `schemas/configs/config.ts`, `tasks/configs/config.ts`
   - `ConfigSchema\b`, `ConfigOutput\b`, `resolveConfig\b`, `workspaceRelativePath`, `"workspace":` in live docs/tests
5. Manual check that all relative links and markdown anchors in `README.md` and `docs/*.md` resolve to real headings and filenames.
