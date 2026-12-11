import * as v from "@valibot/valibot";
import {
  BumpRuleCoreWorkspaceMemberSchema,
  BumpRuleCoreSchema,
} from "./components/bump-rule-core.ts";
import {
  BumpRuleExtensionWorkspaceMemberSchema,
  BumpRuleExtensionSchema,
} from "./components/bump-rule-extension.ts";
import { SINGLE_MEMBER_CONFIG_DEFAULTS } from "../../../constants/defaults/config.ts";
import { transformObjKeyToKebabCase } from "../../../utils/transformers/object.ts";

const treatMajorAsMinorPreStableSchema = v.boolean();
const treatMajorAsMinorPreStableDesc =
  "Treats major changes as minor version bumps in pre-1.0 (0.x.x) releases.\n";

const treatMinorAsPatchPreStableSchema = v.boolean();
const treatMinorAsPatchPreStableDesc =
  "Treats minor changes as patch version bumps in pre-1.0 (0.x.x) releases.\n";

const majorVersionDesc = "Strategy for bumping major version (x.2.3).\n";
const minorVersionDesc = "Strategy for bumping minor version (1.x.3).\n";
const patchVersionDesc = "Strategy for bumping patch version (1.2.x).\n";

const prereleaseVersionDesc =
  "Strategy for bumping prerelease version (1.2.3-x.x).\n";
const buildMetadataDesc = "Strategy for bumping build metadata (1.2.3+x.x).\n";

const bumpStrategyConfigDesc =
  "Configuration options to calculate the next version number.";

export const BumpStrategyConfigSchema = v.pipe(
  v.object({
    treatMajorAsMinorPreStable: v.pipe(
      v.optional(
        treatMajorAsMinorPreStableSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.treatMajorAsMinorPreStable,
      ),
      v.metadata({
        description: treatMajorAsMinorPreStableDesc +
          `Default: ${SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.treatMajorAsMinorPreStable}`,
      }),
    ),
    treatMinorAsPatchPreStable: v.pipe(
      v.optional(
        treatMinorAsPatchPreStableSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.treatMinorAsPatchPreStable,
      ),
      v.metadata({
        description: treatMinorAsPatchPreStableDesc +
          `Default: ${SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.treatMinorAsPatchPreStable}`,
      }),
    ),

    major: v.pipe(
      v.optional(
        BumpRuleCoreSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.major,
      ),
      v.metadata({
        description: majorVersionDesc +
          `Default: ${
            JSON.stringify(
              transformObjKeyToKebabCase(
                SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.major,
              ),
              null,
              2,
            )
          }`,
      }),
    ),
    minor: v.pipe(
      v.optional(
        BumpRuleCoreSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.minor,
      ),
      v.metadata({
        description: minorVersionDesc +
          `Default: ${
            JSON.stringify(
              transformObjKeyToKebabCase(
                SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.minor,
              ),
              null,
              2,
            )
          }`,
      }),
    ),
    patch: v.pipe(
      v.optional(
        BumpRuleCoreSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.patch,
      ),
      v.metadata({
        description: patchVersionDesc +
          `Default: ${
            JSON.stringify(
              transformObjKeyToKebabCase(
                SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.patch,
              ),
              null,
              2,
            )
          }`,
      }),
    ),

    prerelease: v.pipe(
      v.optional(
        BumpRuleExtensionSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.prerelease,
      ),
      v.metadata({
        description: prereleaseVersionDesc,
      }),
    ),
    build: v.pipe(
      v.optional(
        BumpRuleExtensionSchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.bumpStrategy.build,
      ),
      v.metadata({
        description: buildMetadataDesc,
      }),
    ),
  }),
  v.metadata({
    description: bumpStrategyConfigDesc,
  }),
);

type _BumpStrategyConfigInput = v.InferInput<typeof BumpStrategyConfigSchema>;
type BumpStrategyConfigOutput = v.InferOutput<
  typeof BumpStrategyConfigSchema
>;

export const BumpStrategyConfigWorkspaceMemberSchema = v.pipe(
  v.object(
    {
      treatMajorAsMinorPreStable: v.pipe(
        v.optional(treatMajorAsMinorPreStableSchema),
        v.metadata({
          description: treatMajorAsMinorPreStableDesc +
            "Default: inherit from root",
        }),
      ),
      treatMinorAsPatchPreStable: v.pipe(
        v.optional(treatMinorAsPatchPreStableSchema),
        v.metadata({
          description: treatMinorAsPatchPreStableDesc +
            "Default: inherit from root",
        }),
      ),

      major: v.pipe(
        v.optional(BumpRuleCoreWorkspaceMemberSchema),
        v.metadata({
          description: majorVersionDesc + "Default: inherit from root",
        }),
      ),
      minor: v.pipe(
        v.optional(BumpRuleCoreWorkspaceMemberSchema),
        v.metadata({
          description: minorVersionDesc + "Default: inherit from root",
        }),
      ),
      patch: v.pipe(
        v.optional(BumpRuleCoreWorkspaceMemberSchema),
        v.metadata({
          description: patchVersionDesc + "Default: inherit from root",
        }),
      ),

      prerelease: v.pipe(
        v.optional(BumpRuleExtensionWorkspaceMemberSchema),
        v.metadata({
          description: prereleaseVersionDesc + "Default: inherit from root",
        }),
      ),
      build: v.pipe(
        v.optional(BumpRuleExtensionWorkspaceMemberSchema),
        v.metadata({
          description: buildMetadataDesc + "Default: inherit from root",
        }),
      ),
    } satisfies Record<keyof BumpStrategyConfigOutput, unknown>,
  ),
  v.metadata({
    description: bumpStrategyConfigDesc,
  }),
);

export type BumpStrategyConfigResolvedOutput = BumpStrategyConfigOutput;
