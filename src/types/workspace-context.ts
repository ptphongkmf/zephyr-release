import type { ResolvedConfig } from "../schemas/configs/resolved-config.ts";

export interface ResolvedWorkspace {
  /** Relative path from repo root */
  path: string;
  /**
   * Fully merged config (mode defaults < root config < workspace member overrides),
   * validated through ResolvedConfigSchema in both single-repo and monorepo modes.
   */
  config: ResolvedConfig;
}
