# Draft 7: Breaking terminology and naming refactor

## 1. Problems found

Auditing `src/`, `scripts/`, `action.yml`, `README.md`, `docs/*.md`, active WIP docs, and `docs/TODO.txt` turned up four overlapping naming problems across code, schemas, public variables, and documentation.

### Problem A: `workspace` is overloaded for both the whole repo and individual units

Our canonical mental model matches Cargo, npm, Deno, and `GITHUB_WORKSPACE`:

- **`workspace` (singular):** the whole repository or root project.
- **`workspace member` (or `member`):** each project, package, or module defined inside the workspace.

The schemas already mostly follow this (`WorkspaceMemberConfigSchema`, `*WorkspaceMemberSchema`, `memberHeaderTemplate`, `memberBlock`). Everything downstream breaks it. Types, tasks, workflows, env vars, logs, and user docs call individual members "a workspace" or "workspaces" (`ResolvedWorkspace`, `AffectedWorkspace`, `detectAffectedWorkspaces`, `fetchWorkspacesRawCommits`, `ws`, `wsConfig`, `wsPatternContext`, `ZR_WORKSPACES`, `ZR_AFFECTED_WORKSPACES`).

Two doc lines invert the rule completely: `docs/workspace-config-options.md:40` tells users that version file paths inside `packages/core` are "relative to the workspace root", and `real-world-test.md:454` contrasts repository root against "not workspace root". Under our rule, the workspace root is the repository root.

### Problem B: `"single-repo"` vs `"monorepo"` is self-contradictory (`docs/TODO.txt:46-47`)

"Monorepo" literally means a single repository holding multiple projects, packages, or modules. Contrasting `"single-repo"` against `"monorepo"` puts "single" on both sides of the pair. This wording currently lives in `SINGLE_REPO_CONFIG_DEFAULTS` / `MONOREPO_CONFIG_DEFAULTS`, `isMonorepoMode`, `{{ isMonorepo }}`, `ZR_IS_MONOREPO` / `zr-is-monorepo`, schema descriptions, and docs.

### Problem C: `workspacePath` vs member relative path collision

`inputs.workspacePath` (`process.env.GITHUB_WORKSPACE`) exports as `ZR_WORKSPACE_PATH` / `zr-workspace-path` and points to the repository checkout root on disk. Meanwhile, a member's relative subdirectory (`packages/core` or `.`) has four different names in code: `ws.path`, `wsPath`, `workspaceRelativePath`, and `workspacePath` (`src/tasks/workspace-resolver.ts:74`), which collides head-on with `inputs.workspacePath`. Docs call it both "the workspace root" and "the workspace directory", while rotating through "project root", "repo root", "repository root", and "local workspace" for the root.

### Problem D: Config naming collision across `src/run.ts` and tasks (`docs/TODO.txt:55-56`)

Three distinct config shapes currently collide on `config` and `resolved`:

1. `rawConfig: object` (`src/run.ts:46`): unvalidated, original-casing merged file + input override.
2. `config: ConfigOutput` (`src/run.ts:33,47`): returned by `resolveConfig()` inside an interface named `ResolvedConfigContext` (`src/tasks/configs/config.ts:26-35`). This is actually the validated **root** config, not `ResolvedConfig`.
3. `workspaces[i].config: ResolvedConfig` (`src/run.ts:40,49`, `src/schemas/configs/resolved-config.ts`): mode defaults + root config + member overrides, validated through `ResolvedConfigSchema`.

Because Stage 2 claimed the word "resolve" and left its value unprefixed as `config`, callers mixed the two up: `addBasePatternContext` (`pattern-context.ts:64`) and `commitChangesToBranch` (`commit.ts:581`) both named their root-config parameter `resolvedConfig`, while `createTag`, `createRelease`, and `createOrUpdateProposal` used bare `config` for completely different tiers.

---

## 2. Locked naming decisions

### 2.1 Mode vocabulary (`single-member` vs `multi-member`)

- **Canonical pair:** **`single-member`** vs **`multi-member`** (avoids narrowing the tool to "packages" and removes the `"single-repo"` vs `"monorepo"` contradiction).
- **Code & public identifiers:**
  - Defaults: `SINGLE_MEMBER_CONFIG_DEFAULTS` and `MULTI_MEMBER_CONFIG_DEFAULTS` (`src/constants/defaults/config.ts`).
  - Internal flag: `isMultiMember` (`OperationRunSettings`, `ResolveWorkspaceMembersResult`, tasks, workflows).
  - Template pattern: `{{ isMultiMember }}` (`src/types/string-patterns.ts`).
  - Env / output: `ZR_IS_MULTI_MEMBER` / `zr-is-multi-member` (`src/types/operation-variables.ts`, `src/tasks/export-variables.ts`).
- **Docs vs README wording:**
  - `README.md`: keep everyday user-facing language ("Monorepo Support", "single project vs monorepo").
  - `docs/`: use the technical terms **`single-member mode`** and **`multi-member mode`**, with familiar equivalents in parentheses on first mention per page and inside searchable descriptions (for example, `single-member mode (a standard repository with one project/package/module)` and `multi-member mode (monorepo)`). Include the word `"monorepo"` in the descriptions for `ZR_IS_MULTI_MEMBER` and `{{ isMultiMember }}` so text search finds them immediately.

### 2.2 Top-level config key (`workspace-members`)

- Rename root config key `workspace` to **`workspace-members`** (`workspaceMembers` in camelCase / TypeScript, `workspace_members` in snake_case, `workspace-members` in kebab-case).
- Rationale: the root config file already represents the workspace itself, so `workspace-members` names the exact map it holds, matches `WorkspaceMemberConfigSchema`, `ZR_WORKSPACE_MEMBERS`, and `docs/workspace-member-config-options.md`, and avoids bare `"members"` looking like GitHub org/team members next to `review.reviewers`.
- Update `src/schemas/configs/root-config.ts` (renamed from `config.ts`), `src/schemas/configs/config-preserve-keys.ts` (`"workspaceMembers"`), `scripts/gen-json-schema.ts` (`required: ["workspaceMembers"]` -> cased per variant), `src/tasks/workspace-member-resolver.ts`, and all docs/examples.

### 2.3 Paths and root phrasing

- **Workspace root on disk:** keep `inputs.workspacePath` (`GITHUB_WORKSPACE`), `ZR_WORKSPACE_PATH`, `zr-workspace-path`, and `file-path.ts`'s `workspace` parameter. Expand `docs/export-variables.md:129` from `"Workspace path"` to `"Absolute path to the local workspace (repository) root directory"`.
- **Member relative path across code and exports:**
  - Rename `workspacePath` (`workspace-resolver.ts:74`) and `workspaceRelativePath` (`commit.ts`, `changelog.ts`, `previous-version.ts`, `version-file.ts`) to **`memberRelativePath`**. Keep exported file-path helper full: `resolveWorkspaceMemberFilePath(filePath, memberRelativePath)`.
  - Rename `path` -> **`relativePath`** on `ResolvedWorkspaceMember` and `WorkspaceMemberVariableData`.
  - Rename per-member namespaced path export `ZR__<name>__PATH` / `zr--<name>--path` -> **`ZR__<name>__RELATIVE_PATH`** / **`zr--<name>--relative-path`** (in single-member mode, per-member namespaced vars are not emitted; in `ZR_WORKSPACE_MEMBERS`, `"relativePath": "."` is accurate in single-member mode and `"packages/core"` in multi-member mode).
- **Code vs docs vs schema descriptions wording for root:**
  - Code always uses `workspace`, never `repo` / `repository`.
  - Schema descriptions (shown as isolated hover tooltips in editors) use **`workspace/repository root`** so users understand the path base without needing surrounding doc context.
  - Docs prefer **`workspace root`** as the primary term (once the two inverted member-directory references are removed), with occasional **`workspace/repository root`** where extra clarity helps (such as `README.md`).
  - Docs always call a member's folder (`packages/core`) the **`workspace member directory`** (or **`member directory`**).
- **Future Draft 8 pattern:** use `{{ memberRelativePath }}`, never `{{ workspacePath }}`.

### 2.4 Public env and output variables

- Rename `ZR_WORKSPACES` / `zr-workspaces` -> **`ZR_WORKSPACE_MEMBERS`** / **`zr-workspace-members`** (internal key `workspaceMembers`).
- Rename `ZR_AFFECTED_WORKSPACES` / `zr-affected-workspaces` -> **`ZR_AFFECTED_WORKSPACE_MEMBERS`** / **`zr-affected-workspace-members`** (internal key `affectedWorkspaceMembers`).
- Rename `ZR__<name>__PATH` / `zr--<name>--path` -> **`ZR__<name>__RELATIVE_PATH`** / **`zr--<name>--relative-path`** (JSON field `relativePath`).
- Drop the misleading `"internal"` prefix from config and `sourceMode` exports, mirroring `OperationRunSettings` (`raw*` = untouched user input, plain name = validated/normalized shape):
  - `config` (`ZR_CONFIG` / `zr-config`) -> **`rawRootConfig`** (`ZR_RAW_ROOT_CONFIG` / `zr-raw-root-config`)
  - `internalConfig` (`ZR_INTERNAL_CONFIG` / `zr-internal-config`) -> **`rootConfig`** (`ZR_ROOT_CONFIG` / `zr-root-config`)
  - `sourceMode` (`ZR_SOURCE_MODE` / `zr-source-mode`, typoed as `ZR_SOURCE_MODE_STR` in `docs/export-variables.md:166-167`) -> **`rawSourceMode`** (`ZR_RAW_SOURCE_MODE` / `zr-raw-source-mode`)
  - `internalSourceMode` (`ZR_INTERNAL_SOURCE_MODE` / `zr-internal-source-mode`) -> **`sourceMode`** (`ZR_SOURCE_MODE` / `zr-source-mode`)
- Keep **`ZR_NAME`** / **`zr-name`** (matches config `name` and `{{ name }}` in both modes).
- Fix two inaccurate doc comments while editing `export-variables.ts` and `operation-variables.ts`:
  - `src/tasks/export-variables.ts:431`: remove the false claim that single-member mode exports only `ZR_IS_MONOREPO=false` (lines 440-451 export all four summary keys before returning early on line 453).
  - `src/types/operation-variables.ts:122`: change `Sanitized workspace name` to `Workspace member name` (callers pass raw `entry.name`).

### 2.5 Exported names, local variables, filenames, and log format

- **General rule:**
  - Exported functions, types, interfaces, schemas, and classes use full **`WorkspaceMember*`**:
    - `ResolvedWorkspace` -> `ResolvedWorkspaceMember`
    - `WorkspaceWithRawCommits` -> `WorkspaceMemberWithRawCommits`
    - `AffectedWorkspace` -> `AffectedWorkspaceMember`
    - `WorkspaceVariableData` -> `WorkspaceMemberVariableData`
    - `WorkspaceSummaryVariables` -> keep `WorkspaceSummaryVariables` (and `exportWorkspaceSummaryVariables`, since it summarizes the workspace's mode and members)
    - `ResolveWorkspacesResult` -> `ResolveWorkspaceMembersResult`
    - `resolveWorkspaces` -> `resolveWorkspaceMembers`
    - `resolveWorkspaceConfig` -> `resolveWorkspaceMemberConfig`
    - `detectAffectedWorkspaces` -> `detectAffectedWorkspaceMembers`
    - `fetchWorkspacesRawCommits` -> `fetchWorkspaceMembersRawCommits`
    - `resolveWorkspaceFilePath` -> `resolveWorkspaceMemberFilePath`
    - `findWorkspaceChangelogFromProposal` -> `findWorkspaceMemberChangelogFromProposal`
    - `toWorkspaceEnvKey` / `toWorkspaceOutputKey` -> `toWorkspaceMemberEnvKey` / `toWorkspaceMemberOutputKey`
    - `OperationRunSettings.workspaces` -> `workspaceMembers`
    - `ParsedReleaseAs.workspaces` -> `workspaceMembers`
  - Local loop variables and workflow-private types use **`member*`** (`member`, `memberLabel`, `memberPatternContext`, `memberChangesData`, `memberData`, `memberReleaseDataList`, `memberVersionDataMap`, `memberPublishDataList`, `firstMemberVersionData`), eliminating all `ws*` abbreviations and matching existing `memberHeader` / `memberBody` / `memberFooter` / `memberBlock`. Use `wsMember` only when a local scope contains another unrelated kind of member.
- **File renames:**
  - `docs/workspace-config-options.md` -> `docs/workspace-member-config-options.md` (H1: `# Workspace Member Configuration Options`).
  - `src/types/workspace-context.ts` -> `src/types/workspace-member.ts`.
  - `src/tasks/workspace-detection.ts` -> `src/tasks/workspace-member-detection.ts`.
  - `src/tasks/workspace-resolver.ts` -> `src/tasks/workspace-member-resolver.ts`.
  - `docs/export-variables.md:330` heading `## Workspace Variables (Monorepo Mode)` -> `## Workspace Member Variables (Multi-Member / Monorepo Mode)` (update link anchor in `README.md:43`).
- **Log prefixes and banners:**
  - Standardize ALL per-member log prefixes (`commit.ts:226`, `workspace-member-detection.ts:19`, plus existing workflow step labels in `auto.ts`, `review.prepare.ts`, `review.publish.ts`) to **`[${member.resolvedConfig.name}] `** in multi-member mode and `""` in single-member mode.
  - Subheading banner (`logger.subHeading` in `auto.ts:144,452`, `review.prepare.ts:129`, `review.publish.ts:77,193`): **`Workspace member: ${name}`** (renders `------------------ WORKSPACE MEMBER: CORE ------------------`, omitted in single-member mode).
  - Update `proposal.ts:346` (`Extracted changelog release for N workspace(s)`) to `workspace member(s)`.
  - Update invariant and error strings: `"Workspace member name is required in multi-member mode"`, `"Failed to merge workspace member config..."`, `"Detect affected workspace members"`, `"No affected workspace members detected - nothing to release"`.
  - Add a note to `docs/todo/separate-workspace-id-from-name/plans/plan-1.md` to update `[${name}] ` logs and any log examples in docs when `id` lands later.

### 2.6 Three-tier config naming (`rawRootConfig`, `rootConfig`, `resolvedConfig`)

Every config variable, struct field, and function parameter in `src/` explicitly states which tier it holds. Bare `config` is eliminated from function signatures and runtime structs:

| Tier | What it holds | Loader / Schema | Type name | Field / parameter name |
| --- | --- | --- | --- | --- |
| 1. Raw root | Unvalidated, original-casing merged file + input override | Returned by `loadRootConfig` | `object` | `rawRootConfig` (`LoadRootConfigResult.rawRootConfig`, `OperationRunSettings.rawRootConfig`, `exportBaseOperationVariables`, `synchronizeRuntimeStateAfterOverride`) |
| 2. Validated root | Validated root config (still contains `workspaceMembers`, no mode defaults or member overrides applied) | `loadRootConfig` (`src/tasks/configs/root-config.ts`), `RootConfigSchema` (`src/schemas/configs/root-config.ts`) | `RootConfigOutput` | `rootConfig` (`LoadRootConfigResult.rootConfig`, `OperationRunSettings.rootConfig`, plus all root-level consumers listed below) |
| 3. Resolved | Mode defaults + root + member overrides, validated and ready to run in both single-member and multi-member modes | `resolveWorkspaceMembers`, `ResolvedConfigSchema` (`src/schemas/configs/resolved-config.ts`) | `ResolvedConfig` | `resolvedConfig` (`ResolvedWorkspaceMember.resolvedConfig`, plus all member/execution-level tasks listed below) |

Why `resolvedConfig` (instead of `memberConfig`) works best for Tier 3: tasks like `calculateNextVersion`, `generateChangelogRelease`, `createTag`, and `createRelease` execute identically in single-member and multi-member modes. Once Stage 2 moves to `loadRootConfig` -> `rootConfig` / `rawRootConfig`, the word `resolved` belongs exclusively to Tier 3 (`ResolvedConfig`, `ReviewConfigResolvedSchema`, `TagConfigResolvedSchema`, `CommandHooksResolvedOutput`).

Exact consumer split verified against `src/`:

- **Functions that receive `rootConfig` (and `rawRootConfig` where needed):**
  - `src/tasks/workspace-member-resolver.ts`: `resolveWorkspaceMembers(rootConfig)`
  - `src/workflows/bootstrap.ts`: `bootstrapOperation(provider, rootConfig, ...)`
  - `src/tasks/string-templates-and-patterns/pattern-context.ts`: `addBasePatternContext(..., rootConfig, ...)` (change `AddBaseContextConfigParams` to pick from `RootConfigOutput`, fixing the mismatch where it imported `ResolvedConfig`)
  - `src/tasks/export-variables.ts`: `exportBaseOperationVariables(provider, { ..., rawRootConfig, rootConfig, ... })`, `exportPostProposalVariables(provider, proposalId, { rootConfig }, patternContext)`
  - `src/tasks/runtime-override.ts`: `synchronizeRuntimeStateAfterOverride({ ..., rawRootConfig, rootConfig, ... })`
  - `src/tasks/commit.ts`: `commitChangesToBranch(provider, inputs, rootConfig, ...)` (currently misnamed `resolvedConfig` at line 581 even though `review.prepare.ts:379` and `auto.ts:384` pass `runSettings.config`!)
  - `src/tasks/proposal.ts`: `createProposalContent(..., rootConfig, ...)`, `createOrUpdateProposal(..., rootConfig, ...)` (both receive `runSettings.config` from `review.prepare.ts:420`)
- **Functions that receive `resolvedConfig` (`ResolvedConfig`):**
  - `src/tasks/commit.ts`: `fetchRawCommitsFromTriggerToLastRelease`, `prepareChangesToCommit`
  - `src/tasks/calculate-next-version/previous-version.ts`: `getCurrentVersion`
  - `src/tasks/calculate-next-version/calculate-version.ts`: `calculateNextVersion`, `resolveManualReleaseAsVersion`
  - `src/tasks/auto-trigger-strategy.ts`: `evaluateAutoTriggerStrategy`
  - `src/tasks/changelog.ts`: `generateChangelogRelease`, `prepareChangelogFileToCommit`
  - `src/tasks/proposal.ts`: `resolveWorkspaceMemberBlock`
  - `src/tasks/tag.ts`: `createTag` (rename bare `config` param on line 33 to `resolvedConfig`)
  - `src/tasks/release.ts`: `createRelease` (rename bare `config` param on line 45 to `resolvedConfig`)

Resulting `src/run.ts`:

```ts
const inputsResult = getInputs(provider);
const rootConfigResult = await loadRootConfig(provider, inputsResult.inputs);
const workspaceMembersResult = resolveWorkspaceMembers(
  rootConfigResult.rootConfig,
);

let runSettings: OperationRunSettings = {
  rawInputs: inputsResult.rawInputs,
  inputs: inputsResult.inputs,
  rawRootConfig: rootConfigResult.rawRootConfig,
  rootConfig: rootConfigResult.rootConfig,
  isMultiMember: workspaceMembersResult.isMultiMember,
  workspaceMembers: workspaceMembersResult.workspaceMembers,
};
```

---

## 3. Contextual audit of `src/` and `scripts/`

Every match across `src/` and `scripts/` was read in context.

### Explicitly KEEP across the entire codebase

Do not touch any of these:

- **Git working branch / working proposal:** `workingBranch*`, `setupWorkingBranch`, `WorkingBranchResult`, `workingBranchNameTemplate`, `"working branch"`, `"working proposal"`.
- **Commit working entries:** `WorkingCommitEntry`, `workingEntries`, `"working entries"`, `"working commit entries"` (`src/tasks/commit.ts:143,268-278,325-355`).
- **Workspace root on disk (`GITHUB_WORKSPACE`):** `inputs.workspacePath`, `ZR_WORKSPACE_PATH` / `zr-workspace-path`, `src/utils/validations/file-path.ts`'s `workspace` param.
- **Already-canonical member identifiers:** `WorkspaceMemberConfigSchema`, `WorkspaceMemberConfigOutput`, `WorkspaceMemberFields`, all `*WorkspaceMemberSchema` exports, `memberHeaderTemplate*`, `memberBodyTemplate*`, `memberFooterTemplate*`, `memberHeader`, `memberBody`, `memberFooter`, `memberBlock`, `WorkspaceMemberBlockResult`, `resolveWorkspaceMemberBlock`.
- **Unrelated words:** `publishing packages to external registries` (`command-hook.ts:170`), `(scoped package without version separator)` (`commit.ts:718`), `Work on a fresh copy` (`scripts/gen-json-schema.ts:176`), `'in' only works on objects` (`src/providers/github/operation.ts:58`), JSON/CST `root` nodes.

### 3.1 File renames (`src/`)

| Current path | Target path |
| --- | --- |
| `src/schemas/configs/config.ts` | `src/schemas/configs/root-config.ts` |
| `src/tasks/configs/config.ts` | `src/tasks/configs/root-config.ts` |
| `src/types/workspace-context.ts` | `src/types/workspace-member.ts` |
| `src/tasks/workspace-detection.ts` | `src/tasks/workspace-member-detection.ts` |
| `src/tasks/workspace-resolver.ts` | `src/tasks/workspace-member-resolver.ts` |

Keep `src/schemas/configs/base-config.ts`, `src/schemas/configs/workspace-member-config.ts`, and `src/schemas/configs/resolved-config.ts`.

### 3.2 Schemas, constants, and JSON Schema generator

Updating Valibot descriptions and renaming `workspace` -> `workspaceMembers` requires regenerating `schemas/v1/config-v1.{camel,kebab,snake}.json` via `deno task gen:json-schema`.

- `src/constants/defaults/config.ts`: `SINGLE_REPO_CONFIG_DEFAULTS` -> `SINGLE_MEMBER_CONFIG_DEFAULTS`, `MONOREPO_CONFIG_DEFAULTS` -> `MULTI_MEMBER_CONFIG_DEFAULTS` (update imports across `base-config.ts`, `auto-config.ts`, `bump-strategy-config.ts`, `changelog-config.ts`, `commit-config.ts`, `release-config.ts`, `review-config.ts`, `tag-config.ts`, `command-hook.ts`, `workspace-member-resolver.ts`).
- `src/schemas/configs/root-config.ts` (renamed from `src/schemas/configs/config.ts`):
  - Merge the inner `const RootConfigSchema = v.object(...)` into a single `export const RootConfigSchema = v.pipe(v.object({ ... }), ...)` (removing `ConfigSchema`), and rename types to `_RootConfigInput` and `export type RootConfigOutput = v.InferOutput<typeof RootConfigSchema>`.
  - Rename key `workspace` -> `workspaceMembers` (L24, L53-64, plus error message constants L44-47 `"workspaceMembers"`).
  - L32-36 description: update `"workspace directory"` -> `"workspace member directory"`, `"monorepo mode"` -> `"multi-member mode (monorepo)"`, `"single-repo mode"` -> `"single-member mode"`.
- `src/schemas/configs/config-preserve-keys.ts`: update import to `./root-config.ts` and L6 `"workspace" satisfies keyof ConfigOutput` -> `"workspaceMembers" satisfies keyof RootConfigOutput`.
- `scripts/gen-json-schema.ts`: L8 import `RootConfigSchema` from `../src/schemas/configs/root-config.ts`; L53 `required: ["workspaceMembers"]` (verified through `transformKeys` for kebab/camel/snake variants).
- `src/schemas/configs/base-config.ts`: update L61 `name` description to `"Project/package/module name, available in string templates as {{ name }}."` and `SINGLE_REPO_CONFIG_DEFAULTS` -> `SINGLE_MEMBER_CONFIG_DEFAULTS`.
- `src/schemas/configs/workspace-member-config.ts`: L25, L59, L65, L71-72, L76, L87, L116-117, L124-125, L134 -> replace `per-workspace`, `this workspace`, `monorepo mode` with member and multi-member wording.
- `src/schemas/configs/modules/changelog-config.ts`: L17-18 (`project root` -> `workspace root`, `workspace directory` -> `workspace member directory`, `workspace path key` -> `workspace member path key`, `monorepo mode` -> `multi-member mode (monorepo)`), plus L169..L467 `monorepo mode` -> `multi-member mode`.
- `src/schemas/configs/modules/components/version-file.ts`: L11-12 same updates as `changelog-config.ts`.
- `src/schemas/configs/modules/review-config.ts`: L200, L202, L222-224, L244, L246 -> `per-member section ...`, `per-member markers`, `for this workspace member`; L67..L255 `monorepo mode` -> `multi-member mode`.
- `src/schemas/configs/modules/commit-config.ts`, `release-config.ts`, `tag-config.ts`: update `(single-repo)` / `(monorepo)` / `monorepo mode` descriptions and `workspace-resolver.ts` comment (`tag-config.ts:46`).

### 3.3 Types (`src/types/**`)

- `src/types/workspace-member.ts` (from `workspace-context.ts`): `ResolvedWorkspace` -> `ResolvedWorkspaceMember { relativePath: string; resolvedConfig: ResolvedConfig }`.
- `src/types/operation-context.ts`: `rawConfig` -> `rawRootConfig`, `config: ConfigOutput` -> `rootConfig: RootConfigOutput`, `isMonorepoMode` -> `isMultiMember`, `workspaces: ResolvedWorkspace[]` -> `workspaceMembers: ResolvedWorkspaceMember[]`.
- `src/types/operation-variables.ts`:
  - `OperationVariables`, `BaseOperationVariables`, `DynamicOperationVariables`: rename `sourceMode` -> `rawSourceMode`, `internalSourceMode` -> `sourceMode`, `config` -> `rawRootConfig`, `internalConfig` -> `rootConfig`.
  - `WorkspaceVariableData` -> `WorkspaceMemberVariableData` (fix L122 JSDoc; `path` -> `relativePath`).
  - `WorkspaceSummaryVariables`: `isMonorepo` -> `isMultiMember`, `workspaces` -> `workspaceMembers`, `affectedWorkspaces` -> `affectedWorkspaceMembers`; update JSDoc.
- `src/types/release-context.ts`: update L2-5 JSDoc to member / single-member wording.
- `src/types/string-patterns.ts`: L14 `"isMonorepo"` -> `"isMultiMember"`.

### 3.4 Export variables and case transformers

- `src/utils/transformers/case.ts`: rename `toWorkspaceEnvKey` -> `toWorkspaceMemberEnvKey`, `toWorkspaceOutputKey` -> `toWorkspaceMemberOutputKey`, param `workspaceName` -> `memberName`, and update JSDoc (L13, L22, L30, L39).
- `src/tasks/export-variables.ts`:
  - `exportBaseOperationVariables`: options `rawRootConfig`, `rootConfig` (`RootConfigOutput`); export keys `rawSourceMode` (`rawInputs.sourceMode ?? ""`), `sourceMode` (`JSON.stringify(inputs.sourceMode)`), `rawRootConfig` (`JSON.stringify(rawRootConfig, jsonValueNormalizer)`), `rootConfig` (`JSON.stringify(rootConfig, jsonValueNormalizer)`).
  - `exportPostProposalVariables`: option `rootConfig`.
  - `exportWorkspaceSummaryVariables`: params `isMultiMember`, `currentMemberName`, `allMemberData: WorkspaceMemberVariableData[]`, `affectedMemberNames: string[]`; export keys `isMultiMember`, `name`, `workspaceMembers`, `affectedWorkspaceMembers`; loop var `member`, `memberVars` (`relativePath` -> `ZR__<name>__RELATIVE_PATH` / `zr--<name>--relative-path`); fix JSDoc L424-432.

### 3.5 Tasks (`src/tasks/**`)

- `src/tasks/configs/root-config.ts` (renamed from `src/tasks/configs/config.ts`): rename `resolveConfig` -> `loadRootConfig`, `ResolvedConfigContext` -> `LoadRootConfigResult { rawRootConfig: object; rootConfig: RootConfigOutput }`, log `"Loaded root config:"`.
- `src/tasks/workspace-member-resolver.ts` (from `workspace-resolver.ts`): `ResolveWorkspaceMembersResult { isMultiMember, workspaceMembers }`, `resolveWorkspaceMembers(rootConfig)`, `resolveWorkspaceMemberConfig(rootBase, memberOverrides, defaults, memberRelativePath)`, destructure `workspaceMembers` from `rootConfig`, update JSDoc and error string (`Failed to merge workspace member config...`).
- `src/tasks/workspace-member-detection.ts` (from `workspace-detection.ts`): `AffectedWorkspaceMember`, `detectAffectedWorkspaceMembers(membersWithCommits, triggerCommit, isMultiMember)`, loop var `member`, log prefix `` const prefix = isMultiMember ? `[${member.resolvedConfig.name}] ` : ""; ``.
- `src/tasks/commit.ts`: `WorkspaceMemberWithRawCommits`, `fetchWorkspaceMembersRawCommits`, loop var `member`, log prefix `` `[${member.resolvedConfig.name}] ` ``, `resolveWorkspaceMemberFilePath(filePath, memberRelativePath)`, `memberRelativePath` param on `prepareChangesToCommit`, `commitChangesToBranch(..., rootConfig, ...)`, `ParsedReleaseAs.workspaceMembers`.
- `src/tasks/changelog.ts`, `src/tasks/calculate-next-version/previous-version.ts`, `src/tasks/version-files/version-file.ts`: rename `workspaceRelativePath` -> `memberRelativePath`.
- `src/tasks/file.ts`: L48 `"outside the repository"` -> `"outside the workspace/repository root"`.
- `src/tasks/calculate-next-version/calculate-version.ts`: `isMultiMember`, `parsed.workspaceMembers.get(name)` (matching `ParsedReleaseAs`).
- `src/tasks/proposal.ts`: `createProposalContent(..., rootConfig, ...)`, `createOrUpdateProposal(..., rootConfig, ...)`, comment L244 `per-member markers`, log L346 `workspace member(s)`, `findWorkspaceMemberChangelogFromProposal`.
- `src/tasks/tag.ts` and `src/tasks/release.ts`: rename bare `config` param -> `resolvedConfig`.
- `src/tasks/string-templates-and-patterns/pattern-context.ts`: rename `resolvedConfig` param on `addBasePatternContext` -> `rootConfig` (typed from `RootConfigOutput`), `isMultiMember`, `isMultiMember`.
- `src/tasks/string-templates-and-patterns/transformers.ts`: `isMultiMember`.
- `src/tasks/runtime-override.ts`: `rawRootConfig`, `rootConfig`, `currentPatternContext.isMultiMember`, update `staleExports` keys (`config` -> `rawRootConfig`, `internalConfig` -> `rootConfig` on L126-130) and comment on L55, L112.

### 3.6 Workflows, `src/run.ts`, and providers

- `src/run.ts`: `loadRootConfig`, `resolveWorkspaceMembers`, `rawRootConfig`, `rootConfig`, `isMultiMember`, `workspaceMembers`.
- `src/workflows/bootstrap.ts`: `rootConfig: RootConfigOutput`, `isMultiMember`.
- `src/workflows/hook-runner.ts`: `runSettings.rawRootConfig`, `runSettings.rootConfig`, `RootConfigSchema`.
- `src/workflows/auto.ts`, `src/workflows/review.prepare.ts`, `src/workflows/review.publish.ts`:
  - Replace all `ws`, `wsConfig`, `wsLabel`, `wsPatternContext`, `wsPatternCtx`, `wsChangesData`, `wsData`, `wsPath`, `wsChangelog`, `firstWsVersionData` with `member*` locals (`member`, `resolvedConfig` or `member.resolvedConfig`, `memberLabel`, `memberPatternContext`, `memberChangesData`, `memberData`, `memberRelativePath`, `memberChangelog`, `firstMemberVersionData`).
  - Rename private workflow types: `WorkspaceReleaseData` -> `MemberReleaseData`, `WorkspaceVersionData` -> `MemberVersionData`, `WorkspacePublishData` -> `MemberPublishData`.
  - Update subheadings to `logger.subHeading(\`Workspace member: ${resolvedConfig.name}\`)`.
  - Update invariant strings and step logs to `workspace member` / `multi-member mode`.
- `src/providers/**`: audited in full; `src/providers/github/inputs.ts:11` (`workspacePath: process.env.GITHUB_WORKSPACE`) is already canonical (**KEEP**).

---

## 4. Contextual audit of user-facing docs, `action.yml`, `README.md`, and active WIP docs

Completed historical records (`plan-1`..`plan-6`, `draft-3`..`draft-6`, `test-1-baseline/*`) are skipped.

### 4.1 User-facing files and docs

- **`action.yml`**: L15 `relative to project root` -> `relative to workspace root`.
- **`README.md`**: keep user-friendly "Monorepo Support" framing; replace member misnomers on L40-43 and L210-221 (`Each workspace` -> `Each workspace member`, `Affected Workspace Detection` -> `Affected Member Detection`, `Per-Workspace Hooks` -> `Per-Member Hooks`, `per-workspace data` -> `per-member data`, `target specific workspaces` / `Workspace-scoped overrides` -> `workspace members` / `Member-scoped overrides`), update L200 `**Single-repo:**` -> `**Standard repository (single project/package/module):**`, and update links on L40 (`workspace-member-config-options.md`, `#workspace-members-optional`), L42 (`#multi-member-mode-monorepo-hook-scoping`), and L43 (`#workspace-member-variables-multi-member--monorepo-mode`).
- **`docs/command-hooks.md`**: update L143-181 terminology (`per-workspace` -> `per-member`, `Workspace-level` -> `Member-level`, `all workspaces` -> `all workspace members`, `single-repo` / `monorepo` -> `single-member` / `multi-member (monorepo)`). Leave the behavioral reconciliation of L176 ("ignored") vs L181 ("strictly invalid" + `pre-run`/`post-run`) for the separate command-hook schema cleanup.
- **`docs/config-options.md`**:
  - Place `### workspace-members (Optional)` under `## Properties` (with `Type: Record<string, WorkspaceMemberConfig>`, default, description, example) AND add `### WorkspaceMemberConfig` under `## Type Definitions` linking to [workspace-member-config-options.md](./workspace-member-config-options.md) (matching `AutoStrategy` and `SemverExtension`).
  - Fix member wording on L240, L1863, L1888 (`per-member`, `workspace member directory`, `Member names`, `a member config`), update link to `workspace-member-config-options.md`, note `changelog > path` currently shares `version-files > path`'s member-directory prefixing, and update mode wording (`single-member mode` / `multi-member mode (monorepo)`).
- **`docs/export-variables.md`**:
  - Clarify `ZR_WORKSPACE_PATH` (L129) as absolute local workspace (repository) root directory.
  - Update `sourceMode` / `internalSourceMode` (L162-175) -> `rawSourceMode` (`ZR_RAW_SOURCE_MODE` / `zr-raw-source-mode`, removing stale `ZR_SOURCE_MODE_STR` typo and inaccurate "(JSON stringified)" note) and `sourceMode` (`ZR_SOURCE_MODE` / `zr-source-mode`).
  - Update `config` / `internalConfig` (L239-251) -> `rawRootConfig` (`ZR_RAW_ROOT_CONFIG` / `zr-raw-root-config`) and `rootConfig` (`ZR_ROOT_CONFIG` / `zr-root-config`), replacing "resolved config" / "internal" prose with raw vs normalized root config, and update the L248 schema link from `../src/schemas/configs/config.ts` to `../src/schemas/configs/root-config.ts`.
  - Rename section L330 to `## Workspace Member Variables (Multi-Member / Monorepo Mode)` (anchor `#workspace-member-variables-multi-member--monorepo-mode`), update `isMultiMember` / `ZR_IS_MULTI_MEMBER` (including "monorepo" in description for search), `workspaceMembers` / `ZR_WORKSPACE_MEMBERS`, `affectedWorkspaceMembers` / `ZR_AFFECTED_WORKSPACE_MEMBERS`, `### Per-Member Namespaced Variables`, fix L392 sanitization typo (`zr--@scope_pkg--` -> `zr--_scope_pkg--`), and `ZR__<name>__RELATIVE_PATH` / `zr--<name>--relative-path`.
- **`docs/input-options.md`**: L131 change `workspace directory` -> `workspace member directory`, link -> `workspace-member-config-options.md`, update mode wording (`Multi-member mode (monorepo)`).
- **`docs/string-templates-and-patterns.md`**: update `isMonorepo` -> `isMultiMember` (L36, L99, include "monorepo" in description), update L128-135 and L222-230 from `workspace` to `workspace member` / `member`.
- **`docs/workspace-member-config-options.md`** (renamed from `docs/workspace-config-options.md`):
  - Keep `<!-- no toc -->` and the 6-item bullet list under `### review (Optional)` intact (and remove solved auto-TOC note from `docs/TODO.txt:61`).
  - Fix L92 sanitization typo (`zr--@scope_pkg--next-version` -> `zr--_scope_pkg--next-version`).
  - H1: `# Workspace Member Configuration Options`.
  - L9 (Bonus bug #2): `"All properties are optional (except \`name\` and \`version-files\`)."`
  - L40 (HIGH PRIORITY): replace inverted `"relative to the workspace root"` with `"relative to the workspace member directory"`.
  - Replace all `for this workspace`, `per-workspace`, `workspace directory`, `workspace config`, `current workspace name` across L11..L323 with member wording.
  - Update L312-321 hook table names from camelCase (`preCalculateVersion`, etc.) to kebab-case (`pre-calculate-version`, etc.) to match `docs/command-hooks.md`.
  - Note under `changelog` that `changelog > path` currently resolves relative to the member directory, and note template `*-path` / `local-changes-to-commit` resolve relative to workspace root (matching current runtime behavior until the unified workspace-root path change lands).

### 4.2 Active WIP docs (`docs/wip/improve-experimental-monorepo-support/`)

- `drafts/draft-8.md`: rename prose to member wording, drop `workspacePath` / `workspaceRelPath` candidates in favor of `memberRelativePath`, rename proposed helpers to `setMemberPatternContext` and `exportCurrentMemberName`, sync quoted symbols to Draft 7.
- `drafts/draft-X.md` and `plans/plan-X.md`: rename prose and planned symbols (`buildMemberStaticPatternContext`, `releasedMembers`), update planned `SafeExit` strings to `"No workspace members ..."`, sync quoted symbols.
- `drafts/draft-backlog.md`: update terminology in Items 1-4 (L20, L46, L62, L68-69, L76-79) to canonical member wording and `docs/workspace-member-config-options.md`.
- `tests/real-world/real-world-test.md`: fix inverted L454 `(not workspace root)` -> `(not the workspace member directory)`, fix L775 sanitization typo (`ZR___throwaway_core__NEXT_VERSION` and `zr--_throwaway_core--next-version`), rename test titles/prose/env var assertions (`ZR_IS_MULTI_MEMBER`, `ZR_WORKSPACE_MEMBERS`, `ZR_AFFECTED_WORKSPACE_MEMBERS`), update `workspace-member-config-options.md` refs.
- `tests/schemas/schema-test-*.jsonc` (all 6 schema test files): update `"workspace"` -> `"workspaceMembers"` (and comments from `single-repo` / `monorepo` to `single-member` / `multi-member`) so the JSON Schema tests stay valid against regenerated `schemas/v1/config-v1.*.json`.
- `docs/todo/separate-workspace-id-from-name/plans/plan-1.md`: add reminder to update `[${name}] ` log prefixes and doc log examples when implementing `id`.

---

## 5. Out of scope for Draft 7 (tracked separately)

1. **Unifying all config paths to workspace root** (removing member-directory auto-prefixing on `version-files[].path` and `changelog.path`, fixing the `sourceMode.overrides` unprefixed-key bug, and anchoring `release.assets` to `workspacePath`): now recorded in backlog Item 5.
2. **Command-hook and Valibot schema cleanup** (`v.optional` redundancy, `v.unwrap` array transform bug, removing `preRun`/`postRun` from `CommandHooksWorkspaceMemberSchema`, `docs/command-hooks.md:176-181` "ignored" vs "strictly invalid", and `v.metadata` after `v.transform`): stays in backlog Items 1-4.
3. **`docs/todo/separate-workspace-id-from-name/`**: stays in `docs/todo/` for now; we will decide whether to fold it when starting Draft 8 (Plans 5 and 6 already solved its `workspace-resolver.ts:27` `as any` TODO and `workspace-detection.ts` rewrite; the 7 `invariant(name)` calls, 6 `?? "root"` fallbacks, `ReleaseContextEntry.name`, and Liquid `{% if name %}` trap remain valid).
4. **Exporting `ZR_RESOLVED_CONFIG`**: deferred to `draft-8.md` (along with the GitHub Actions env/output size limit constraints).

---

## 6. Suggested rollout order (preview for `plan-7.md`)

1. **Phase 1: Constants, schemas, core types, and JSON Schemas.** Rename defaults, `RootConfigSchema`/`RootConfigOutput`, `workspaceMembers` key, `ResolvedWorkspaceMember`, `OperationRunSettings`, `OperationVariables`, and `StringPatternContext`. Regenerate `schemas/v1/config-v1.{camel,kebab,snake}.json`. Verify with `deno task check`.
2. **Phase 2: Tasks and transformers.** Rename `workspace-member-resolver.ts` and `workspace-member-detection.ts`, `loadRootConfig`, `memberRelativePath`, `rootConfig`/`resolvedConfig` params, case helpers, `export-variables.ts` keys, and `[${name}] ` logs. Verify with `deno task check`.
3. **Phase 3: Workflows and `src/run.ts`.** Update `run.ts`, `bootstrap.ts`, `hook-runner.ts`, `auto.ts`, `review.prepare.ts`, and `review.publish.ts` to `loadRootConfig`, `rawRootConfig`/`rootConfig`/`resolvedConfig`, `member*` locals, and `Workspace member: ${name}` banners. Verify with `deno task check` and `deno task build`.
4. **Phase 4: User-facing docs, `action.yml`, and `README.md`.** Rename `docs/workspace-config-options.md` -> `docs/workspace-member-config-options.md`, apply all terminology fixes, move/split `workspace-members` into `## Properties` + `WorkspaceMemberConfig` in `## Type Definitions`, fix `L9` and camelCase hook table.
5. **Phase 5: Active WIP docs and `docs/TODO.txt`.** Sync `draft-8.md`, `draft-X.md`, `plan-X.md`, `draft-backlog.md`, `real-world-test.md`, add log reminder to `separate-workspace-id-from-name/plans/plan-1.md`, and mark `docs/TODO.txt` items 46-50 and 55-56 done.
