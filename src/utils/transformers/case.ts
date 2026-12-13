import { toKebabCase } from "@std/text";
import { toConstantCase } from "@std/text/unstable-to-constant-case";

export function toOutputKey(k: string): string {
  return "zr-" + toKebabCase(k);
}

export function toEnvKey(k: string): string {
  return "ZR_" + toConstantCase(k);
}

/**
 * Sanitize a workspace member name for use in environment variable names.
 * Replaces any character that is not `[a-zA-Z0-9_]` with underscore.
 * Casing and structure are preserved ("least surprise").
 */
export function sanitizeNameForEnv(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * Sanitize a workspace member name for use in output names.
 * Replaces any character that is not `[a-zA-Z0-9_-]` with underscore.
 * Casing and structure are preserved ("least surprise").
 */
export function sanitizeNameForOutput(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** Workspace-member-specific env key: `ZR__<sanitized_name>__<CONSTANT_VAR>` */
export function toWorkspaceMemberEnvKey(
  memberName: string,
  varName: string,
): string {
  return "ZR__" + sanitizeNameForEnv(memberName) + "__" +
    toConstantCase(varName);
}

/** Workspace-member-specific output key: `zr--<sanitized_name>--<kebab-var>` */
export function toWorkspaceMemberOutputKey(
  memberName: string,
  varName: string,
): string {
  return "zr--" + sanitizeNameForOutput(memberName) + "--" +
    toKebabCase(varName);
}
