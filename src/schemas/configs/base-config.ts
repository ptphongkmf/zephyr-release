import * as v from "@valibot/valibot";
import { DOCS_EXT_REF_TOKEN } from "../token.ts";
import { TimeZoneSchema } from "./modules/components/timezone.ts";
import { CommitTypeSchema } from "./modules/components/commit-type.ts";
import { VersionFileSchema } from "./modules/components/version-file.ts";
import { CommandHooksSchema } from "./modules/components/command-hook.ts";
import { SEMVER_REGEX } from "../../constants/semver.ts";
import { SINGLE_MEMBER_CONFIG_DEFAULTS } from "../../constants/defaults/config.ts";
import { transformObjKeyToKebabCase } from "../../utils/transformers/object.ts";
import { trimNonEmptyStringSchema } from "../string.ts";
import { ReleaseFlows } from "../../constants/release-flows.ts";
import { ReviewConfigSchema } from "./modules/review-config.ts";
import { AutoConfigSchema } from "./modules/auto-config.ts";
import { BumpStrategyConfigSchema } from "./modules/bump-strategy-config.ts";
import { ChangelogConfigSchema } from "./modules/changelog-config.ts";
import { CommitConfigSchema } from "./modules/commit-config.ts";
import { TagConfigSchema } from "./modules/tag-config.ts";
import { ReleaseConfigSchema } from "./modules/release-config.ts";

export const initialVersionSchema = v.pipe(v.string(), v.regex(SEMVER_REGEX));
export const initialVersionDesc =
  "Initial SemVer version used when no existing version is found or the existing one is `0.0.0`.\n" +
  "You can still set this to `0.0.0` if you want it as the starting value; looping problems are handled automatically under the hood.\n";

export const versionFilesSchema = v.pipe(
  v.union([
    VersionFileSchema,
    v.pipe(v.array(VersionFileSchema), v.nonEmpty()),
  ]),
  v.transform((input) => Array.isArray(input) ? input : [input]),
);
export const versionFilesDesc =
  "Version file(s). Accepts a single file object or an array of file objects. If a single object, it becomes the " +
  "primary file. If arrays, the first file with `primary: true` becomes the primary; if none are marked, " +
  "the first file in the array will be used.\n" +
  `About primary file: ${DOCS_EXT_REF_TOKEN}/docs/config-options.md#version-files-required \n`;

export const commitTypesSchema = v.pipe(
  v.array(CommitTypeSchema),
  v.nonEmpty(),
);
export const commitTypesDesc =
  "List of commit types used for version calculation and changelog generation.\n";

export const allowedReleaseAsCommitTypesSchema = v.pipe(
  v.union([
    trimNonEmptyStringSchema,
    v.pipe(v.array(trimNonEmptyStringSchema), v.nonEmpty()),
  ]),
  v.transform((input) => Array.isArray(input) ? input : [input]),
);
export const allowedReleaseAsCommitTypesDesc =
  "List of commit type(s) allowed to trigger 'release-as'. Accepts single or array of strings.\n" +
  'Use "<ALL>" to accept any commit type; use "<COMMIT_TYPES>" to use the list defined in `commitTypes`. You can combine "<COMMIT_TYPES>" with other types (for example: ["<COMMIT_TYPES>","docs"]).\n' +
  `About 'release-as': ${DOCS_EXT_REF_TOKEN}?tab=readme-ov-file#force-a-specific-version \n`;

export const BaseConfigSchema = v.object({
  name: v.pipe(
    v.optional(v.pipe(v.string(), v.trim())),
    v.metadata({
      description:
        "Project/package/module name, available in string templates as {{ name }}.",
    }),
  ),
  timeZone: v.pipe(
    v.optional(TimeZoneSchema, SINGLE_MEMBER_CONFIG_DEFAULTS.timeZone),
    v.metadata({
      description:
        "IANA timezone used to display times, available in string templates as {{ timeZone }}.\n" +
        `Default: ${JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.timeZone)}`,
    }),
  ),
  customStringPatterns: v.pipe(
    v.optional(
      v.record(trimNonEmptyStringSchema, v.unknown()),
    ),
    v.metadata({
      description:
        "Custom string patterns to use in templates. The key is the pattern, available as '{{ <key> }}' while " +
        "the resolved value is the key value.",
    }),
  ),

  releaseFlow: v.pipe(
    v.optional(v.enum(ReleaseFlows), SINGLE_MEMBER_CONFIG_DEFAULTS.releaseFlow),
    v.metadata({
      description: "Defines the release flow:\n" +
        '- "review": routes updates through a proposal (PR, MR, ...).\n' +
        '- "auto": bypasses the proposal and commits directly to the branch.\n' +
        'If choosing "auto", see `auto.triggerStrategy`.\n' +
        `Default: ${JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.releaseFlow)}`,
    }),
  ),
  review: v.optional(ReviewConfigSchema, {}),
  auto: v.optional(AutoConfigSchema, {}),

  initialVersion: v.pipe(
    v.optional(initialVersionSchema, SINGLE_MEMBER_CONFIG_DEFAULTS.initialVersion),
    v.metadata({
      description: initialVersionDesc +
        `Default: ${JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.initialVersion)}`,
    }),
  ),
  versionFiles: v.pipe(
    versionFilesSchema,
    v.metadata({
      description: versionFilesDesc,
    }),
  ),

  commitTypes: v.pipe(
    v.optional(
      commitTypesSchema,
      SINGLE_MEMBER_CONFIG_DEFAULTS.commitTypes,
    ),
    v.metadata({
      description: commitTypesDesc +
        `Default: ${
          JSON.stringify(
            transformObjKeyToKebabCase(SINGLE_MEMBER_CONFIG_DEFAULTS.commitTypes),
            null,
            2,
          )
        }`,
    }),
  ),
  maxCommitsToResolve: v.pipe(
    v.optional(v.number(), SINGLE_MEMBER_CONFIG_DEFAULTS.maxCommitsToResolve),
    v.metadata({
      description:
        "The maximum number of commits allowed to resolve, the rest will be truncated.\n" +
        `Default: ${SINGLE_MEMBER_CONFIG_DEFAULTS.maxCommitsToResolve}`,
    }),
  ),
  resolveUntilCommitHash: v.pipe(
    v.optional(trimNonEmptyStringSchema),
    v.metadata({
      description:
        "Forces the tool to keep resolving commits until it reaches this specific hash, completely bypassing the " +
        "standard resolve behavior.\n" +
        "This still respects the `maxCommitsToResolve` safety limit.\n" +
        "Avoid hardcoding this in your static config file, set it dynamically.",
    }),
  ),
  allowedReleaseAsCommitTypes: v.pipe(
    v.optional(
      allowedReleaseAsCommitTypesSchema,
      SINGLE_MEMBER_CONFIG_DEFAULTS.allowedReleaseAsCommitTypes,
    ),
    v.metadata({
      description: allowedReleaseAsCommitTypesDesc +
        `Default: ${
          JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.allowedReleaseAsCommitTypes)
        }`,
      examples: ["<COMMIT_TYPES>", ["<COMMIT_TYPES>", "chore", "ci", "cd"]],
    }),
  ),

  bumpStrategy: v.optional(BumpStrategyConfigSchema, {}),

  changelog: v.optional(ChangelogConfigSchema, {}),

  commit: v.optional(CommitConfigSchema, {}),

  tag: v.optional(TagConfigSchema, {}),

  release: v.optional(ReleaseConfigSchema, {}),

  commandHooks: v.pipe(
    v.optional(CommandHooksSchema, {}),
    v.metadata({
      description: "Command hooks to run at different phases of the operation.",
    }),
  ),
});

type _BaseConfigInput = v.InferInput<typeof BaseConfigSchema>;
export type BaseConfigOutput = v.InferOutput<typeof BaseConfigSchema>;
