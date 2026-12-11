import * as v from "@valibot/valibot";
import { DOCS_EXT_REF_TOKEN } from "../../token.ts";
import { trimNonEmptyStringSchema } from "../../string.ts";
import {
  MULTI_MEMBER_CONFIG_DEFAULTS,
  SINGLE_MEMBER_CONFIG_DEFAULTS,
} from "../../../constants/defaults/config.ts";
import { ReviewLabelsSchema } from "./components/review-labels.ts";

const reviewBodyTemplateSchema = v.string();
const reviewBodyTemplateDesc =
  "String template for proposal body, using with string patterns like {{ releases | format_proposal_body }}.\n" +
  "Allowed patterns to use are: all fixed and dynamic string patterns.\n";

const reviewConfigDesc =
  'Configuration specific to the "review" release flow. Defines how release proposals (such as PRs, MRs, ...) ' +
  "are generated, formatted, and tracked.";

export const ReviewConfigSchema = v.pipe(
  v.object({
    draft: v.pipe(
      v.optional(v.boolean(), SINGLE_MEMBER_CONFIG_DEFAULTS.review.draft),
      v.metadata({
        description:
          `If enabled, the proposal will be created as draft.\nDefault: ${SINGLE_MEMBER_CONFIG_DEFAULTS.review.draft}`,
      }),
    ),

    workingBranchNameTemplate: v.pipe(
      v.optional(
        trimNonEmptyStringSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.review.workingBranchNameTemplate,
      ),
      v.metadata({
        description:
          "String template for branch name that Zephyr Release will use.\n" +
          "Allowed patterns to use are: fixed base string patterns.\n" +
          "Note: This value is immutable at runtime and cannot be changed via stdout config override.\n" +
          `Default: ${
            JSON.stringify(
              SINGLE_MEMBER_CONFIG_DEFAULTS.review.workingBranchNameTemplate,
            )
          }`,
      }),
    ),

    titleTemplate: v.pipe(
      v.optional(
        trimNonEmptyStringSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.review.titleTemplate,
      ),
      v.metadata({
        description:
          "String template for proposal title, using with string patterns like {{ nextVersion }}.\n" +
          "Allowed patterns to use are: all fixed and dynamic string patterns.\n" +
          `Default: ${
            JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.review.titleTemplate)
          }`,
      }),
    ),
    titleTemplatePath: v.pipe(
      v.optional(trimNonEmptyStringSchema),
      v.metadata({
        description:
          "Path to text file containing proposal title template. Overrides `titleTemplate` when both are provided.\n" +
          `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
          "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
      }),
    ),
    headerTemplate: v.pipe(
      v.optional(
        v.string(),
        SINGLE_MEMBER_CONFIG_DEFAULTS.review.headerTemplate,
      ),
      v.metadata({
        description:
          "String template for proposal header, using with string patterns like {{ nextVersion }}.\n" +
          "Allowed patterns to use are: all fixed and dynamic string patterns.\n" +
          `Default: ${
            JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.review.headerTemplate)
          }`,
      }),
    ),
    headerTemplatePath: v.pipe(
      v.optional(trimNonEmptyStringSchema),
      v.metadata({
        description:
          "Path to text file containing proposal header template. Overrides `headerTemplate` when both are provided.\n" +
          `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
          "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
      }),
    ),
    bodyTemplate: v.pipe(
      v.optional(
        reviewBodyTemplateSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.review.bodyTemplate,
      ),
      v.metadata({
        description: reviewBodyTemplateDesc +
          `Default: ${
            JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.review.bodyTemplate)
          }`,
      }),
    ),
    bodyTemplatePath: v.pipe(
      v.optional(trimNonEmptyStringSchema),
      v.metadata({
        description:
          "Path to text file containing proposal body template. Overrides `bodyTemplate` when both are provided.\n" +
          `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
          "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
      }),
    ),
    footerTemplate: v.pipe(
      v.optional(
        v.string(),
        SINGLE_MEMBER_CONFIG_DEFAULTS.review.footerTemplate,
      ),
      v.metadata({
        description:
          "String template for proposal footer, using with string patterns.\n" +
          "Allowed patterns to use are: all fixed and dynamic string patterns.\n" +
          `Default: ${
            JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.review.footerTemplate)
          }`,
      }),
    ),
    footerTemplatePath: v.pipe(
      v.optional(trimNonEmptyStringSchema),
      v.metadata({
        description:
          "Path to text file containing proposal footer template. Overrides `footerTemplate` when both are provided.\n" +
          `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
          "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
      }),
    ),

    labels: v.pipe(
      v.optional(ReviewLabelsSchema, SINGLE_MEMBER_CONFIG_DEFAULTS.review.labels),
      v.metadata({
        description:
          "Labels to attach and remove from proposals on different stages.",
      }),
    ),

    assignees: v.pipe(
      v.optional(
        v.union([
          trimNonEmptyStringSchema,
          v.pipe(v.array(trimNonEmptyStringSchema), v.nonEmpty()),
        ]),
      ),
      v.transform((input) => {
        if (input !== undefined) {
          return Array.isArray(input) ? input : [input];
        }
        return input;
      }),
      v.metadata({
        description:
          "A list of user identifiers to assign to the release proposal.\n" +
          "Use the platform's expected format (e.g., usernames).",
      }),
    ),
    reviewers: v.pipe(
      v.optional(
        v.union([
          trimNonEmptyStringSchema,
          v.pipe(v.array(trimNonEmptyStringSchema), v.nonEmpty()),
        ]),
      ),
      v.transform((input) => {
        if (input !== undefined) {
          return Array.isArray(input) ? input : [input];
        }
        return input;
      }),
      v.metadata({
        description:
          "A list of user or team identifiers requested to review the release proposal.\n" +
          "Use the platform's expected format (e.g., usernames or team slugs).",
      }),
    ),
  }),
  v.metadata({
    description: reviewConfigDesc,
  }),
);

type _ReviewConfigInput = v.InferInput<typeof ReviewConfigSchema>;
type ReviewConfigOutput = v.InferOutput<typeof ReviewConfigSchema>;

export const ReviewConfigWorkspaceMemberSchema = v.pipe(
  v.object(
    {
      memberHeaderTemplate: v.pipe(
        v.optional(v.string()),
        v.metadata({
          description:
            "String template for the per-member section header in the release proposal body.\n" +
            "Rendered before the member body markers. Appears in the PR only - not extracted for the GitHub Release.\n" +
            "Allowed patterns: all fixed and dynamic string patterns for this workspace member.",
        }),
      ),
      memberHeaderTemplatePath: v.pipe(
        v.optional(trimNonEmptyStringSchema),
        v.metadata({
          description:
            "Path to text file containing the member header template. Overrides the inline template when both are provided.\n" +
            `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
            "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
        }),
      ),

      memberBodyTemplate: v.pipe(
        v.optional(
          v.string(),
          MULTI_MEMBER_CONFIG_DEFAULTS.review.memberBodyTemplate,
        ),
        v.metadata({
          description:
            "String template for the per-member section body in the release proposal body.\n" +
            "Wrapped in per-member markers and extracted on publish as the GitHub Release content.\n" +
            "Allowed patterns: all fixed and dynamic string patterns for this workspace member.\n" +
            `Default: ${
              JSON.stringify(MULTI_MEMBER_CONFIG_DEFAULTS.review.memberBodyTemplate)
            }`,
        }),
      ),
      memberBodyTemplatePath: v.pipe(
        v.optional(trimNonEmptyStringSchema),
        v.metadata({
          description:
            "Path to text file containing the member body template. Overrides the inline template when both are provided.\n" +
            `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
            "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
        }),
      ),

      memberFooterTemplate: v.pipe(
        v.optional(v.string()),
        v.metadata({
          description:
            "String template for the per-member section footer in the release proposal body.\n" +
            "Rendered after the member body markers. Appears in the PR only - not extracted for the GitHub Release.\n" +
            "Allowed patterns: all fixed and dynamic string patterns for this workspace member.",
        }),
      ),
      memberFooterTemplatePath: v.pipe(
        v.optional(trimNonEmptyStringSchema),
        v.metadata({
          description:
            "Path to text file containing the member footer template. Overrides the inline template when both are provided.\n" +
            `To customize whether this file is fetched locally or remotely, see source mode: ${DOCS_EXT_REF_TOKEN}/docs/input-options.md#source-mode-optional\n` +
            "This path is always relative to the workspace/repository root, even in multi-member mode (monorepo).",
        }),
      ),
    } satisfies Record<
      keyof Omit<
        ReviewConfigOutput,
        | "draft"
        | "workingBranchNameTemplate"
        | "titleTemplate"
        | "titleTemplatePath"
        | "headerTemplate"
        | "headerTemplatePath"
        | "bodyTemplate"
        | "bodyTemplatePath"
        | "footerTemplate"
        | "footerTemplatePath"
        | "labels"
        | "assignees"
        | "reviewers"
      > & {
        memberHeaderTemplate: unknown;
        memberHeaderTemplatePath: unknown;
        memberBodyTemplate: unknown;
        memberBodyTemplatePath: unknown;
        memberFooterTemplate: unknown;
        memberFooterTemplatePath: unknown;
      },
      unknown
    >,
  ),
  v.metadata({
    description: reviewConfigDesc,
  }),
);

type ReviewConfigWorkspaceMemberOutput = v.InferOutput<
  typeof ReviewConfigWorkspaceMemberSchema
>;

export const ReviewConfigResolvedSchema = v.object(
  {
    ...ReviewConfigSchema.entries,
    ...ReviewConfigWorkspaceMemberSchema.entries,
  } satisfies Record<
    keyof ReviewConfigOutput | keyof ReviewConfigWorkspaceMemberOutput,
    unknown
  >,
);

export type ReviewConfigResolvedOutput = v.InferOutput<
  typeof ReviewConfigResolvedSchema
>;
