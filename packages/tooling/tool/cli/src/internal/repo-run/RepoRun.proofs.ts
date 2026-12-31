/**
 * Shared repository proof-surface definitions for repo-cli orchestration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../RepoCliId.ts"

const $I = $RepoCliId.create("internal/repo-run/RepoRun.proofs")

/**
 * GitHub check mode handled by `beep quality github-checks`.
 *
 * **Example** (Find the pre-push mode)
 *
 * ```ts
 * import * as A from "effect/Array"
 * import { GITHUB_CHECK_MODE_VALUES } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(A.contains(GITHUB_CHECK_MODE_VALUES, "pre-push")) // true
 * ```
 *
 * @category models
 */
export const GITHUB_CHECK_MODE_VALUES = [
  "cheap-gates",
  "quality",
  "review-fix",
  "repo-sanity",
  "secrets",
  "security",
  "sast",
  "pre-push"
] as const

/**
 * **Example** (Validate the security check mode)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { GithubCheckMode } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(S.is(GithubCheckMode)("security")) // true
 * ```
 *
 * @category models
 */
export const GithubCheckMode = LiteralKit(GITHUB_CHECK_MODE_VALUES).pipe(
  $I.annoteSchema("GithubCheckMode", {
    description: "GitHub verification mode handled by the repo-cli quality command group."
  })
)

/**
 * @category models
 */
export type GithubCheckMode = typeof GithubCheckMode.Type
