# Plan 8: Fix per-member pattern context scoping, context bleed, and export variables

> **Tracks**: `drafts/draft-8.md`
> **Status**: completed

---

## 1. Goal

Fix six coupled bugs in per-member template pattern scoping and exported env/output variables across both single-member and multi-member modes:

1. **Issue A (`name`, `title`, `memberRelativePath` in member context)**: set `name`, `title`, and `memberRelativePath` per member via `setMemberPatternContext` at the top of every member loop so multi-member default tags (`{{ name }}-v{{ nextVersion }}`), proposal blocks, changelogs, release titles, and `ZR_PATTERN_CONTEXT` render the active member instead of root `undefined`.
2. **Issue B (cross-member context bleed)**: keep `basePatternContext` immutable across loop iterations so member #2 never inherits member #1's `currentVersion*`, `nextVersion*`, `tagName`, or `changelogRelease*` (including when member #2 is on its initial release).
3. **Issue C (dead `AddBaseContextConfigParams` field)**: remove the unused `review` field from `AddBaseContextConfigParams`, and initialize `title: rootConfig.name` alongside `name: rootConfig.name` in `addBasePatternContext` so pre-loop global context matches post-loop global context.
4. **Issue D (`ZR_IS_MULTI_MEMBER` timing)**: move `isMultiMember` (`ZR_IS_MULTI_MEMBER` / `zr-is-multi-member`) from `exportWorkspaceSummaryVariables` to `exportBaseOperationVariables` so `preRun`, `preCalculateVersion`, and `postCalculateVersion` see it immediately.
5. **Issue E (`review.publish.ts` summary exports and `ZR_NAME` lifecycle)**: export `name` (`ZR_NAME` / `zr-name`) in `exportBaseOperationVariables` from `rootConfig.name ?? ""`, remove `name` and `isMultiMember` from `exportWorkspaceSummaryVariables`, add env-only `exportCurrentMemberVariables` and `restoreGlobalMemberVariables` to replace inline `provider.setEnv("ZR_NAME", ...)`, restore global `ZR_NAME` after every per-member loop (and on error/`SafeExit` in `run.ts` before `postRun`), and call `exportWorkspaceSummaryVariables` after Phase 1 of `review.publish.ts`.
6. **Issue F (`run.ts` overwriting final `ZR_PATTERN_CONTEXT`)**: return `{ runSettings, patternContext }` from every release workflow so `run.ts` passes the real final `patternContext` (with `releases` and restored global fields in multi-member mode) into `exportFinalOperationVariables` before `postRun`.

---

## 2. Pre-plan verification findings

Checking every touched file live against `draft-8.md` confirmed these additional details to include cleanly:

1. **`src/schemas/configs/workspace-member-config.ts:61-69`**: `title` schema metadata currently states it "Does not affect tags, env vars, branch names, or any other computed value." Update this alongside `docs/workspace-member-config-options.md:96-105` to note that `title` is also exposed to string templates as `{{ title }}`.
2. **Publish-loop global restoration (`review.publish.ts`, `auto.ts`, `run.ts`)**: `review.publish.ts` (Phase 2) and `auto.ts` (Phase 3) end inside a per-member loop right before `run.ts` calls `exportFinalOperationVariables` and `postRun`. Both workflows must restore `globalPatternContext` and call `restoreGlobalMemberVariables` after their publish loops, and `run.ts` must also call `restoreGlobalMemberVariables` in `catch` (when `runSettings.isMultiMember`) so `postRun` never sees a mid-loop member's `ZR_NAME` after a `SafeExit` or failure.
3. **Stray `provider.setEnv("ZR_NAME", ...)` in `review.publish.ts:82`**: Phase 1 of `review.publish.ts` runs zero command hooks (only version extraction and changelog lookup). Remove that stray `setEnv` call; `exportCurrentMemberVariables` only needs to run in Phase 2 where `preTag`, `preRelease`, and `postRelease` hooks execute.
4. **Duplicate `if (runSettings.isMultiMember)` blocks in `review.publish.ts:188-210` and `auto.ts:444-466`**: both publish loops currently check `if (runSettings.isMultiMember)` and run the same `invariant(resolvedConfig.name, ...)` twice in a row. Collapse each pair into one clean block when wiring `exportCurrentMemberVariables`.
5. **Type architecture (`StringPatternContext` and `WorkflowResult`)**: moving `export type StringPatternContext = Record<string, unknown>;` into `src/types/string-patterns.ts` (and re-exporting it from `pattern-context.ts`) allows `src/types/operation-context.ts` to export `WorkflowResult { runSettings: OperationRunSettings; patternContext: StringPatternContext }` with zero `types -> tasks` circular imports.
6. **Out of scope (explicitly deferred)**:
   - `runtime-override.ts` rebuilding `patternContext` from `rootConfig` on per-member stdout overrides remains tracked in `docs/todo/fix-runtime-config-override-sync/draft-1.md` (existing `addBasePatternContext` call at `runtime-override.ts:82` stays type-compatible automatically).
   - Full `docs/export-variables.md` heading/scope restructure and `ZR_JOBS` refinement remain in `draft-9.md`.
   - Separating Hook Env exports from Action Step Outputs and adding follow-up `ZR_RESOLVED_CONFIG` remain in `docs/todo/separate-env-and-output-exports/draft-1.md`.

---

## 3. Phased implementation plan

### Phase 1: Core types, pattern context helpers, and export variable helpers

**Files (5 source files):**

- `src/types/string-patterns.ts`
- `src/types/operation-context.ts`
- `src/types/operation-variables.ts`
- `src/tasks/string-templates-and-patterns/pattern-context.ts`
- `src/tasks/export-variables.ts`

#### 1.1 `src/types/string-patterns.ts`

- Add `export type StringPatternContext = Record<string, unknown>;`.
- Add `"title"` to `FixedBaseStringPattern` (right after `"name"`).
- Add `FixedMemberStringPattern`:

  ```ts
  export type FixedMemberStringPattern =
    | "name"
    | "title"
    | "memberRelativePath";
  ```

#### 1.2 `src/types/operation-context.ts`

- Import `type StringPatternContext` from `./string-patterns.ts`.
- Export `WorkflowResult`:

  ```ts
  export interface WorkflowResult {
    runSettings: OperationRunSettings;
    patternContext: StringPatternContext;
  }
  ```

#### 1.3 `src/types/operation-variables.ts`

- In `OperationVariables`:
  - Add `isMultiMember: string;` under Base operation variables.
  - Add `name: string;` under Dynamic operation variables.
- In `BaseOperationVariables`:
  - Add `"isMultiMember"`.
- In `DynamicOperationVariables`:
  - Add `"name"`.
- Add `CurrentMemberVariables`:

  ```ts
  export type CurrentMemberVariables = Pick<OperationVariables, "name">;
  ```

- In `WorkspaceSummaryVariables`:
  - Remove `isMultiMember: string;` and `name: string;`, leaving only `workspaceMembers: string;` and `affectedWorkspaceMembers: string;`.

#### 1.4 `src/tasks/string-templates-and-patterns/pattern-context.ts`

- Import `type FixedMemberStringPattern` and `type StringPatternContext` from `../../types/string-patterns.ts`, and re-export `export type { StringPatternContext };` so existing callers keep working without import churn.
- Import `type ResolvedWorkspaceMember` from `../../types/workspace-member.ts`.
- Simplify `AddBaseContextConfigParams` (L50-54) to drop the unused `review` field:

  ```ts
  export type AddBaseContextConfigParams = Pick<
    RootConfigOutput,
    "name" | "timeZone"
  >;
  ```

- In `addBasePatternContext` (L66-82):
  - Set `title: rootConfig.name` alongside `name: rootConfig.name` (checked by `satisfies Record<Exclude<FixedBaseStringPattern, "workingBranchName">, string | number | boolean | undefined>`).
- Add `setMemberPatternContext`:

  ```ts
  export function setMemberPatternContext(
    patternContext: StringPatternContext,
    member: Pick<ResolvedWorkspaceMember, "relativePath" | "resolvedConfig">,
  ): StringPatternContext {
    const memberContext = {
      name: member.resolvedConfig.name,
      title: member.resolvedConfig.title,
      memberRelativePath: member.relativePath,
    } satisfies Record<FixedMemberStringPattern, string | undefined>;

    taskLogger.debug(
      "Fixed member string pattern context: " +
        JSON.stringify(memberContext, null, 2),
    );

    return { ...patternContext, ...memberContext };
  }
  ```

- Add `restoreGlobalPatternContext`:

  ```ts
  export function restoreGlobalPatternContext(
    patternContext: StringPatternContext,
    rootConfig: Pick<RootConfigOutput, "name">,
  ): StringPatternContext {
    const globalContext = {
      name: rootConfig.name,
      title: rootConfig.name,
      memberRelativePath: undefined,
    } satisfies Record<FixedMemberStringPattern, string | undefined>;

    taskLogger.debug(
      "Restored global string pattern context: " +
        JSON.stringify(globalContext, null, 2),
    );

    return { ...patternContext, ...globalContext };
  }
  ```

#### 1.5 `src/tasks/export-variables.ts`

- Import `type CurrentMemberVariables` from `../types/operation-variables.ts` and `type ResolvedWorkspaceMember` from `../types/workspace-member.ts`.
- In `exportBaseOperationVariables` (L42-157):
  - Add `isMultiMember: boolean;` to `options`.
  - Add to `prepareExportObject`:
    - `isMultiMember: isMultiMember ? "true" : "false",`
    - `name: rootConfig.name ?? "",`
- Add env-only active-member helpers:

  ```ts
  export function exportCurrentMemberVariables(
    provider: PlatformProvider,
    member: Pick<ResolvedWorkspaceMember, "resolvedConfig">,
  ) {
    const exportObject = {
      name: member.resolvedConfig.name ?? "",
    } satisfies CurrentMemberVariables;

    taskLogger.debug(
      "Current workspace member env variables to export (internal key name): " +
        JSON.stringify(exportObject),
    );

    Object.entries(exportObject).forEach(([k, v]) => {
      provider.setEnv(toEnvKey(k), v);
    });
  }

  export function restoreGlobalMemberVariables(
    provider: PlatformProvider,
    rootConfig: Pick<RootConfigOutput, "name">,
  ) {
    const exportObject = {
      name: rootConfig.name ?? "",
    } satisfies CurrentMemberVariables;

    taskLogger.debug(
      "Restored global env variables (internal key name): " +
        JSON.stringify(exportObject),
    );

    Object.entries(exportObject).forEach(([k, v]) => {
      provider.setEnv(toEnvKey(k), v);
    });
  }
  ```

- In `exportWorkspaceSummaryVariables` (L424-483):
  - Update doc comment to reflect summary variables are `ZR_WORKSPACE_MEMBERS` and `ZR_AFFECTED_WORKSPACE_MEMBERS` (no longer `ZR_IS_MULTI_MEMBER` or `ZR_NAME`).
  - Remove `currentMemberName: string | undefined` parameter.
  - Remove `isMultiMember` and `name` from `exportObject`, keeping only `workspaceMembers` and `affectedWorkspaceMembers`.

> **Phase 1 verification note**: `deno task check` will fail after Phase 1 alone because Phase 1 updates the signatures of `exportBaseOperationVariables` and `exportWorkspaceSummaryVariables` before Phase 2 updates their call sites. Verify Phase 1 directly on the 5 edited files via `deno check src/types/string-patterns.ts src/types/operation-context.ts src/types/operation-variables.ts src/tasks/string-templates-and-patterns/pattern-context.ts src/tasks/export-variables.ts`, then run full `deno task check` after Phase 2.

---

### Phase 2: Workflows and main runner (`src/run.ts`)

**Files (5 source files):**

- `src/workflows/review.prepare.ts`
- `src/workflows/review.publish.ts`
- `src/workflows/review.ts`
- `src/workflows/auto.ts`
- `src/run.ts`

#### 2.1 `src/workflows/review.prepare.ts`

- Update imports:
  - Add `restoreGlobalPatternContext`, `setMemberPatternContext`, and `type StringPatternContext` from `../tasks/string-templates-and-patterns/pattern-context.ts`.
  - Add `exportCurrentMemberVariables` and `restoreGlobalMemberVariables` from `../tasks/export-variables.ts`.
  - Add `type WorkflowResult` from `../types/operation-context.ts`.
- Change return type of `executeReviewPreparePhase` to `Promise<WorkflowResult>`.
- Replace `let patternContext = initialPatternContext;` (L61-64) with immutable `const { ..., patternContext: basePatternContext } = bootstrapData;`.
- Update early return on 0 affected members (L108) to `return { runSettings, patternContext: basePatternContext };`.
- Declare `let lastMemberPatternContext: StringPatternContext | undefined;` before the Phase 1 loop.
- Inside `for (const member of affectedMembers)` (L122-334):
  - Initialize `let memberPatternContext = setMemberPatternContext(basePatternContext, member);` at the top of the loop.
  - Inside `if (runSettings.isMultiMember)` (L126-134): replace `provider.setEnv("ZR_NAME", resolvedConfig.name);` with `exportCurrentMemberVariables(provider, member);`.
  - Pass `memberPatternContext` (not outer `patternContext`) to `exportPreCalculateVersionVariables` (L159-163) and `executeHookWithOverride("preCalculateVersion", ...)` (L168-174), capturing `{ runSettings, patternContext: memberPatternContext }`.
  - Remove redundant `let memberPatternContext = patternContext;` at L202; chain `addCurrentVersionPatternContext`, `addNextVersionPatternContext`, and `addTagPatternContext` directly onto `memberPatternContext`.
  - Replace `patternContext = memberPatternContext;` at L333 with `lastMemberPatternContext = memberPatternContext;`.
- Right after the Phase 1 loop (L335):
  - Call `if (runSettings.isMultiMember) { restoreGlobalMemberVariables(provider, runSettings.rootConfig); }`.
  - Update `exportWorkspaceSummaryVariables` call (L337-348) to drop the removed 3rd arg (`affectedMembers[0]?.resolvedConfig.name`).
- Phase 2 (L354-480):
  - Build explicit `globalPatternContext`:

    ```ts
    let globalPatternContext = addReleasesPatternContext(
      lastMemberPatternContext ?? basePatternContext,
      releaseEntries,
    );
    if (runSettings.isMultiMember) {
      globalPatternContext = restoreGlobalPatternContext(
        globalPatternContext,
        runSettings.rootConfig,
      );
    }
    ```

  - Thread `globalPatternContext` through `preCommit`, `commitChangesToBranch`, `postCommit`, `createOrUpdateProposal`, `exportPostProposalVariables`, and `postProposal`.
  - Return `{ runSettings, patternContext: globalPatternContext }`.

#### 2.2 `src/workflows/review.publish.ts`

- Update imports:
  - Add `exportCurrentMemberVariables`, `exportWorkspaceSummaryVariables`, and `restoreGlobalMemberVariables` from `../tasks/export-variables.ts`.
  - Add `restoreGlobalPatternContext` and `setMemberPatternContext` from `../tasks/string-templates-and-patterns/pattern-context.ts`.
  - Add `type WorkflowResult` from `../types/operation-context.ts` and `type ResolvedWorkspaceMember` from `../types/workspace-member.ts`.
  - Remove unused `type ResolvedConfig` import if `MemberPublishData` holds `member: ResolvedWorkspaceMember`.
- Change parameter `initialPatternContext` to `basePatternContext`, and return type to `Promise<WorkflowResult>`.
- Remove mutable `let patternContext = initialPatternContext;` (L46).
- Update `MemberPublishData` (L62-67) to hold `member: ResolvedWorkspaceMember` (replacing separate `resolvedConfig` and `relativePath`), `patternContext: StringPatternContext`, and `nextVersionStr: string`.
- Inside Phase 1 `for (const member of workspaceMembers)` (L71-173):
  - Initialize `let memberPatternContext = setMemberPatternContext(basePatternContext, member);` at the top of the loop.
  - Inside `if (runSettings.isMultiMember)` (L75-83): remove the stray `provider.setEnv("ZR_NAME", resolvedConfig.name);` (no hooks run in Phase 1).
  - Remove `let memberPatternContext = patternContext;` at L113; chain `addNextVersionPatternContext`, `addTagPatternContext`, and `addChangelogPatternContext` directly onto `memberPatternContext`.
  - Push `{ member, patternContext: memberPatternContext, nextVersionStr: format(nextVersion) }` into `memberPublishDataList`.
  - Remove `patternContext = memberPatternContext;` at L172.
- Right after Phase 1 loop (before Phase 2, around L175):
  - Call `exportWorkspaceSummaryVariables`:

    ```ts
    exportWorkspaceSummaryVariables(
      provider,
      runSettings.isMultiMember,
      releaseEntries.map((entry, i) => ({
        name: entry.name,
        nextVersion: entry.nextVersion,
        tagName: entry.tagName,
        relativePath: workspaceMembers[i]!.relativePath,
      })),
      workspaceMembers.map((member) => member.resolvedConfig.name ?? "root"),
    );
    ```

  - Build baseline `globalPatternContext`:

    ```ts
    let globalPatternContext = addReleasesPatternContext(
      memberPublishDataList.at(-1)?.patternContext ?? basePatternContext,
      releaseEntries,
    );
    if (runSettings.isMultiMember) {
      globalPatternContext = restoreGlobalPatternContext(
        globalPatternContext,
        runSettings.rootConfig,
      );
    }
    ```

- Inside Phase 2 `if (runSettings.rootConfig.tag.createTag)` (L179-348):
  - Declare `let lastPublishMemberPatternContext: StringPatternContext | undefined;`.
  - Inside `for (const memberData of memberPublishDataList)`:
    - Read `const { resolvedConfig, relativePath } = memberData.member;`.
    - Merge the two adjacent `if (runSettings.isMultiMember)` blocks (L188-194 and L203-210) into one block that validates `resolvedConfig.name`, sets `memberLabel`, logs `logger.subHeading`, and calls `exportCurrentMemberVariables(provider, memberData.member)`.
    - Apply `addReleasesPatternContext(memberData.patternContext, releaseEntries)` to `memberPatternContext`.
    - At end of iteration (L346): set `lastPublishMemberPatternContext = memberPatternContext;` (replacing `patternContext = memberPatternContext;`).
  - Right after the Phase 2 loop ends:
    - Call `if (runSettings.isMultiMember) { restoreGlobalMemberVariables(provider, runSettings.rootConfig); }`.
    - Update `globalPatternContext`:

      ```ts
      if (lastPublishMemberPatternContext) {
        globalPatternContext = runSettings.isMultiMember
          ? restoreGlobalPatternContext(
            lastPublishMemberPatternContext,
            runSettings.rootConfig,
          )
          : lastPublishMemberPatternContext;
      }
      ```

- Return `{ runSettings, patternContext: globalPatternContext }`.

#### 2.3 `src/workflows/review.ts`

- Import `type WorkflowResult` from `../types/operation-context.ts`.
- Change return type of `executeReviewReleaseFlow` to `Promise<WorkflowResult>`.
- Track `let patternContext = bootstrapData.patternContext;`.
- Capture `{ runSettings, patternContext }` from `executeReviewPreparePhase` and `executeReviewPublishPhase`.
- Return `{ runSettings, patternContext }`.

#### 2.4 `src/workflows/auto.ts`

- Update imports:
  - Add `exportCurrentMemberVariables` and `restoreGlobalMemberVariables` from `../tasks/export-variables.ts`.
  - Add `restoreGlobalPatternContext` and `setMemberPatternContext` from `../tasks/string-templates-and-patterns/pattern-context.ts`.
  - Add `type WorkflowResult` from `../types/operation-context.ts`.
- Change return type of `executeAutoReleaseFlow` to `Promise<WorkflowResult>`.
- Replace `let patternContext = initialPatternContext;` (L81-84) with immutable `const { triggerContext, patternContext: basePatternContext } = opts;`.
- Update early return on 0 affected members (L126) to `return { runSettings, patternContext: basePatternContext };`.
- Declare `let lastMemberPatternContext: StringPatternContext | undefined;` before Phase 1 loop.
- Inside Phase 1 `for (const member of affectedMembers)` (L137-342):
  - Initialize `let memberPatternContext = setMemberPatternContext(basePatternContext, member);` at the top of the loop.
  - Inside `if (runSettings.isMultiMember)` (L141-149): replace `provider.setEnv("ZR_NAME", resolvedConfig.name);` with `exportCurrentMemberVariables(provider, member);`.
  - Pass `memberPatternContext` into `exportPreCalculateVersionVariables` (L174-178) and `executeHookWithOverride("preCalculateVersion", ...)` (L183-189), capturing `{ runSettings, patternContext: memberPatternContext }`.
  - Remove `let memberPatternContext = patternContext;` at L217; chain version, tag, and changelog pattern context builders onto `memberPatternContext`.
  - Replace `patternContext = memberPatternContext;` at L341 with `lastMemberPatternContext = memberPatternContext;`.
- Right after Phase 1 loop (L344):
  - Call `if (runSettings.isMultiMember) { restoreGlobalMemberVariables(provider, runSettings.rootConfig); }`.
  - Update `exportWorkspaceSummaryVariables` call (L345-356) to drop the removed 3rd arg.
- Phase 2 (L362-429):
  - Build explicit `globalPatternContext`:

    ```ts
    let globalPatternContext = addReleasesPatternContext(
      lastMemberPatternContext ?? basePatternContext,
      releaseEntries,
    );
    if (runSettings.isMultiMember) {
      globalPatternContext = restoreGlobalPatternContext(
        globalPatternContext,
        runSettings.rootConfig,
      );
    }
    ```

  - Thread `globalPatternContext` through `preCommit`, `commitChangesToBranch`, `postCommit`, `exportPostProposalVariables`, and `executeHookWithOverride("postCommit", ...)`.
- Phase 3 (L435-596):
  - Inside `if (runSettings.rootConfig.tag.createTag)`:
    - Declare `let lastPublishMemberPatternContext: StringPatternContext | undefined;`.
    - Inside `for (const memberData of memberReleaseDataList)`:
      - Merge the two adjacent `if (runSettings.isMultiMember)` blocks (L444-450 and L459-466) into one block that validates `resolvedConfig.name`, sets `memberLabel`, logs `logger.subHeading`, and calls `exportCurrentMemberVariables(provider, memberData.member)`.
      - At end of iteration (L590): set `lastPublishMemberPatternContext = memberPatternContext;`.
    - Right after Phase 3 loop ends:
      - Call `if (runSettings.isMultiMember) { restoreGlobalMemberVariables(provider, runSettings.rootConfig); }`.
      - Update `globalPatternContext`:

        ```ts
        if (lastPublishMemberPatternContext) {
          globalPatternContext = runSettings.isMultiMember
            ? restoreGlobalPatternContext(
              lastPublishMemberPatternContext,
              runSettings.rootConfig,
            )
            : lastPublishMemberPatternContext;
        }
        ```

- Return `{ runSettings, patternContext: globalPatternContext }`.

#### 2.5 `src/run.ts`

- Import `restoreGlobalMemberVariables` from `./tasks/export-variables.ts` and `type StringPatternContext` from `./types/string-patterns.ts`.
- Track `let finalPatternContext: StringPatternContext | undefined;`.
- After `bootstrapOperation`: set `finalPatternContext = bootstrapData.patternContext;`.
- Pass `isMultiMember: runSettings.isMultiMember` into `exportBaseOperationVariables` (L66-76).
- After `preRun` override (L87-88): update `bootstrapData.patternContext = hookResult.patternContext;` and `finalPatternContext = hookResult.patternContext;`.
- Update workflow calls (L92-107):

  ```ts
  switch (runSettings.rootConfig.releaseFlow) {
    case "review":
      ({ runSettings, patternContext: finalPatternContext } =
        await executeReviewReleaseFlow(
          provider,
          runSettings,
          bootstrapData,
        ));
      break;
    case "auto":
      ({ runSettings, patternContext: finalPatternContext } =
        await executeAutoReleaseFlow(
          provider,
          runSettings,
          bootstrapData,
        ));
      break;
  }
  ```

- In `exportFinalOperationVariables` (L109-113): pass `finalPatternContext ?? bootstrapData.patternContext` instead of `bootstrapData!.patternContext`.
- In `catch (error)` (L114-129):
  - Restore global `ZR_NAME` before `postRun` if an error or `SafeExit` interrupted a per-member loop:

    ```ts
    if (runSettings.isMultiMember) {
      restoreGlobalMemberVariables(provider, runSettings.rootConfig);
    }
    ```

  - Pass `finalPatternContext ?? bootstrapData?.patternContext ?? {}` into `exportFinalOperationVariables`.

#### Phase 2 verification

- Run `deno task check` (expect 0 type errors across the entire codebase).
- Run `deno task build` (expect clean bundle).
- Grep `src/` for any remaining inline `provider.setEnv("ZR_NAME"` calls (expect 0 hits).

---

### Phase 2.5: Simplify workflow pattern context bindings and remove `bootstrapData` mutation

**Files (5 source files):**

- `src/tasks/string-templates-and-patterns/pattern-context.ts`
- `src/workflows/review.prepare.ts`
- `src/workflows/review.publish.ts`
- `src/workflows/auto.ts`
- `src/run.ts`

#### 2.5.1 `src/tasks/string-templates-and-patterns/pattern-context.ts`

- Keep `StringPatternContext` as `Record<string, unknown>` (no `Readonly<T>` change).
- Add pure helper `buildGlobalPatternContext` to remove repeated `addReleasesPatternContext` + `if (isMultiMember) restoreGlobalPatternContext(...)` blocks across workflows:

  ```ts
  export function buildGlobalPatternContext(
    basePatternContext: StringPatternContext,
    lastMemberPatternContext: StringPatternContext | undefined,
    releases: ReleaseContextEntry[],
    rootConfig: Pick<RootConfigOutput, "name">,
    isMultiMember: boolean,
  ): StringPatternContext {
    let context = addReleasesPatternContext(
      lastMemberPatternContext ?? basePatternContext,
      releases,
    );
    if (isMultiMember) {
      context = restoreGlobalPatternContext(context, rootConfig);
    }
    return context;
  }
  ```

#### 2.5.2 `src/workflows/review.prepare.ts`

- Replace `addReleasesPatternContext` and `restoreGlobalPatternContext` imports with `buildGlobalPatternContext`.
- At top of `executeReviewPreparePhase` (mirroring `let runSettings = currentRunSettings`):
  - Keep `const { ..., patternContext: basePatternContext } = bootstrapData;`.
  - Declare `let patternContext: StringPatternContext = basePatternContext;` (used across the function: early return on 0 affected members, Phase 2 global commit/proposal, and final return).
- Keep `let lastMemberPatternContext: StringPatternContext | undefined;` placed right above the Phase 1 loop (loop-scoped tracker).
- After Phase 1 loop, replace the `globalPatternContext` block with:

  ```ts
  patternContext = buildGlobalPatternContext(
    basePatternContext,
    lastMemberPatternContext,
    releaseEntries,
    runSettings.rootConfig,
    runSettings.isMultiMember,
  );
  ```

- Use `patternContext` throughout Phase 2 and return `{ runSettings, patternContext }`.

#### 2.5.3 `src/workflows/review.publish.ts`

- Import `buildGlobalPatternContext` (removing `restoreGlobalPatternContext` import; keep `addReleasesPatternContext` for Phase 2's per-member `memberPatternContext`).
- At top of `executeReviewPublishPhase`:
  - Declare `let patternContext: StringPatternContext = basePatternContext;`.
- Remove the duplicate `let globalPatternContext = ...` build right after Phase 1 (before Phase 2).
- Declare `let lastMemberPatternContext: StringPatternContext | undefined;` right above `if (runSettings.rootConfig.tag.createTag)` (replaces `lastPublishMemberPatternContext`), assign it at the end of each Phase 2 iteration, and keep `restoreGlobalMemberVariables` right after the Phase 2 loop.
- Compute `patternContext` **once** right before `return` (handles both `createTag: true` and `false` identically with zero double-building):

  ```ts
  patternContext = buildGlobalPatternContext(
    basePatternContext,
    lastMemberPatternContext ?? memberPublishDataList.at(-1)?.patternContext,
    releaseEntries,
    runSettings.rootConfig,
    runSettings.isMultiMember,
  );

  return { runSettings, patternContext };
  ```

#### 2.5.4 `src/workflows/auto.ts`

- Import `buildGlobalPatternContext` (removing `restoreGlobalPatternContext` import; keep `addReleasesPatternContext` for Phase 3's per-member `memberPatternContext`).
- At top of `executeAutoReleaseFlow`:
  - Keep `const { triggerContext, patternContext: basePatternContext } = opts;`.
  - Declare `let patternContext: StringPatternContext = basePatternContext;`.
- Remove `lastMemberPatternContext` from Phase 1 (`memberReleaseDataList.at(-1)?.patternContext` already stores it).
- Entering Phase 2, replace the `globalPatternContext` block with:

  ```ts
  patternContext = buildGlobalPatternContext(
    basePatternContext,
    memberReleaseDataList.at(-1)?.patternContext,
    releaseEntries,
    runSettings.rootConfig,
    runSettings.isMultiMember,
  );
  ```

- Use `patternContext` throughout Phase 2.
- Inside Phase 3 (`if (runSettings.rootConfig.tag.createTag)`):
  - Rename `lastPublishMemberPatternContext` to `lastMemberPatternContext`, placed right above the Phase 3 loop.
  - After the loop (after `restoreGlobalMemberVariables`):

    ```ts
    if (lastMemberPatternContext) {
      patternContext = buildGlobalPatternContext(
        basePatternContext,
        lastMemberPatternContext,
        releaseEntries,
        runSettings.rootConfig,
        runSettings.isMultiMember,
      );
    }
    ```

- Return `{ runSettings, patternContext }`.

#### 2.5.5 `src/run.ts`

- Replace `bootstrapData.patternContext = hookResult.patternContext;` with pure shallow copy:

  ```ts
  bootstrapData = {
    ...bootstrapData,
    patternContext: hookResult.patternContext,
  };
  ```

#### Phase 2.5 verification

- Run `deno task check` (expect 0 errors).
- Run `deno task build` (expect clean bundle).

---

### Phase 3: Schema metadata, docs, TODO cleanup, and runtime verification

**Files (6 files):**

- `src/schemas/configs/workspace-member-config.ts`
- `docs/string-templates-and-patterns.md`
- `docs/workspace-member-config-options.md`
- `docs/command-hooks.md`
- `docs/export-variables.md`
- `docs/TODO.txt`

#### 3.1 `src/schemas/configs/workspace-member-config.ts`

- Update `title` description (L64-68) to note that it is also available in string templates as `{{ title }}` (replacing the line claiming it does not affect any other computed value, while keeping that it does not affect tags, env vars, or branch names).

#### 3.2 `docs/string-templates-and-patterns.md`

- `Lifecycle Overview > Base` (L33): add `title` after `name`, and add a bullet for `memberRelativePath` noting it is set per workspace member during member stages (and preserved at root in single-member mode).
- `Pattern Details > Fixed String Patterns > Base` (L84):
  - Clarify `{{ name }}`: project/package/module name from `name`; inside per-member stages in multi-member mode it holds the active workspace member's `name`, and on global phases it falls back to the root config's `name`.
  - Add `{{ title }}`: display title for the active workspace member (set via `title`, falling back to `name`, or `"root"` in single-member mode when `name` is omitted); on global phases in multi-member mode, falls back to the root config's `name`.
  - Add `{{ memberRelativePath }}`: relative path from the workspace root to the active workspace member directory (for example, `"packages/core"` in multi-member mode or `"."` in single-member mode); unset on global phases in multi-member mode.

#### 3.3 `docs/workspace-member-config-options.md`

- Update `### title (Optional)` (L100-103): note that `title` is also available in string templates as `{{ title }}` (matching `workspace-member-config.ts`), and does not affect tag names, env vars, or branch names unless referenced explicitly in a template.

#### 3.4 `docs/command-hooks.md`

- Update `### Global Hook Behavior` item 2 (L178): change "`ZR_NAME` is not set (or empty)." to "`ZR_NAME` is set to the root config's `name` (or empty string if omitted)."

#### 3.5 `docs/export-variables.md` (minimal factual sync; full restructure stays in Draft 9)

- `Lifecycle Overview > Base` (L26-44): add `- [isMultiMember](#ismultimember)`.
- `Lifecycle Overview > Dynamic` (L50-53): add `- [name](#name)`.
- `## Workspace Member Variables > ### Summary Variables` (L336): clarify that summary variables (`workspaceMembers`, `affectedWorkspaceMembers`) are exported after per-member version extraction/calculation finishes (before commit in prepare/auto, and before tag/release in publish), while `isMultiMember` is available from Base and `name` updates dynamically per active member.
- `#### name` (L346-352): clarify that `ZR_NAME` / `zr-name` starts at the root config's `name` (or empty string if omitted); during per-member command hooks in multi-member mode, `ZR_NAME` (env) switches to the active workspace member's name and restores to the root config's `name` on global hooks.

#### 3.6 `docs/TODO.txt`

- Remove line 40 (`- in review.publish, why is there a provider.setEnv("ZR_NAME", resolvedConfig.name); in there? should it be in its own export varaible function?`), now resolved by `exportCurrentMemberVariables` and `restoreGlobalMemberVariables`.

#### Phase 3 verification

1. Run `deno task check`, `deno check scripts/gen-json-schema.ts`, and `deno task build` (expect 0 errors).
2. Run a scratch verification script (`scratch/verify-plan-8.ts`, outside the repo) that exercises:
   - `addBasePatternContext`, `setMemberPatternContext`, and `restoreGlobalPatternContext` across two multi-member iterations where member #1 has `currentVersion = 1.2.3`, `nextVersion = 1.3.0`, `tagName = "core-v1.3.0"`, `changelogRelease = "..."`, and member #2 is on its initial release (`currentVersion = undefined`, `nextVersion = 0.1.0`, `tagName = "cli-v0.1.0"`):
     - Confirm member #1 renders `{{ name }}-v{{ nextVersion }}` as `"core-v1.3.0"`, `{{ title }}` as `"Core Library"`, `{{ memberRelativePath }}` as `"packages/core"`.
     - Confirm member #2 starts with zero bleed from member #1 (`currentVersion === undefined`, `nextVersion === undefined`, `tagName === undefined`, `changelogRelease === undefined` before version calculation) and renders `"cli-v0.1.0"`.
     - Confirm post-loop `globalPatternContext` restores `name: rootConfig.name`, `title: rootConfig.name`, `memberRelativePath: undefined`, while preserving `releases`.
     - Confirm single-member mode preserves `name`, `title`, `memberRelativePath: "."`, `changelogRelease`, and `releases` on `globalPatternContext`.
   - `exportBaseOperationVariables`, `exportCurrentMemberVariables`, `restoreGlobalMemberVariables`, and `exportWorkspaceSummaryVariables` with a mock `PlatformProvider`:
     - Confirm `ZR_IS_MULTI_MEMBER` / `zr-is-multi-member` and `ZR_NAME` / `zr-name` are exported at base.
     - Confirm `exportCurrentMemberVariables` writes ONLY env `ZR_NAME` (does not touch `zr-name` output).
     - Confirm `restoreGlobalMemberVariables` restores env `ZR_NAME` to `rootConfig.name` when set, and to `""` when `rootConfig.name` is omitted (so `githubSetEnv` overwrites the stale member value instead of no-oping on `undefined`).
     - Confirm `exportWorkspaceSummaryVariables` writes only `workspaceMembers`, `affectedWorkspaceMembers`, and (in multi-member mode) per-member namespaced vars.
3. Run `deno task gen:json-schema` to verify schema generation succeeds after updating `title` metadata in `workspace-member-config.ts` (note: remind user whether to keep or discard regenerated `schemas/v1/config-v1.*.json` if those are only updated on release commits).
