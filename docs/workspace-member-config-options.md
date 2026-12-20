# Workspace Member Configuration Options <!-- omit from toc -->

Configuration reference for workspace members in multi-member mode (monorepo).

Each workspace member is defined under the root `workspace-members` property as a key-value pair, where the **key** is the relative path from the workspace root, and the **value** is the workspace member configuration object.

## Inheritance <!-- omit from toc -->

All properties are **optional** (except `name` and `version-files`). When omitted, the root config value is used. When provided, it is **deeply merged** with the root config - field-level inheritance, not full replacement.

For example, if the root config defines 5 commit types and a workspace member defines 2, the workspace member will use only its 2 commit types (array replacement, not merge). But for nested objects like `tag`, only the fields you specify will override (e.g., setting `tag.name-template` overrides just that field while keeping the root's `tag.create-tag` value).

## Example <!-- omit from toc -->

```json
{
  "tag": {
    "name-template": "v{{nextVersion}}"
  },
  "workspace-members": {
    "packages/core": {
      "name": "core",
      "version-files": [{ "path": "package.json", "selector": "$.version" }],
      "tag": {
        "name-template": "core-v{{nextVersion}}"
      }
    },
    "packages/cli": {
      "name": "cli",
      "version-files": [{ "path": "package.json", "selector": "$.version" }],
      "tag": {
        "name-template": "cli-v{{nextVersion}}"
      }
    }
  }
}
```

> [!NOTE]
> Version file paths (`version-files > path`) and `changelog > path` are currently **relative to the workspace member directory**. If `packages/core` has `"path": "package.json"`, the resolved path is `packages/core/package.json`. Template `*-path` options and `commit > local-changes-to-commit` always resolve relative to the workspace root.

## Table of Content <!-- auto-generated, do not edit --> <!-- omit from toc -->

- [Properties](#properties)
  - [name (Required)](#name-required)
  - [title (Optional)](#title-optional)
  - [review (Optional)](#review-optional)
    - [review \> member-header-template (Optional)](#review--member-header-template-optional)
    - [review \> member-header-template-path (Optional)](#review--member-header-template-path-optional)
    - [review \> member-body-template (Optional)](#review--member-body-template-optional)
    - [review \> member-body-template-path (Optional)](#review--member-body-template-path-optional)
    - [review \> member-footer-template (Optional)](#review--member-footer-template-optional)
    - [review \> member-footer-template-path (Optional)](#review--member-footer-template-path-optional)
  - [auto (Optional)](#auto-optional)
  - [initial-version (Optional)](#initial-version-optional)
  - [version-files (Required)](#version-files-required)
  - [commit-types (Optional)](#commit-types-optional)
  - [allowed-release-as-commit-types (Optional)](#allowed-release-as-commit-types-optional)
  - [bump-strategy (Optional)](#bump-strategy-optional)
  - [changelog (Optional)](#changelog-optional)
  - [commit (Optional)](#commit-optional)
  - [tag (Optional)](#tag-optional)
    - [tag \> name-template (Optional)](#tag--name-template-optional)
  - [release (Optional)](#release-optional)
  - [command-hooks (Optional)](#command-hooks-optional)

## Properties

### name (Required)

Type: `string`

The workspace member name. Used in:

- Tag names (via `{{name}}` in templates)
- Environment variables (`ZR_NAME`, `ZR__<name>__*`)
- GitHub Actions outputs (`zr--<name>--*`)
- Release-As footer parsing (`name@version`)

For env/output variable naming, characters not valid in shell identifiers are replaced with underscore:

- Env vars: any character not matching `[a-zA-Z0-9_]` → `_`
- Output keys: any character not matching `[a-zA-Z0-9_-]` → `_`

Original casing and structure are preserved ("least surprise" principle).

**Examples:**

| Name         | Env key                        | Output key                     |
| ------------ | ------------------------------ | ------------------------------ |
| `core`       | `ZR__core__NEXT_VERSION`       | `zr--core--next-version`       |
| `@scope/pkg` | `ZR___scope_pkg__NEXT_VERSION` | `zr--_scope_pkg--next-version` |

[⬆ Back to top](#table-of-content)

### title (Optional)

Type: `string`

Display title for this workspace member's section heading in the release proposal body, also available in string templates as `{{ title }}`.\
The proposal body always uses this value as the heading; falls back to `name` if not set.

Does not affect tag names, env vars, or branch names unless referenced explicitly in a template.

[⬆ Back to top](#table-of-content)

### review (Optional)

Type: `object`\
Default: `inherit from root`

Override review/proposal behavior for this workspace member. Accepts the following per-member properties:

<!-- no toc -->
- [`review > member-header-template`](#review--member-header-template-optional)
- [`review > member-header-template-path`](#review--member-header-template-path-optional)
- [`review > member-body-template`](#review--member-body-template-optional)
- [`review > member-body-template-path`](#review--member-body-template-path-optional)
- [`review > member-footer-template`](#review--member-footer-template-optional)
- [`review > member-footer-template-path`](#review--member-footer-template-path-optional)

[⬆ Back to top](#table-of-content)

#### review > member-header-template (Optional)

Type: `string`

String template for the per-member section header in the release proposal body.\
Rendered **before** the member body markers. Appears in the PR only - **not** extracted for the GitHub Release.\
Allowed patterns: [all fixed and dynamic string patterns](./string-templates-and-patterns.md#available-string-patterns) for this workspace member.

[⬆ Back to top](#table-of-content)

#### review > member-header-template-path (Optional)

Type: `string`

Path to text file containing the member header template (relative to the workspace root). Overrides `member-header-template` when both are provided.\
To customize whether this file is fetched locally or remotely, see [source mode](./input-options.md#source-mode-optional).

[⬆ Back to top](#table-of-content)

#### review > member-body-template (Optional)

Type: `string`\
Default: [`MULTI_MEMBER_CONFIG_DEFAULTS.review.memberBodyTemplate`](../src/constants/defaults/config.ts) (`"{{ changelogRelease }}"`)

String template for the per-member section body in the release proposal body.\
Wrapped in per-member markers and **extracted on publish** as the GitHub Release content.\
Allowed patterns: [all fixed and dynamic string patterns](./string-templates-and-patterns.md#available-string-patterns) for this workspace member.

> [!IMPORTANT]
> This is the content that ends up in the GitHub Release notes. If you override this template, make sure it contains
> the changelog content you want to publish (e.g., keep `{{ changelogRelease }}` or your custom changelog pattern).

[⬆ Back to top](#table-of-content)

#### review > member-body-template-path (Optional)

Type: `string`

Path to text file containing the member body template (relative to the workspace root). Overrides `member-body-template` when both are provided.\
To customize whether this file is fetched locally or remotely, see [source mode](./input-options.md#source-mode-optional).

[⬆ Back to top](#table-of-content)

#### review > member-footer-template (Optional)

Type: `string`

String template for the per-member section footer in the release proposal body.\
Rendered **after** the member body markers. Appears in the PR only - **not** extracted for the GitHub Release.\
Allowed patterns: [all fixed and dynamic string patterns](./string-templates-and-patterns.md#available-string-patterns) for this workspace member.

[⬆ Back to top](#table-of-content)

#### review > member-footer-template-path (Optional)

Type: `string`

Path to text file containing the member footer template (relative to the workspace root). Overrides `member-footer-template` when both are provided.\
To customize whether this file is fetched locally or remotely, see [source mode](./input-options.md#source-mode-optional).

[⬆ Back to top](#table-of-content)

### auto (Optional)

Type: `object`\
Default: `inherit from root`

Override auto-release trigger strategy for this workspace member. See [config-options.md > auto](./config-options.md#auto-optional).

[⬆ Back to top](#table-of-content)

### initial-version (Optional)

Type: `string`\
Default: `inherit from root`

The initial semver version for this workspace member when no previous version is found.

[⬆ Back to top](#table-of-content)

### version-files (Required)

Type: `object | object[]`

Version file(s) for this workspace member. Accepts a single file object or an array of file objects. Paths are **relative to the workspace member directory**. See [config-options.md > version-files](./config-options.md#version-files-required) for the full version file schema.

Note: Unlike other fields, version files DO NOT inherit from root, they are required per workspace member.

[⬆ Back to top](#table-of-content)

### commit-types (Optional)

Type: `array of objects`\
Default: `inherit from root`

Override the conventional commit types recognized for this workspace member. See [config-options.md > commit-types](./config-options.md#commit-types-optional).

[⬆ Back to top](#table-of-content)

### allowed-release-as-commit-types (Optional)

Type: `string | string[]`\
Default: `inherit from root`

Override which commit types are allowed to trigger a "Release-As" version override for this workspace member.

[⬆ Back to top](#table-of-content)

### bump-strategy (Optional)

Type: `object`\
Default: `inherit from root`

Override version bumping behavior for this workspace member. See [config-options.md > bump-strategy](./config-options.md#bump-strategy-optional).

[⬆ Back to top](#table-of-content)

### changelog (Optional)

Type: `object`\
Default: `inherit from root`

Override changelog generation behavior for this workspace member. `changelog > path` is currently relative to the workspace member directory, while template `*-path` options are always relative to the workspace root. See [config-options.md > changelog](./config-options.md#changelog-optional).

[⬆ Back to top](#table-of-content)

### commit (Optional)

Type: `object`\
Default: `inherit from root`

Override commit configurations for this workspace member (`local-changes-to-commit` and template `*-path` options are always relative to the workspace root). Identical to [config-options.md > commit](./config-options.md#commit-optional) but only supports the following keys:

- [`local-changes-to-commit`](./config-options.md#commit--local-changes-to-commit-optional)
- [`body-template`](./config-options.md#commit--body-template-optional)
- [`body-template-path`](./config-options.md#commit--body-template-path-optional)

[⬆ Back to top](#table-of-content)

### tag (Optional)

Type: `object`\
Default: `inherit from root`

Override tag creation behavior for this workspace member. See [config-options.md > tag](./config-options.md#tag-optional) for the full schema.

#### tag > name-template (Optional)

Type: `string`\
Default: `inherit from root`, or [`MULTI_MEMBER_CONFIG_DEFAULTS.tag.nameTemplate`](../src/constants/defaults/config.ts) (`"{{ name }}-v{{ nextVersion }}"`) if not set at root

Override the tag name template for this workspace member. See [config-options.md > tag > name-template](./config-options.md#tag--name-template-optional).

[⬆ Back to top](#table-of-content)

### release (Optional)

Type: `object`\
Default: `inherit from root`

Override release creation behavior for this workspace member. See [config-options.md > release](./config-options.md#release-optional).

[⬆ Back to top](#table-of-content)

### command-hooks (Optional)

Type: `object`\
Default: `inherit from root`

Per-member command hook overrides. Only per-member hooks are active from this config:

| Hook                     | Fires from member config? |
| ------------------------ | ------------------------- |
| `pre-calculate-version`  | ✅ Per-member             |
| `post-calculate-version` | ✅ Per-member             |
| `pre-tag`                | ✅ Per-member             |
| `pre-release`            | ✅ Per-member             |
| `post-release`           | ✅ Per-member             |
| `pre-run`                | ❌ Root only              |
| `post-run`               | ❌ Root only              |
| `pre-commit`             | ❌ Root only              |
| `post-commit`            | ❌ Root only              |
| `post-proposal`          | ❌ Root only              |

The `ZR_NAME` environment variable is set to the current workspace member name during per-member hook execution.

See [command-hooks.md](./command-hooks.md) for the full command hooks reference.
