import type { RootConfigOutput } from "./root-config.ts";
import { toKebabCase } from "@std/text/to-kebab-case";
import { toSnakeCase } from "@std/text/to-snake-case";

const PATHS = [
  "workspaceMembers" satisfies keyof RootConfigOutput,
];

export const CONFIG_PRESERVE_KEYS_AT_PATH = [
  PATHS.join("."),
  PATHS.map(toKebabCase).join("."),
  PATHS.map(toSnakeCase).join("."),
];
