/**
 * The failure a prompt raises when there is no terminal to prompt on: it exits 64 with one fixed line.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"

import { $CliKitId } from "./internal/CliKitId.ts"

const $I = $CliKitId.create("NotInteractive")

/**
 * **Details**
 *
 * Exits `64` (BSD `EX_USAGE`) through core's `Runtime.errorExitCode` marker:
 * the caller invoked the command the wrong way, so the fix is to run it in a
 * terminal or pass the flag that supplies the answer. Its default rendering is
 * one line, `not interactive: run in a terminal or pass the flag`, which is the error's `message`, so a consumer
 * `render` can print `error.message` and keep it.
 *
 * **Example** (Construct a missing-terminal error)
 *
 * ```ts import.meta.vitest name="Construct a missing-terminal error"
 * import { NotInteractive } from "@beep/cli-kit/NotInteractive"
 *
 * NotInteractive.make({})._tag // => "NotInteractive"
 * ```
 *
 * @category errors
 */
export class NotInteractive extends S.TaggedError<NotInteractive, { readonly brand: unique symbol }>(
  $I`NotInteractive`
)(
  "NotInteractive",
  {},
  $I.annoteError<NotInteractive>("NotInteractive", {
    description: "A command needed to prompt, but there is no terminal to prompt on."
  })
) {
  /**
   * The one line, `not interactive: run in a terminal or pass the flag`.
   *
   * **Details**
   *
   * A prototype getter, not a field, so it is not part of the encoded form, equality or a JSON dump. Assigning to
   * it is ignored: a library that rewrites `error.message` must not make this error throw, which a getter-only
   * property does in strict mode. The line is fixed.
   *
   * **Example** (Read the fixed guidance)
   *
   * ```ts import.meta.vitest name="Read the fixed guidance"
   * import { NotInteractive } from "@beep/cli-kit/NotInteractive"
   *
   * NotInteractive.make({}).message // => "not interactive: run in a terminal or pass the flag"
   * ```
   *
   * @category getters
   */
  override get message(): string {
    return "not interactive: run in a terminal or pass the flag"
  }

  override set message(_value: string) {}

  /**
   * The process exit code: `64`.
   *
   * **Details**
   *
   * A prototype getter rather than an own field, so a JSON or logger dump of the error does not carry the
   * runtime marker. It is the error's own code, so `CliRuntime`'s `usageExitCode` option does not change it.
   *
   * **Example** (Read the usage exit code)
   *
   * ```ts import.meta.vitest name="Read the usage exit code"
   * import { NotInteractive } from "@beep/cli-kit/NotInteractive"
   * import * as Runtime from "effect/Runtime"
   *
   * NotInteractive.make({})[Runtime.errorExitCode] // => 64
   * ```
   *
   * @category getters
   */
  override get [Runtime.errorExitCode](): number {
    return 64
  }
}
