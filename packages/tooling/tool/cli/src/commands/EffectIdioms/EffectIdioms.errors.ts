/**
 * Tagged errors for the `beep effect-idioms` command group.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { Err } from "@beep/utils";
import * as Inspectable from "effect/Inspectable";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectIdioms.errors");

/**
 * **Example** (Read an effect idioms error)
 *
 * ```ts import.meta.vitest name="Read an effect idioms error"
 * import { EffectIdiomsError } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const error = EffectIdiomsError.new("could not read the effect version")
 * error.message // => "could not read the effect version"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class EffectIdiomsError extends S.TaggedError<EffectIdiomsError, { readonly brand: unique symbol }>(
  $I`EffectIdiomsError`
)(
  "EffectIdiomsError",
  {
    message: S.String,
    cause: S.optionalKey(S.Defect({ includeStack: true })),
  },
  $I.annoteError<EffectIdiomsError>("EffectIdiomsError", {
    description:
      "beep effect-idioms could not read the installed Effect packages or their sources, found a module no curated table places, or could not read or write the generated module index files.",
  })
) {
  static readonly new = (message: string): EffectIdiomsError => EffectIdiomsError.make({ message });

  static readonly fromCause = (cause: unknown, message: string): EffectIdiomsError =>
    EffectIdiomsError.make({ message: `${message}: ${Inspectable.toStringUnknown(cause, 0)}`, cause });

  static readonly mapError = Err.mapCauseError<EffectIdiomsError, [message: string]>(EffectIdiomsError.fromCause);
}
