/**
 * The refusal shared by `beep push` and the pull request commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $RepoCliId } from "../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Pr/Pr.errors")

/**
 * **Details**
 *
 * The program's runtime prints the message and exits 1, so a command fails with
 * this error and prints nothing itself.
 *
 * **Example** (Refuse a push)
 *
 * ```ts
 * import { PrError } from "@beep/repo-cli/commands/Pr/Pr.errors"
 *
 * const error = PrError.make({ message: "HEAD is detached." })
 * console.log(error.message) // HEAD is detached.
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PrError extends S.TaggedError<PrError, { readonly brand: unique symbol }>($I`PrError`)(
  "PrError",
  { message: S.String },
  $I.annoteError<PrError>("PrError", {
    description: "A push or pull request command refused to go on. The message says why and what to do."
  })
) {}
