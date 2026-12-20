import { format, type SemVer } from "@std/semver";
import {
  DateTimeFormatter,
  nativeJs,
  type ZonedDateTime,
  ZoneId,
} from "@js-joda/core";
import type { RootConfigOutput } from "../../schemas/configs/root-config.ts";
import type { PlatformProvider } from "../../types/providers/platform-provider.ts";
import { taskLogger } from "../logger.ts";
import { startTime } from "../../main.ts";
import type {
  DynamicChangelogStringPattern,
  DynamicDatetimeStringPattern,
  FixedBaseStringPattern,
  FixedCurrentVersionStringPattern,
  FixedDatetimeStringPattern,
  FixedMemberStringPattern,
  FixedNextVersionStringPattern,
  FixedTagStringPattern,
  StringPatternContext,
} from "../../types/string-patterns.ts";
import type { ResolvedWorkspaceMember } from "../../types/workspace-member.ts";
import { resolveStringTemplate } from "./resolve-template.ts";
import { jsonValueNormalizer } from "../../utils/transformers/json.ts";

// --- Type ---

export type { StringPatternContext };

// --- Pure builder functions ---

export function createEmptyPatternContext(): StringPatternContext {
  return {};
}

export function addCustomPatternContext(
  patternContext: StringPatternContext,
  customPatterns: RootConfigOutput["customStringPatterns"],
): StringPatternContext {
  if (!customPatterns || Object.keys(customPatterns).length === 0) {
    return patternContext;
  }

  taskLogger.debug(
    "Custom string pattern context: " +
      JSON.stringify(customPatterns, null, 2),
  );
  // Custom goes first so built-in keys always win (spread order = last wins)
  return { ...customPatterns, ...patternContext };
}

export type AddBaseContextConfigParams = Pick<
  RootConfigOutput,
  "name" | "timeZone"
>;

/**
 * Add base project/repo patterns to context.
 */
export function addBasePatternContext(
  patternContext: StringPatternContext,
  provider: PlatformProvider,
  triggerBranchName: string,
  rootConfig: AddBaseContextConfigParams,
  isMultiMember: boolean,
): StringPatternContext {
  const base = {
    name: rootConfig.name,
    title: rootConfig.name,
    host: provider.getHost(),
    namespace: provider.getNamespace(),
    repository: provider.getRepositoryName(),
    commitPathPart: provider.getCommitPathPart(),
    referencePathPart: provider.getReferencePathPart(),

    triggerBranchName: triggerBranchName,

    timeZone: rootConfig.timeZone,

    isMultiMember,
  } satisfies Record<
    Exclude<FixedBaseStringPattern, "workingBranchName">,
    string | number | boolean | undefined
  >;

  taskLogger.debug(
    "Fixed base string pattern context: " + JSON.stringify(base, null, 2),
  );

  return { ...patternContext, ...base };
}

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

export function addWorkingBranchPatternContext(
  patternContext: StringPatternContext,
  workingBranchName: string,
): StringPatternContext {
  taskLogger.debug(
    "Working branch string pattern context: " +
      JSON.stringify({ workingBranchName }, null, 2),
  );
  return { ...patternContext, workingBranchName };
}

export function addDatetimePatternContext(
  patternContext: StringPatternContext,
  timeZone: string,
): StringPatternContext {
  const targetZoneId = ZoneId.of(timeZone);
  const fixedZonedDateTime = nativeJs(startTime, targetZoneId);

  function zdtFormat(zdt: ZonedDateTime, pattern: string) {
    return zdt.format(DateTimeFormatter.ofPattern(pattern));
  }

  const fixedContext = {
    timestamp: startTime.getTime(),
    "YYYY": zdtFormat(fixedZonedDateTime, "yyyy"),
    "MM": zdtFormat(fixedZonedDateTime, "MM"),
    "DD": zdtFormat(fixedZonedDateTime, "dd"),
    "HH": zdtFormat(fixedZonedDateTime, "HH"),
    "mm": zdtFormat(fixedZonedDateTime, "mm"),
    "ss": zdtFormat(fixedZonedDateTime, "ss"),
  } satisfies Record<FixedDatetimeStringPattern, string | number | undefined>;

  const dynamicContext = {
    nowTimestamp: () => new Date().getTime(),
    nowYYYY: () => zdtFormat(nativeJs(new Date(), targetZoneId), "yyyy"),
    nowMM: () => zdtFormat(nativeJs(new Date(), targetZoneId), "MM"),
    nowDD: () => zdtFormat(nativeJs(new Date(), targetZoneId), "dd"),
    nowHH: () => zdtFormat(nativeJs(new Date(), targetZoneId), "HH"),
    nowmm: () => zdtFormat(nativeJs(new Date(), targetZoneId), "mm"),
    nowss: () => zdtFormat(nativeJs(new Date(), targetZoneId), "ss"),
  } satisfies Record<DynamicDatetimeStringPattern, () => string | number>;

  taskLogger.debug(
    "Fixed and dynamic datetime string pattern context initialized.",
  );

  return { ...patternContext, ...fixedContext, ...dynamicContext };
}

export function addCurrentVersionPatternContext(
  patternContext: StringPatternContext,
  currentVersion?: SemVer,
): StringPatternContext {
  if (!currentVersion) return patternContext;

  const versionContext = {
    currentVersion: format(currentVersion),
    currentVersionCore:
      `${currentVersion.major}.${currentVersion.minor}.${currentVersion.patch}`,
    currentVersionPre: currentVersion?.prerelease?.length
      ? currentVersion.prerelease.join(".")
      : undefined,
    currentVersionBld: currentVersion?.build?.length
      ? currentVersion.build.join(".")
      : undefined,
  } satisfies Record<FixedCurrentVersionStringPattern, string | undefined>;

  taskLogger.debug(
    "Fixed current version string pattern context: " +
      JSON.stringify(versionContext, null, 2),
  );

  return { ...patternContext, ...versionContext };
}

export function addNextVersionPatternContext(
  patternContext: StringPatternContext,
  nextVersion: SemVer,
): StringPatternContext {
  const versionContext = {
    nextVersion: format(nextVersion),
    nextVersionCore:
      `${nextVersion.major}.${nextVersion.minor}.${nextVersion.patch}`,
    nextVersionPre: nextVersion.prerelease?.length
      ? nextVersion.prerelease.join(".")
      : undefined,
    nextVersionBld: nextVersion.build?.length
      ? nextVersion.build.join(".")
      : undefined,
  } satisfies Record<FixedNextVersionStringPattern, string | undefined>;

  taskLogger.debug(
    "Fixed next version string pattern context: " +
      JSON.stringify(versionContext, null, 2),
  );

  return { ...patternContext, ...versionContext };
}

export async function addTagPatternContext(
  patternContext: StringPatternContext,
  tagTemplate: string,
): Promise<StringPatternContext> {
  const tagContext = {
    tagName: await resolveStringTemplate(tagTemplate, patternContext),
  } satisfies Record<FixedTagStringPattern, string>;

  taskLogger.debug(
    "Fixed tag string pattern context: " + JSON.stringify(tagContext, null, 2),
  );

  return { ...patternContext, ...tagContext };
}

export function addChangelogPatternContext(
  patternContext: StringPatternContext,
  changelogRelease?: string,
  changelogReleaseBody?: string,
  changelogReleaseAlt?: string,
  changelogReleaseBodyAlt?: string,
): StringPatternContext {
  const context = {
    changelogRelease,
    changelogReleaseBody,
    changelogReleaseAlt,
    changelogReleaseBodyAlt,
  } satisfies Record<DynamicChangelogStringPattern, string | undefined>;

  taskLogger.debug(
    "Dynamic changelog string pattern context: " +
      JSON.stringify(context, null, 2),
  );

  return { ...patternContext, ...context };
}

import type { ReleaseContextEntry } from "../../types/release-context.ts";
export type { ReleaseContextEntry } from "../../types/release-context.ts";

export function addReleasesPatternContext(
  patternContext: StringPatternContext,
  releases: ReleaseContextEntry[],
): StringPatternContext {
  return { ...patternContext, releases };
}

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

// --- Stringify ---

export async function stringifyPatternContext(
  patternContext: StringPatternContext,
): Promise<string> {
  const resolvedContext: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(patternContext)) {
    if (typeof value === "function") {
      try {
        const result = await value();
        // If result is not another function, use it; otherwise use original value
        resolvedContext[key] = typeof result !== "function" ? result : value;
      } catch {
        // If function throws, use original value
        resolvedContext[key] = value;
      }
    } else {
      resolvedContext[key] = value;
    }
  }

  // jsonValueNormalizer will catch weird value like BigInt, ...
  return JSON.stringify(resolvedContext, jsonValueNormalizer);
}
