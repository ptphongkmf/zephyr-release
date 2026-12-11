# Draft 7 discussion

Working notes for locking down every open call before we update `draft-7.md` and write `plan-7.md`.

Note: Bonus bug #1 (`docs/workspace-config-options.md:112-136`) is already fixed right now. I restored the original 6 bullets from commit `46ad362` inside a fenced `markdown` code block so your auto-TOC script stops overwriting that list while you inspect it. Nothing else in `src/` or `docs/` was touched.

---

## 1. File renames (`docs/` and `src/`)

Agreed that filenames should match the canonical vocabulary, not only file contents.

- `docs/workspace-config-options.md` -> `docs/workspace-member-config-options.md`
  - Zero references exist in `src/` or `scripts/`. Only 4 user-facing links need updating (`README.md:40`, `docs/config-options.md:240,1865`, `docs/input-options.md:131`), plus active WIP docs.
- `src/types/workspace-context.ts` -> `src/types/workspace-member.ts`
  - Currently only exports `ResolvedWorkspace`.
- `src/tasks/workspace-detection.ts` -> `src/tasks/workspace-member-detection.ts`
- `src/tasks/workspace-resolver.ts` -> `src/tasks/workspace-member-resolver.ts`
  - My take: rename this one too. Then all four files share the `workspace-member*` prefix (`workspace-member-config.ts`, `workspace-member.ts`, `workspace-member-resolver.ts`, `workspace-member-detection.ts`), which makes fuzzy file search predictable.
- `src/schemas/configs/resolved-config.ts` -> `src/schemas/configs/resolved-workspace-member-config.ts` (tied to Section 7 below).

---

## 2. `get*` vs `load*` for Stage 2 config (`src/tasks/configs/config.ts`)

Compare what `getInputs` and `resolveConfig` actually do today:

- `getInputs(provider)` (`src/tasks/inputs.ts`): synchronous read from `provider.getRawInputs()`, JSON parse for `sourceMode`, camelCase transform, Valibot parse.
- `resolveConfig(provider, inputs)` (`src/tasks/configs/config.ts`): async network fetch (`await getTextFile("remote", ...)`), format auto-detection + parsing for both file and override (JSON/JSONC/JSON5/YAML/TOML), deep merge with array replacement, camelCase transform, Valibot parse.

### My honest pushback

- **In favor of `load*` (`loadRootConfig` / `loadConfig`):** In TypeScript codebases, `load` immediately signals async I/O, parsing, and multi-source assembly. `get` usually suggests a cheap read or single lookup.
- **In favor of `get*` (`getRootConfig` / `getConfig`):** Your codebase already uses `get*` for async I/O tasks (`getTextFile` in `src/tasks/file.ts`, `getCurrentVersion` in `src/tasks/calculate-next-version/previous-version.ts`). So `getInputs` -> `getRootConfig` -> `resolveWorkspaceMembers` does not violate your own convention.

Look at `src/run.ts` both ways:

```ts
// Option A: load
const inputsResult = getInputs(provider);
const rootConfigResult = await loadRootConfig(provider, inputsResult.inputs);
const workspaceResult = resolveWorkspaceMembers(rootConfigResult.rootConfig);

// Option B: get
const inputsResult = getInputs(provider);
const rootConfigResult = await getRootConfig(provider, inputsResult.inputs);
const workspaceResult = resolveWorkspaceMembers(rootConfigResult.rootConfig);
```

I slightly lean toward **`loadRootConfig`** because `resolveConfig` really does load, parse, and merge two sources before validating. That said, either `loadRootConfig` or `getRootConfig` solves the real bug. The bug was calling Stage 2 **`resolve`** when Stage 3 is the actual resolver. Pick whichever verb reads better to you in `run.ts`.

---

## 3. Mode pair vocabulary, and README vs `docs/` split

You raised two great points:

1. You dislike `"package"` because Zephyr Release manages more than packages (services, apps, docs sites, Docker images, Terraform modules, binaries). Good catch. Dropping `"package"` keeps the tool general.
2. You like keeping `README.md` in everyday language ("monorepo") while using the canonical technical term in `docs/` with common terms in parentheses.

### Pushback on `single-workspace-member` / `multi-workspace-member`

Test-drive that exact phrase in real code, templates, env vars, and docs:

- Defaults: `SINGLE_WORKSPACE_MEMBER_CONFIG_DEFAULTS` / `MULTI_WORKSPACE_MEMBER_CONFIG_DEFAULTS` (fine for constants, written rarely).
- Code flag: `runSettings.isMultiWorkspaceMemberMode` (typed 30+ times across workflows and tasks).
- Liquid template: `{% if isMultiWorkspaceMember %}...{% endif %}`
- Env / output: `ZR_IS_MULTI_WORKSPACE_MEMBER` / `zr-is-multi-workspace-member`
- Docs prose: `"In multi-workspace-member mode (monorepo), ..."` repeated on every config option page.

That gets exhausting fast, especially in Liquid templates and shell scripts where users have to type it by hand.

### Three concrete options compared

| Dimension | Option A: `single-member` / `multi-member` | Option B: `standalone` / `monorepo` | Option C: `single-workspace-member` / `multi-workspace-member` |
| --- | --- | --- | --- |
| Avoids `"package"`? | Yes | Yes | Yes |
| Fixes `"single-repo"` vs `"monorepo"` contradiction? | Yes | Yes (`standalone` has no `"repo"` clash) | Yes |
| Constant names | `SINGLE_MEMBER_CONFIG_DEFAULTS` / `MULTI_MEMBER_CONFIG_DEFAULTS` | `STANDALONE_CONFIG_DEFAULTS` / `MONOREPO_CONFIG_DEFAULTS` | `SINGLE_WORKSPACE_MEMBER_CONFIG_DEFAULTS` / `MULTI_WORKSPACE_MEMBER_CONFIG_DEFAULTS` |
| Code boolean | `isMultiMemberMode` | `isMonorepoMode` | `isMultiWorkspaceMemberMode` |
| Template pattern | `{{ isMultiMember }}` | `{{ isMonorepo }}` | `{{ isMultiWorkspaceMember }}` |
| Env / output | `ZR_IS_MULTI_MEMBER` / `zr-is-multi-member` | `ZR_IS_MONOREPO` / `zr-is-monorepo` | `ZR_IS_MULTI_WORKSPACE_MEMBER` / `zr-is-multi-workspace-member` |
| `docs/` prose | `multi-member mode (monorepo)` / `single-member mode (standalone)` | `monorepo mode` / `standalone mode` | `multi-workspace-member mode (monorepo)` |

### My critical take

- **If you want internal/docs vocabulary derived strictly from `workspace member`:** go with **Option A (`single-member` / `multi-member`)**, NOT Option C. Saying "member" instead of repeating "workspace-member" in the mode name drops 2 words while keeping 100% of the domain meaning. In `docs/`, write `multi-member mode (monorepo)` and `single-member mode (standalone repo)` on first mention per page, then just `multi-member mode` / `single-member mode`. In `README.md`, keep plain "Monorepo Support" / "single project vs monorepo".
- **One catch with splitting README vs `docs/`:** prose can differ freely between `README.md` and `docs/`, **but public identifiers cannot**. If `README.md` talks about "Monorepo Support" and the user looks up the boolean env var, `ZR_IS_MONOREPO` / `{{ isMonorepo }}` is instant muscle memory, while `ZR_IS_MULTI_MEMBER` requires checking the docs once, and `ZR_IS_MULTI_WORKSPACE_MEMBER` is prone to typos.
- Because of that, I actually rate **Option B (`standalone` vs `monorepo`)** and **Option A (`single-member` vs `multi-member`)** very close, and I would push back against **Option C** for being too verbose in templates and env vars.
  - Pick **Option A** if pure vocabulary uniformity across `docs/` and code matters most to you.
  - Pick **Option B** if ergonomic public env/template names (`ZR_IS_MONOREPO`, `{{ isMonorepo }}`) and zero README-vs-docs translation friction matter most to you.

---

## 4. Top-level config key: `workspace` vs `members` vs `workspace-members`

Compare how a user's `.zephyr-release/config.json` reads under each option:

```json
// Current: "workspace"
{
  "tag": { "name-template": "{{ name }}-v{{ nextVersion }}" },
  "workspace": {
    "packages/core": { "name": "core", "version-files": [] }
  }
}

// Candidate 1: "members"
{
  "tag": { "name-template": "{{ name }}-v{{ nextVersion }}" },
  "members": {
    "packages/core": { "name": "core", "version-files": [] }
  }
}

// Candidate 2: "workspace-members"
{
  "tag": { "name-template": "{{ name }}-v{{ nextVersion }}" },
  "workspace-members": {
    "packages/core": { "name": "core", "version-files": [] }
  }
}

// Candidate 3: nested "workspace": { "members": { ... } }
{
  "tag": { "name-template": "{{ name }}-v{{ nextVersion }}" },
  "workspace": {
    "members": {
      "packages/core": { "name": "core", "version-files": [] }
    }
  }
}
```

### Critical comparison

- **Pushback on bare `"members"`:** In isolation at the top level of a release config file alongside `review` (which has `reviewers` and `assignees`), `"members"` sounds like GitHub org/team members until you read the values inside it. Even though the root file represents the workspace, nothing in the filename `.zephyr-release/config.json` says "workspace", so bare `"members"` loses context.
- **Why `"workspace-members"` is strong:**
  - Zero ambiguity at the top level (`workspace-members` in kebab, `workspaceMembers` in camel, `workspace_members` in snake).
  - Mirrors `ZR_WORKSPACE_MEMBERS`, `WorkspaceMemberConfigSchema`, and `docs/workspace-member-config-options.md` 1-to-1.
  - Leaves the `"workspace"` key completely free if you ever add workspace-level metadata later without colliding with a flat member map!
- **Why keeping `"workspace"` has a future trap:** A flat `"workspace": Record<path, MemberConfig>` can never accept workspace-level settings (like `linked-versions`, `dependency-graph`, or `shared-changelog`) without breaking the map schema or introducing ugly reserved keys.
- **What about nested `"workspace": { "members": { ... } }`?** Cleanest if you definitely plan to add other workspace-level config options soon, because everything workspace-related lives under one key (like Cargo's `[workspace] members = [...]`). If you do not expect other workspace-level keys anytime soon, it just adds one level of indentation for no benefit yet.

### My recommendation

Between your two candidates (`members` vs `workspace-members`), pick **`workspace-members`**. It is self-explanatory in JSON/YAML/TOML, pairs directly with `ZR_WORKSPACE_MEMBERS` and `docs/workspace-member-config-options.md`, and avoids the flat-map trap on `"workspace"`. (Only pick nested `workspace.members` if you already know you want sibling workspace settings soon.)

---

## 5. Paths (`*RelativePath` prefix and `workspace` vs `repo` root)

### `*RelativePath` parameter prefix

Look at how these signatures actually read in `src/tasks/commit.ts`, `changelog.ts`, `version-file.ts`, and `previous-version.ts`:

```ts
// With memberRelativePath (18 chars)
export async function prepareChangelogFileToCommit(
  provider: PlatformProvider,
  changelogConfig: PrepareChangelogParams,
  sourceMode: InputsOutput["sourceMode"],
  workspacePath: string,
  triggerCommitHash: string,
  patternContext: StringPatternContext,
  memberRelativePath: string = ".",
)

// vs wsMemberRelativePath (20 chars)
  wsMemberRelativePath: string = ".",

// vs workspaceMemberRelativePath (27 chars)
  workspaceMemberRelativePath: string = ".",
```

- **Pushback against `workspaceMemberRelativePath`:** Too long as a repeated parameter and local variable (`normalize(resolveWorkspaceMemberFilePath(path, workspaceMemberRelativePath))` forces line breaks everywhere).
- **Recommendation:** Use **`memberRelativePath`** (or **`wsMemberRelativePath`** if you want `wsMember*` everywhere for locals/params). Next to `workspacePath`, `memberRelativePath` is already 100% clear: `workspacePath` = absolute workspace root on disk, `memberRelativePath` = member path relative to workspace root (`packages/core` or `.`).
- Keep the exported helper function full: `resolveWorkspaceMemberFilePath(filePath, memberRelativePath)`.
- On the `ResolvedWorkspaceMember` struct itself, keep the field `path: string` (or rename to `relativePath: string`? Keeping `path` stays aligned with `ZR__<name>__PATH` and `WorkspaceMemberVariableData.path`, while function parameters next to `workspacePath` use `memberRelativePath`).

### `workspace root` vs `repository root` in docs and code

Agreed with your split:

- **In code:** Always use `workspace` (`workspacePath`), never `repo` / `repository`.
- **In docs:** Prefer **`workspace root`** as the primary phrase once we purge the two inverted places that called `packages/core` "workspace root". Using **`repository root`** when specifically talking about git or remote API paths (such as `git status` or remote fetches) is natural and clear, especially if we clarify once that the workspace root is the repository root. Always call `packages/core` the **`workspace member directory`** (or **`member directory`**).

---

## 6. Local variables, headings, and log labels

### Local variables: `wsMember*` vs `member*`

Look at an actual block inside `src/workflows/review.prepare.ts` both ways:

```ts
// With wsMember*
for (const wsMember of affectedWorkspaceMembers) {
  const wsMemberConfig = wsMember.config;
  const wsMemberLabel = runSettings.isMultiMemberMode ? `[${wsMemberConfig.name}] ` : "";
  let wsMemberPatternContext = ...;
  const { memberHeader, memberBody, memberFooter, memberBlock } =
    await resolveWorkspaceMemberBlock(...);
  const wsMemberChangesData = await prepareChangesToCommit(...);
}

// With member*
for (const member of affectedWorkspaceMembers) {
  const memberConfig = member.config;
  const memberLabel = runSettings.isMultiMemberMode ? `[${memberConfig.name}] ` : "";
  let memberPatternContext = ...;
  const { memberHeader, memberBody, memberFooter, memberBlock } =
    await resolveWorkspaceMemberBlock(...);
  const memberChangesData = await prepareChangesToCommit(...);
}
```

### My pushback

Look at lines 5-6 of the `wsMember*` snippet above: **`memberHeader`, `memberBody`, `memberFooter`, `memberBlock` are already named `member*`** (matching `ReviewConfigWorkspaceMemberSchema` and `ReleaseContextEntry`).

- If loop locals use `wsMember*`, every loop mixes `wsMemberConfig` / `wsMemberPatternContext` / `wsMemberChangesData` right next to `memberHeader` / `memberBody` / `memberBlock`, plus ugly compounds like `firstWsMemberVersionData` and `wsMemberPublishDataList`.
- Inside `for (const member of affectedWorkspaceMembers)`, there is no other "member" type anywhere in scope. Plain **`member*`** is shorter, cleaner, and matches `memberBlock` / `memberHeader` / `memberBody` / `memberFooter` without mixed prefixes.
- Where `wsMember` makes sense: inside small standalone helpers or callbacks where the surrounding collection isn't visibly named `workspaceMembers`.

If you still prefer `wsMember*` in workflows for visual separation, it works fine too, just know you will see `wsMember*` and `member*` side by side in `review.prepare.ts`.

### Log prefixes: `[${name}] ` everywhere

Strong agree! `review.prepare.ts`, `review.publish.ts`, and `auto.ts` already use `[${name}] ` on `logger.stepStart/stepFinish`. Only `commit.ts:226` and `workspace-detection.ts:19` were still printing `Workspace "${name}": `.

Switching `commit.ts` and `workspace-member-detection.ts` to `[${name}] ` (and empty string `""` in single-member mode) makes CI logs scan cleanly as one unified column:

```text
  │ [core] last release tag "core-v1.0.0" (a1b2c3d)
  │ [cli] no previous release found
  │ [core] 3 commit(s) detected - affected
  │ [cli] 0 commit(s) - unaffected, skipping
❯ ⏳ [core] Starting: Get current version
```

And yes, we will add an explicit note in `docs/todo/separate-workspace-id-from-name/plans/plan-1.md` (when implementing Draft 7) so when `id` lands later, both the `[name]` log code (`member.config.name ?? member.id`) and any log examples in docs get updated together.

### Headings / subheadings (`logger.subHeading`)

You trailed off at `"That being said, for header/heading."` so here is how `logger.subHeading` (`src/utils/formatters/log.ts:13-64`) actually renders a 60-character uppercase banner padded with `-`:

```text
Current:
--------------------- WORKSPACE: CORE ----------------------

Option H1: logger.subHeading(`Workspace member: ${name}`)
------------------ WORKSPACE MEMBER: CORE ------------------

Option H2: logger.subHeading(`Member: ${name}`)
----------------------- MEMBER: CORE -----------------------

Option H3: logger.subHeading(`[${name}]`)
-------------------------- [CORE] --------------------------
```

Note that `logger.subHeading` already only fires in multi-member mode (`if (runSettings.isMonorepoMode)`), so single-member mode never prints it.

**My take:** Pick **Option H1 (`Workspace member: ${name}`)** or **Option H2 (`Member: ${name}`)**. A 60-char centered section divider reads much better with an explicit noun than bare `[CORE]`, while every indented step/info line underneath uses the compact `[core]` prefix. Between H1 and H2, **H1 (`Workspace member: ${name}`)** is super clear to an end user reading GitHub Actions logs who hasn't memorized the internals, and still fits cleanly on one line for normal member names.

### One more log string (`proposal.ts:346`)

`Extracted changelog release for ${changelogMap.size} workspace(s) from merged proposal body:` -> change `"workspace(s)"` to **`"workspace member(s)"`** (or **`"release(s)"`**, since single-member mode also prints this line).

---

## 7. Config naming (`runSettings.config` vs `rootConfig`, `member.config` vs `member.resolvedConfig`, and type names)

Let's think like a developer reading `run.ts`, `bootstrap.ts`, `review.prepare.ts`, `hook-runner.ts`, and `tag.ts` six months from now.

Remember why this confused us just two days ago:

1. `run.ts` called `resolveConfig()` which returned `ResolvedConfigContext { rawConfig, config: ConfigOutput }` (actually the **root** config, NOT `ResolvedConfig`).
2. `run.ts` passed `runSettings.config` into `bootstrapOperation(..., resolvedConfig)` -> `addBasePatternContext(..., resolvedConfig)`.
3. Then `review.prepare.ts` had BOTH `runSettings.config` (root `ConfigOutput`) AND `ws.config` (`ResolvedConfig`) in the same function, while tasks like `createTag` and `createRelease` called their member-config parameter `config` and `prepareChangesToCommit` called it `resolvedConfig`.

Now answer your two questions separately:

### Question 7A: Should `ResolvedWorkspaceMember.config` stay `.config` or become `.resolvedConfig`?

**Keep `.config` on `ResolvedWorkspaceMember`.**

You called it right: the surrounding object already tells you what kind of config it is.

- `member.config.tag.nameTemplate` (clean, natural, zero redundancy)
- vs `member.resolvedConfig.tag.nameTemplate` (redundant, because `member` is ALREADY a `ResolvedWorkspaceMember`)

The TypeScript **type** of that property should have the full explicit name **`ResolvedWorkspaceMemberConfig`** (schema `ResolvedWorkspaceMemberConfigSchema`), and whenever you pull it into a local variable, name the local **`memberConfig`** (or `wsMemberConfig`), never bare `config`.

### Question 7B: Should root config stay `runSettings.config` (no prefix) or become `runSettings.rootConfig`?

**My strong pushback: Use `rootConfig` (`RootConfigOutput`) explicitly. Do NOT rely on "bare `config` means root".**

Here is why "bare `config` = root" breaks down in real code in this repo:

1. Look at `src/workflows/review.prepare.ts`: in the same 50 lines you have global hooks reading `runSettings.config.commandHooks` and per-member hooks reading `wsMember.config.commandHooks`, plus `createOrUpdateProposal(..., runSettings.config, ...)` right next to `resolveWorkspaceMemberBlock(..., wsMember.config, ...)`. Writing `runSettings.rootConfig.commandHooks` vs `member.config.commandHooks` makes the scope bug-proof on sight.
2. Look at `src/tasks/tag.ts:33` (`createTag(..., config: CreateTagConfigParams)`), `src/tasks/release.ts:45` (`createRelease(..., config: CreateReleaseConfigParams)`), and `src/tasks/commit.ts:593` (`commitChanges(..., config: CommitChangesConfigParams)`). In task signatures, bare `config` is ALREADY used for member/resolved config! If bare `config` means "root" in `runSettings` and "member" inside tasks, readers still have to hover over types to know which one they're holding.
3. `src/schemas/configs/config.ts:10` ALREADY calls its internal object `RootConfigSchema`!

Compare the complete 3-tier naming table:

| Tier | What it holds | Function / Schema | Type name | Field / var name |
| --- | --- | --- | --- | --- |
| 1. Raw | Unvalidated, original-casing merged file + override | (parsed inside Stage 2) | `object` | `runSettings.rawConfig` |
| 2. Root | Validated root config (still has `workspace-members`, no mode defaults or member overrides applied) | `loadRootConfig` (or `getRootConfig`), `RootConfigSchema` | `RootConfigOutput` | `runSettings.rootConfig`, `rootConfig` param in `bootstrap.ts` / `pattern-context.ts` / `hook-runner.ts` / `runtime-override.ts` |
| 3. Resolved Member | Mode defaults + root + member overrides, validated and ready to run | `resolveWorkspaceMembers`, `ResolvedWorkspaceMemberConfigSchema` | `ResolvedWorkspaceMemberConfig` | `member.config` (on `ResolvedWorkspaceMember`), `memberConfig` local/param in tasks & workflows |

Look how cleanly every single stage and parameter tells you what it is without checking type definitions:

- `runSettings.rawConfig`
- `runSettings.rootConfig`
- `member.config` (type `ResolvedWorkspaceMemberConfig`)
- `bootstrapOperation(provider, runSettings.rootConfig, ...)`
- `addBasePatternContext(patternContext, provider, triggerBranchName, rootConfig, ...)`

---

## 8. Bonus doc bugs (Section 4.3 items #1 through #5)

### Item 1 (`docs/workspace-config-options.md:112-136`)

Done right now. Restored the exact 6 lines from commit `46ad362` inside a fenced `markdown` block so your auto-TOC script ignores it while you investigate.

### Item 2 (`docs/workspace-config-options.md:9`)

Confirmed: fix `"All properties (except name) are optional"` -> `"All properties (except name and version-files) are optional"`.

### Item 3 (`docs/config-options.md` `workspace` / `workspace-members` placement)

Agreed with putting it in **both** places, matching how `auto > trigger-strategy` links to `AutoStrategy` (`docs/config-options.md:464-479` and `1798-1820`):

- Under `## Properties`: add `### workspace-members (Optional)` (or whatever key we finalize in Section 4) with `Type: Record<string, WorkspaceMemberConfig>` (linking to `#workspacememberconfig`), default, short description, and example.
- Under `## Type Definitions`: add `### WorkspaceMemberConfig` explaining the member object shape and linking to `[workspace-member-config-options.md](./workspace-member-config-options.md)`.

### Item 4: Exact path resolution behavior for EVERY path option in code

I traced every single path-accepting input and config field in `src/schemas/` and `src/tasks/`. There are **two** resolution rules in code today, plus **two subtle quirks** you should know about.

#### Group A: Resolved relative to the **workspace member directory** (ONLY 2 config options!)

When member path is `"."` (single-member mode), the path is used as-is. When member path is e.g. `"packages/core"`, code prepends `"packages/core/"`.

| Option | Example config in `packages/core` | Actual file path read / written | Exact code location | `sourceMode.overrides` lookup key (QUIRK!) |
| --- | --- | --- | --- | --- |
| `version-files[].path` | `"package.json"` | `packages/core/package.json` | Read: `src/tasks/version-files/version-file.ts:46-54, 99-111`. Commit key: `src/tasks/commit.ts:465`. | `sourceMode.overrides[vf.path]` (`"package.json"`, **UNPREFIXED**!) |
| `changelog.path` | `"CHANGELOG.md"` | `packages/core/CHANGELOG.md` | Read: `src/tasks/changelog.ts:747-758`. Commit key: `src/tasks/commit.ts:444`. | `sourceMode.overrides[path]` (`"CHANGELOG.md"`, **UNPREFIXED**!) |

#### Group B: Resolved relative to the **workspace root (repository root)** (EVERY other path option!)

Even when configured inside a workspace member config, **none** of these are prefixed with the member directory.

| Option | Example config in `packages/core` | Actual file path read / matched | Exact code location | Notes |
| --- | --- | --- | --- | --- |
| Input `config-path` | `".zephyr-release/config.json"` | `.zephyr-release/config.json` | `src/tasks/configs/config.ts:54` | Always fetched `"remote"` at `triggerCommitHash`. |
| `review.title-template-path`, `header-template-path`, `body-template-path`, `footer-template-path` | `"templates/pr-header.md"` | `templates/pr-header.md` | `src/tasks/proposal.ts:77-140` | Root-only options. |
| `review.member-header-template-path`, `member-body-template-path`, `member-footer-template-path` | `"templates/core-body.md"` | `templates/core-body.md` | `src/tasks/proposal.ts:199-236` | Member-overridable, still workspace-root relative! |
| `changelog.*-template-path` / `*-override-path` / `*-alt-path` (all 15 template path fields) | `"templates/cl-header.md"` | `templates/cl-header.md` | `src/tasks/changelog.ts:179-540, 768-794` | Member-overridable, all workspace-root relative! |
| `commit.header-template-path`, `body-template-path`, `footer-template-path` | `"templates/commit-body.md"` | `templates/commit-body.md` | `src/tasks/commit.ts:609-645` | `body-template-path` is member-overridable, still workspace-root relative. |
| `commit.local-changes-to-commit` (glob strings) | `["packages/core/dist/**"]` | Matched against `git status --porcelain` (run with `cwd: workspacePath`), read from workspace root | `src/tasks/commit.ts:481-546` | Globs match workspace-root-relative git paths (so `"dist/**"` would NOT match `packages/core/dist/a.js`). |
| `tag.message-template-path` | `"templates/tag-msg.txt"` | `templates/tag-msg.txt` | `src/tasks/tag.ts:47-51` | Member-overridable, workspace-root relative. |
| `release.title-template-path`, `header-template-path`, `body-template-path`, `footer-template-path` | `"templates/release.md"` | `templates/release.md` | `src/tasks/release.ts:66-107` | Member-overridable, workspace-root relative. |
| `release.assets` | `["packages/core/dist/app.zip"]` | Passed straight to `fsPromises.stat(path)` / `fs.createReadStream(path)` | `src/tasks/release.ts:144-168` | **QUIRK:** resolves against `process.cwd()`, not `resolveSafeFilePath(workspacePath, path)`. In GitHub Actions `cwd === GITHUB_WORKSPACE`, so it behaves as workspace-root relative unless a step changed `working-directory`. |
| `command-hooks` (`cwd`) | `"npm run build"` | Runs in `process.cwd()` (workspace root in GitHub Actions) | `src/tasks/command.ts:134-138` (`spawn(shell, [...shellArgs, cmd], { stdio: ..., shell: false })`, no `cwd` override) | Does not `cd` into the member directory even for per-member hooks. |

#### Two real quirks we uncovered while tracing this

1. **`sourceMode.overrides` bug for `version-files` and `changelog`:**
   - Look at `src/tasks/version-files/version-file.ts:51,104` (`sourceMode.overrides[versionFile.path]`) and `src/tasks/changelog.ts:751` (`sourceMode.overrides[path]`).
   - Both look up the override using the **unprefixed** string (`"package.json"`, `"CHANGELOG.md"`) instead of the resolved workspace-relative path (`"packages/core/package.json"`, `"packages/core/CHANGELOG.md"`).
   - That directly contradicts `docs/input-options.md:131`, which says all `source-mode` paths are relative to the repository root, and means two members with `package.json` cannot have independent `sourceMode.overrides`.
   - Worth tracking as a real behavioral bug (separate from Draft 7's rename).
2. **`docs/workspace-config-options.md` and `docs/config-options.md` documentation gaps:**
   - `docs/workspace-config-options.md` only mentions relative-path resolution for `version-files` (lines 40 and 223, where line 40 wrongly says "workspace root"), never mentions that `changelog > path` is ALSO member-directory relative, and never states that `review > member-*-template-path`, `commit > local-changes-to-commit`, `changelog` template paths, `tag > message-template-path`, and `release` template paths / `assets` are workspace-root relative.
   - `docs/config-options.md:1888` only mentions `version-files` and omits `changelog > path`.

### Item 5 (`docs/command-hooks.md:176` vs `:181` vs `draft-backlog.md`)

Yes! That doc contradiction is **part of Item 3 in `docs/wip/improve-experimental-monorepo-support/drafts/draft-backlog.md`**.

Here is what `draft-backlog.md` currently holds, and why all 4 items in it belong together:

1. **Backlog Item 1:** 37 redundant outer `v.optional(...)` wrappers on `*WorkspaceMemberSchema` fields hiding `v.metadata(...)`.
2. **Backlog Item 2:** 7 misused `v.optional(v.unwrap(...))` calls in `CommandHooksWorkspaceMemberSchema` dropping the array-normalization transform.
3. **Backlog Item 3:** `preRun` and `postRun` leaked into `CommandHooksWorkspaceMemberSchema` (`src/schemas/configs/modules/components/command-hook.ts:216,229`) even though runtime only runs them from root config, plus `docs/command-hooks.md:176-181` contradicting itself ("ignored" vs "strictly invalid" and missing `pre-run`/`post-run`), plus hook descriptions missing global vs per-member behavior.
4. **Backlog Item 4:** `v.metadata(...)` after `v.transform(...)` is silently dropped by `toJsonSchema({ typeMode: "input" })` across all 10 hooks and 8 other fields. Fixing Item 3's hook descriptions will not even appear in generated JSON Schemas until Item 4 is fixed.

#### Recommendation on merging into Draft 7

**Do NOT merge Backlog Items 1-4 into Draft 7.**

- Draft 7 is already a wide breaking rename across ~40 source files, generated JSON schemas, env/output vars, and all user docs. Mixing Valibot schema-parsing fixes (`v.unwrap` removal, removing `preRun`/`postRun` from `CommandHooksWorkspaceMemberSchema`, reordering `v.metadata` before `v.transform` across 9 schema files) into the same PR makes both review and rollback painful.
- **What Draft 7 SHOULD do for command hooks docs:**
  - Fix terminology (`per-workspace` -> `per-member`, `Workspace-level` -> `Member-level`).
  - Fix the camelCase hook names (`preCalculateVersion`, etc.) in `docs/workspace-member-config-options.md:312-321` to kebab-case (`pre-calculate-version`, etc.) to match the rest of the docs.
- **Leave the schema + behavioral doc reconciliation** (`preRun`/`postRun` removal + "ignored" vs "strictly invalid" in `docs/command-hooks.md:176-181` + Backlog Items 1-4) as its own focused schema-cleanup plan right after Draft 7 (or after Draft 8).

---

## 9. Quick checklist for our next reply

Reply with your call on these items and I will fold them into `draft-7.md`:

1. **Stage 2 config verb:** `loadRootConfig` or `getRootConfig`?
2. **Mode pair:** Option A (`single-member` / `multi-member` + `ZR_IS_MULTI_MEMBER`), Option B (`standalone` / `monorepo` + `ZR_IS_MONOREPO`), or Option C (`single-workspace-member` / `multi-workspace-member`)?
3. **Top-level config key:** `workspace-members` (recommended), `members`, keep `workspace`, or nested `workspace.members`?
4. **Local loop vars & path param:** `member*` + `memberRelativePath` (recommended, matches `memberBlock`), or `wsMember*` + `wsMemberRelativePath`?
5. **Subheading banner (`logger.subHeading`):** Option H1 (`Workspace member: ${name}`), Option H2 (`Member: ${name}`), or Option H3 (`[${name}]`)?
6. **Config field naming:** Agree with `runSettings.rootConfig` (`RootConfigOutput`) + `member.config` (`ResolvedWorkspaceMemberConfig`)?
7. **Scope checks:**
   - Keep `separate-workspace-id-from-name` deferred to Draft 8?
   - Keep Backlog Items 1-4 (`command-hook.ts` schema + `command-hooks.md` "ignored vs strictly invalid") separate from Draft 7, while fixing casing + wording in Draft 7?
   - Track the `sourceMode.overrides[path]` unprefixed-key bug and `release.assets` `process.cwd()` quirk separately (do not change behavior inside Draft 7)?
