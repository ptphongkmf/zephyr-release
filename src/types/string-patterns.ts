export type StringPatternContext = Record<string, unknown>;

export type FixedBaseStringPattern =
  // Project info
  | "name"
  | "title"
  | "host"
  | "namespace"
  | "repository"
  | "commitPathPart"
  | "referencePathPart"
  | "triggerBranchName"
  | "workingBranchName"
  // Configuration
  | "timeZone"
  // Run context
  | "isMultiMember";

export type FixedMemberStringPattern =
  | "name"
  | "title"
  | "memberRelativePath";

export type FixedDatetimeStringPattern =
  | "timestamp"
  | "YYYY"
  | "MM"
  | "DD"
  | "HH"
  | "mm"
  | "ss";

export type DynamicDatetimeStringPattern =
  | "nowTimestamp"
  | "nowYYYY"
  | "nowMM"
  | "nowDD"
  | "nowHH"
  | "nowmm"
  | "nowss";

export type FixedCurrentVersionStringPattern =
  // Current version components
  | "currentVersion"
  | "currentVersionCore"
  | "currentVersionPre"
  | "currentVersionBld";

export type FixedNextVersionStringPattern =
  // Version components
  | "nextVersion"
  | "nextVersionCore"
  | "nextVersionPre"
  | "nextVersionBld";

export type FixedTagStringPattern = // Tag
  "tagName";

export type DynamicChangelogStringPattern =
  | "changelogRelease"
  | "changelogReleaseBody"
  | "changelogReleaseAlt"
  | "changelogReleaseBodyAlt";

export type ChangelogReleaseEntryPattern =
  | "commit"
  | "hash"
  | "type"
  | "scope"
  | "desc"
  | "body"
  | "footer"
  | "breakingDesc"
  | "isBreaking"
  | "authorName"
  | "authorEmail"
  | "authorDate"
  | "committerName"
  | "committerEmail"
  | "committerDate";

export type FixedReleasesStringPattern = "releases";
