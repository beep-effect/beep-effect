/**
 * Schemas for the projection merge driver.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";

const $I = $RepoCliId.create("commands/Git/Git.schemas");

/**
 * **Example** (Recognise a projection file)
 *
 * ```ts
 * import { MergeDriverProjectionFile } from "@beep/repo-cli/commands/Git"
 *
 * console.log(MergeDriverProjectionFile.is["tsconfig.json"]("tsconfig.json")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MergeDriverProjectionFile = LiteralKit([
  "standards/fallow.boundaries.generated.jsonc",
  "tsconfig.json",
  "tsconfig.packages.json",
]).pipe(
  $I.annoteSchema("MergeDriverProjectionFile", {
    description: "Fixed repository path the regenerate merge driver accepts as a generator projection.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type MergeDriverProjectionFile = typeof MergeDriverProjectionFile.Type;

/**
 * Any repository path the regenerate merge driver accepts.
 *
 * **Example** (Reject a hand-authored file)
 *
 * ```ts
 * import { MergeDriverProjectionPath } from "@beep/repo-cli/commands/Git"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(MergeDriverProjectionPath)("bun.lock")) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MergeDriverProjectionPath = MergeDriverProjectionFile.pipe(
  $I.annoteSchema("MergeDriverProjectionPath", {
    description: "Repository path the regenerate merge driver treats as a pure generator projection.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type MergeDriverProjectionPath = typeof MergeDriverProjectionPath.Type;
