/**
 * Typed error of the corpus restore programs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CorpusRestoreId } from "@beep/identity/packages";
import { OpaqueDefect } from "@beep/repo-cli-kit/schema/OpaqueDefect";
import { Err } from "@beep/utils";
import { dual } from "effect/Function";
import * as S from "effect/Schema";

const $I = $CorpusRestoreId.create("CorpusRestore.errors");

/**
 * **Example** (Create corpus command error)
 *
 * ```ts
 * import { CorpusCommandError } from "@beep/corpus-restore"
 *
 * const error = CorpusCommandError.make({ message: "Invalid corpus root" })
 * console.log(error.message)
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class CorpusCommandError extends S.TaggedError<CorpusCommandError, { readonly brand: unique symbol }>(
  $I`CorpusCommandError`
)(
  "CorpusCommandError",
  {
    message: S.String,
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<CorpusCommandError>("CorpusCommandError", {
    description: "A failure raised while preparing or applying a corpus curation operation.",
  })
) {
  /**
   * Construct a corpus command error from an original cause and message.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string): CorpusCommandError;
    (message: string): (cause: unknown) => CorpusCommandError;
  } = dual(2, (cause: unknown, message: string): CorpusCommandError => CorpusCommandError.make({ cause, message }));

  static readonly mapError = Err.mapToError(this.new);
}
