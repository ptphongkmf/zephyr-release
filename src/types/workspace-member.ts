import type { ResolvedConfig } from "../schemas/configs/resolved-config.ts";

export interface ResolvedWorkspaceMember {
  /** Relative path from workspace root (e.g. "packages/core", or "." in single-member mode) */
  relativePath: string;
  /**
   * Fully merged config (mode defaults < root config < workspace member overrides),
   * validated through ResolvedConfigSchema in both single-member and multi-member modes.
   */
  resolvedConfig: ResolvedConfig;
}
