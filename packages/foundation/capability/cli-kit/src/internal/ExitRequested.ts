import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"

import { $CliKitId } from "./CliKitId.ts"

const $I = $CliKitId.create("internal/ExitRequested")

/**
 * The failure `CliRuntime.main` raises when a successful program recorded a
 * non-zero exit code through `CliExit`. Private: nothing outside this package
 * constructs or matches it, and `reportFailures` never renders it.
 *
 * **Example** (Represent a requested process exit)
 *
 * ```ts import.meta.vitest name="Represent a requested process exit"
 * import { ExitRequested } from "./ExitRequested.ts"
 *
 * const exit = ExitRequested.make({ code: 2 })
 * exit.message // => "exit 2"
 * ```
 *
 * @category errors
 */
export class ExitRequested extends S.TaggedError<ExitRequested, { readonly brand: unique symbol }>($I`ExitRequested`)(
  "ExitRequested",
  {
    code: S.Finite.pipe(
      $I.annoteKey("ExitRequested.code", {
        description: "The non-zero exit code recorded by a successful CLI program."
      })
    )
  },
  $I.annoteError<ExitRequested>("ExitRequested", {
    description: "A successful CLI program requested a non-zero process exit without a failure report."
  })
) {
  override readonly name = "ExitRequested"
  override readonly [Runtime.errorReported] = false

  /**
   * Describes the requested process exit without a failure report.
   *
   * **Example** (Read the exit message)
   *
   * ```ts import.meta.vitest name="Read the exit message"
   * import { ExitRequested } from "./ExitRequested.ts"
   *
   * ExitRequested.make({ code: 3 }).message // => "exit 3"
   * ```
   *
   * @category getters
   */
  override get message(): string {
    return `exit ${this.code}`
  }

  /**
   * Exposes the recorded exit code to the Effect runtime.
   *
   * **Example** (Read the runtime exit code)
   *
   * ```ts import.meta.vitest name="Read the runtime exit code"
   * import { ExitRequested } from "./ExitRequested.ts"
   *
   * import * as Runtime from "effect/Runtime"
   *
   * ExitRequested.make({ code: 3 })[Runtime.errorExitCode] // => 3
   * ```
   *
   * @category getters
   */
  override get [Runtime.errorExitCode](): number {
    return this.code
  }
}
