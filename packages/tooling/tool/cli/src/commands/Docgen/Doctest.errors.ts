/**
 * Error models for Docgen doctest analysis and source rewriting.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $RepoCliId } from "../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Docgen/Doctest.errors")

/**
 * Reports a failure to discover, parse, classify, or validate a doctest fence.
 *
 * **Example** (Describe an analysis failure)
 *
 * ```ts
 * import { DoctestAnalysisError } from "@beep/repo-cli/commands/Docgen"
 *
 * const error = DoctestAnalysisError.make({
 *   message: "The fence assertion is invalid.",
 *   file: "packages/example/src/index.ts",
 *   line: 12
 * })
 * console.log(error._tag)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DoctestAnalysisError extends S.TaggedError<DoctestAnalysisError, { readonly brand: unique symbol }>(
  $I`DoctestAnalysisError`
)(
  "DoctestAnalysisError",
  {
    message: S.NonEmptyString,
    file: S.optionalKey(S.NonEmptyString),
    line: S.optionalKey(S.Natural)
  },
  $I.annoteError<DoctestAnalysisError>("DoctestAnalysisError", {
    description: "Fence discovery, parsing, or classification failed."
  })
) {}

/**
 * Reports that a planned fence edit no longer applies to the analyzed source.
 *
 * **Example** (Describe a stale rewrite)
 *
 * ```ts
 * import { DoctestRewriteError } from "@beep/repo-cli/commands/Docgen"
 *
 * const error = DoctestRewriteError.make({
 *   message: "The source changed after analysis.",
 *   file: "packages/example/src/index.ts",
 *   line: 12
 * })
 * console.log(error.file)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DoctestRewriteError extends S.TaggedError<DoctestRewriteError, { readonly brand: unique symbol }>(
  $I`DoctestRewriteError`
)(
  "DoctestRewriteError",
  {
    message: S.NonEmptyString,
    file: S.NonEmptyString,
    line: S.optionalKey(S.Natural)
  },
  $I.annoteError<DoctestRewriteError>("DoctestRewriteError", {
    description: "A planned rewrite could not be applied to the exact analyzed source."
  })
) {}
