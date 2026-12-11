import * as v from "@valibot/valibot";
import { SINGLE_MEMBER_CONFIG_DEFAULTS } from "../../../constants/defaults/config.ts";
import { AutoStrategySchema } from "./components/auto-release-strategy.ts";

const autoTriggerStrategySchema = AutoStrategySchema;
const autoTriggerStrategyDesc =
  "Defines the strategy that determines whether an automated release should be triggered. Used when `releaseFlow` is " +
  'set to "auto".\n';

const autoConfigDesc =
  'Configuration specific to the "auto" release flow. Defines the conditions and strategies for bypassing proposals ' +
  "and committing releases directly.";

export const AutoConfigSchema = v.pipe(
  v.object({
    triggerStrategy: v.pipe(
      v.optional(
        autoTriggerStrategySchema,
        SINGLE_MEMBER_CONFIG_DEFAULTS.auto.triggerStrategy,
      ),
      v.metadata({
        description: autoTriggerStrategyDesc +
          `Default: ${
            JSON.stringify(SINGLE_MEMBER_CONFIG_DEFAULTS.auto.triggerStrategy)
          }`,
      }),
    ),
  }),
  v.metadata({
    description: autoConfigDesc,
  }),
);

type _AutoConfigInput = v.InferInput<typeof AutoConfigSchema>;
type AutoConfigOutput = v.InferOutput<typeof AutoConfigSchema>;

export const AutoConfigWorkspaceMemberSchema = v.pipe(
  v.object(
    {
      triggerStrategy: v.pipe(
        v.optional(autoTriggerStrategySchema),
        v.metadata({
          description: autoTriggerStrategyDesc +
            "Default: inherit from root",
        }),
      ),
    } satisfies Record<keyof AutoConfigOutput, unknown>,
  ),
  v.metadata({
    description: autoConfigDesc,
  }),
);

export type AutoConfigResolvedOutput = AutoConfigOutput;
