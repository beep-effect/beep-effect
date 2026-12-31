/**
 * The failure a person causes by backing out of a prompt: it exits 130 with one fixed line, never a stack.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"

import { $CliKitId } from "./internal/CliKitId.ts"

const $I = $CliKitId.create("Cancelled")

/**
 * **Details**
 *
 * Exits `130`, the conventional status for a run ended by the user, through
 * core's own `Runtime.errorExitCode` marker, so `CliRuntime.reportFailures`
 * keeps it. Its default rendering is one line, `cancelled; nothing written`,
 * because nothing has been written by the time a prompt is cancelled and a
 * stack trace would only alarm. A consumer `render` still overrides the line, and can hand off to it: the line is
 * the error's `message`, so `error.message` and `String(error)` carry it.
 *
 * **Example** (Inspect a cancelled prompt)
 *
 * ```ts import.meta.vitest name="Inspect a cancelled prompt"
 * import { Cancelled } from "@beep/cli-kit/Cancelled";
 *
 * Cancelled.make({ reason: "escape" }).message // => "cancelled; nothing written"
 * ```
 *
 * @category errors
 */
export class Cancelled extends S.TaggedError<Cancelled, { readonly brand: unique symbol }>($I`Cancelled`)(
  "Cancelled",
  {
    reason: S.Literals(["escape", "interrupt"]).pipe(
      $I.annoteKey("Cancelled.reason", {
        description: "Whether the person pressed escape or the interactive prompt was interrupted"
      })
    )
  },
  $I.annoteError<Cancelled>("Cancelled", {
    description: "A person backed out of an interactive prompt: they pressed escape, or the prompt was interrupted."
  })
) {
  /**
   * The one line, `cancelled; nothing written`.
   *
   * **Details**
   *
   * A prototype getter, not a field, so it is not part of the encoded form, equality or a JSON dump. Assigning to
   * it is ignored: a library that rewrites `error.message` (to prefix a context, say) must not make this error throw,
   * which a getter-only property does in strict mode. The line is fixed.
   *
   * **Example** (Read the fixed cancellation message)
   *
   * ```ts import.meta.vitest name="Read the fixed cancellation message"
   * import { Cancelled } from "@beep/cli-kit/Cancelled";
   *
   * Cancelled.make({ reason: "interrupt" }).message // => "cancelled; nothing written"
   * ```
   *
   * @category getters
   */
  override get message(): string {
    return "cancelled; nothing written"
  }

  override set message(_value: string) {}

  /**
   * The process exit code: `130`.
   *
   * **Details**
   *
   * A prototype getter rather than an own field, so a JSON or logger dump of the error does not carry the
   * runtime marker.
   *
   * **Example** (Read the cancellation exit code)
   *
   * ```ts import.meta.vitest name="Read the cancellation exit code"
   * import { Cancelled } from "@beep/cli-kit/Cancelled";
   * import * as Runtime from "effect/Runtime";
   *
   * Cancelled.make({ reason: "escape" })[Runtime.errorExitCode] // => 130
   * ```
   *
   * @category getters
   */
  override get [Runtime.errorExitCode](): number {
    return 130
  }
}
