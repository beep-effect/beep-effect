/**
 * Runnable lane names shared by dispatch and hosted outcome schemas.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";

const $I = $RepoCliId.create("commands/Ci/CiLane");

/**
 * Runnable CI lane identifiers (every check.yml lane with a CLI body).
 *
 * **Example** (Configure a CI lane)
 *
 * ```ts
 * import { CI_LANE_ID_VALUES } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_LANE_ID_VALUES.includes("check")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CI_LANE_ID_VALUES = [
  "build",
  "check",
  "codegen",
  "commitlint",
  "coverage",
  "desktop-ipc",
  "docgen",
  "docs-policy",
  "doctest",
  "ecosystem",
  "fallow",
  "jsdoc-ratchet",
  "labs",
  "lint",
  "lint-policy",
  "nix",
  "property",
  "repo-sanity",
  "sast",
  "secrets",
  "security",
  "storybook",
  "test-integration",
  "test-unit",
] as const;

/**
 * **Example** (Configure a CI lane)
 *
 * ```ts
 * import { CiLaneId } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiLaneId.is.lint("lint"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiLaneId = LiteralKit(CI_LANE_ID_VALUES).pipe(
  $I.annoteSchema("CiLaneId", {
    description: "Runnable CI lane identifier handled by beep ci lane.",
  })
);

/**
 * **Example** (Configure a CI lane)
 *
 * ```ts
 * import type { CiLaneId } from "@beep/repo-cli/commands/Ci"
 *
 * const lane: CiLaneId = "lint"
 * console.log(lane) // example value
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiLaneId = typeof CiLaneId.Type;
