/**
 * Shared repository proof-surface definitions for repo-cli orchestration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";

const $I = $RepoCliId.create("internal/repo-run/RepoRun.proofs");

/**
 * GitHub check mode handled by `beep quality github-checks`.
 *
 * **Example** (Validate pre-push check mode)
 *
 * ```ts
 * import { GithubCheckMode } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(GithubCheckMode.is["pre-push"]("pre-push"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GITHUB_CHECK_MODE_VALUES = [
  "cheap-gates",
  "quality",
  "review-fix",
  "repo-sanity",
  "secrets",
  "security",
  "sast",
  "pre-push",
] as const;

/**
 * @category models
 * @since 0.0.0
 */
export const GithubCheckMode = LiteralKit(GITHUB_CHECK_MODE_VALUES).pipe(
  $I.annoteSchema("GithubCheckMode", {
    description: "GitHub verification mode handled by the repo-cli quality command group.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type GithubCheckMode = typeof GithubCheckMode.Type;
