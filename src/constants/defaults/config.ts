import { AutoStrategyTypes } from "../auto-release-strategy-types.ts";
import { countBreakingAsOptions } from "../bump-rules.ts";
import {
  CommitGroupModes,
  CommitSortOrders,
} from "../changelog-commit-options.ts";
import { ConfigFileFormatsWithAuto } from "../file-formats.ts";
import { AllowReleaseAsOptions } from "../release-as-options.ts";
import { ReleaseFlows } from "../release-flows.ts";
import { TagTypeOptions } from "../release-tag-options.ts";
import type { BumpRuleInput } from "../../schemas/configs/modules/components/bump-rule-core.ts";

export const SINGLE_MEMBER_CONFIG_DEFAULTS = {
  timeZone: "UTC",
  releaseFlow: ReleaseFlows.review,
  review: {
    draft: false,
    workingBranchNameTemplate: "zephyr-release/{{ triggerBranchName }}",
    titleTemplate: "chore: release {{ releases | format_release_tags }}",
    headerTemplate: "# 🤖 Release Proposal",
    bodyTemplate: "{{ releases | format_proposal_body }}",
    footerTemplate:
      "---\n*This proposal was generated with [Zephyr Release](https://github.com/ptphongkmf/zephyr-release)*",
    labels: {},
  },
  auto: {
    triggerStrategy: {
      type: AutoStrategyTypes.commitTypes,
    },
  },
  initialVersion: "0.1.0",
  /**
   * See: https://git.io/JqCZL
   */
  commitTypes: [
    { type: "feat", section: "Features" },
    { type: "fix", section: "Bug Fixes" },
    { type: "perf", section: "Performance Improvements" },
    { type: "revert", section: "Reverts" },
    { type: "docs", section: "Documentation", hidden: true },
    { type: "style", section: "Styles", hidden: true },
    { type: "chore", section: "Miscellaneous Chores", hidden: true },
    { type: "refactor", section: "Code Refactoring", hidden: true },
    { type: "test", section: "Tests", hidden: true },
    { type: "build", section: "Build System", hidden: true },
    { type: "ci", section: "Continuous Integration", hidden: true },
  ],
  maxCommitsToResolve: 100,
  allowedReleaseAsCommitTypes: AllowReleaseAsOptions.all,
  bumpStrategy: {
    treatMajorAsMinorPreStable: true,
    treatMinorAsPatchPreStable: true,
    major: {
      countBreakingAs: countBreakingAsOptions.commit,
    } satisfies BumpRuleInput,
    minor: {
      types: ["feat"],
    } satisfies BumpRuleInput,
    patch: {
      types: ["fix", "perf"],
    } satisfies BumpRuleInput,
    prerelease: {
      enabled: false,
      treatOverrideAsSignificant: false,
    },
    build: {
      enabled: false,
      treatOverrideAsSignificant: false,
    },
  },
  changelog: {
    writeToFile: true,
    path: "CHANGELOG.md",
    commitGroupMode: CommitGroupModes.scopeLast,
    commitSortOrder: CommitSortOrders.alphabetical,
    fileHeaderTemplate: "# Changelog\n\n<br>",
    fileReleaseTemplate: "{{ changelogRelease }}",
    releaseHeaderTemplate:
      "## {{ nextVersion | wrap_compare_latest_tag: tagName }} (\n    {{- YYYY }}-{{ MM }}-{{ DD }}) <!-- timezone: {{ timeZone }} -->",
    releaseSectionHeadingTemplate: "### {{ section }}",
    releaseSectionEntryTemplate:
      "- {% if scope %}**{{ scope }}:** {% endif %}{{ desc | format_commit_references: commit }} ([{{ hash | slice: 0, 7 }}](\n  {{- host }}/{{ namespace }}/{{ repository }}/{{ commitPathPart }}/{{ hash }}))",
    releaseBreakingSectionHeading: "### ⚠ BREAKING CHANGES",
    releaseBreakingSectionEntryTemplate:
      "- {% if scope %}**{{ scope }}:** {% endif %}{{ breakingDesc }}",
    releaseSectionHeadingTemplateAlt: "### {{ sectionAlt }}",
  },
  commit: {
    headerTemplate: "chore: release {{ releases | format_release_tags }}",
  },
  tag: {
    createTag: true,
    nameTemplate: "v{{ nextVersion }}",
    type: TagTypeOptions.lightweight,
    messageTemplate: "Release {{ tagName }}",
  },
  release: {
    createRelease: true,
    prerelease: false,
    draft: false,
    setLatest: true,
    titleTemplate: "{{ tagName }}",
    bodyTemplate: "{{ changelogRelease }}",
  },
  commandHooks: {
    timeout: 60 * 1000,
    continueOnError: false,
    stdoutOverrideFormat: ConfigFileFormatsWithAuto.auto,
  },
};

export const MULTI_MEMBER_CONFIG_DEFAULTS = {
  ...SINGLE_MEMBER_CONFIG_DEFAULTS,
  review: {
    ...SINGLE_MEMBER_CONFIG_DEFAULTS.review,
    memberBodyTemplate: "{{ changelogRelease }}",
  },
  tag: {
    ...SINGLE_MEMBER_CONFIG_DEFAULTS.tag,
    nameTemplate: "{{ name }}-v{{ nextVersion }}",
  },
};
