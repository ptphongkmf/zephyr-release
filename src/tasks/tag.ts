import picomatch from "picomatch";
import { escape } from "@std/regexp";
import { getTextFile } from "./file.ts";
import { resolveStringTemplate } from "./string-templates-and-patterns/resolve-template.ts";
import type { StringPatternContext } from "./string-templates-and-patterns/pattern-context.ts";
import { TaggerDateOptions } from "../constants/release-tag-options.ts";
import type { TagConfigResolvedOutput } from "../schemas/configs/modules/tag-config.ts";
import type { InputsOutput } from "../schemas/inputs/inputs.ts";
import type { PlatformProvider } from "../types/providers/platform-provider.ts";
import type { TaggerRequest } from "../types/tag.ts";

type CreateTagInputsParams = Pick<
  InputsOutput,
  "triggerCommitHash" | "workspacePath" | "sourceMode"
>;

interface CreateTagConfigParams {
  tag: Pick<
    TagConfigResolvedOutput,
    | "nameTemplate"
    | "type"
    | "messageTemplate"
    | "messageTemplatePath"
    | "tagger"
  >;
}

/** @throws */
export async function createTag(
  provider: PlatformProvider,
  targetCommitHash: string,
  inputs: CreateTagInputsParams,
  resolvedConfig: CreateTagConfigParams,
  patternContext: StringPatternContext,
) {
  const { triggerCommitHash, workspacePath, sourceMode } = inputs;
  const {
    nameTemplate,
    type,
    messageTemplate,
    messageTemplatePath,
    tagger,
  } = resolvedConfig.tag;

  let tagMessage: string | undefined;
  if (messageTemplatePath) {
    const msgTemplate = await getTextFile(
      sourceMode.overrides[messageTemplatePath] ?? sourceMode.mode,
      messageTemplatePath,
      { provider, workspacePath: workspacePath, ref: triggerCommitHash },
    );
    tagMessage = await resolveStringTemplate(msgTemplate, patternContext);
  } else {
    tagMessage = await resolveStringTemplate(messageTemplate, patternContext);
  }

  let taggerData: TaggerRequest | undefined;
  if (tagger) {
    let taggerDate: string | undefined;
    if (tagger.date) {
      switch (tagger.date) {
        case TaggerDateOptions.now:
          taggerDate = new Date().toISOString();
          break;
        case TaggerDateOptions.commitDate: {
          const commitData = await provider.getCommit(targetCommitHash);
          taggerDate = commitData.committer.date.toString();
          break;
        }
        case TaggerDateOptions.authorDate: {
          const commitData = await provider.getCommit(targetCommitHash);
          taggerDate = commitData.author.date.toString();
          break;
        }

        default:
          taggerDate = new Date(tagger.date).toISOString();
          break;
      }
    }

    taggerData = {
      name: tagger.name,
      email: tagger.email,
      date: taggerDate,
    };
  }

  return await provider.createTag(
    await resolveStringTemplate(nameTemplate, patternContext),
    targetCommitHash,
    type,
    tagMessage,
    taggerData,
  );
}

/**
 * Converts a LiquidJS template like `{{ name }}-v{{ nextVersion }}`
 * into a precise RegExp like `/^name\-v.*$/`.
 *
 * It escapes all literal parts of the template so that characters
 * like `[` or `.` aren't accidentally treated as regex/glob metacharacters,
 * and replaces all `{{ ... }}` tokens with `.*`.
 */
function templateToRegexPattern(template: string): RegExp {
  const parts = template.split(/\{\{[\s\S]*?\}\}/g);
  const escapedParts = parts.map((part) => escape(part));
  return new RegExp("^" + escapedParts.join(".*") + "$");
}

/**
 * Build an array of RegExp match patterns from:
 * 1. Auto-derived pattern from `nameTemplate` (always included)
 * 2. User-provided `matchPatterns` globs (if any)
 */
export function buildTagMatchPatterns(
  nameTemplate: string,
  userMatchPatterns?: string[],
): RegExp[] {
  const derivedRegex = templateToRegexPattern(nameTemplate);

  const regexes = (userMatchPatterns ?? []).map((glob) =>
    picomatch.makeRe(glob)
  );

  return [derivedRegex, ...regexes];
}
