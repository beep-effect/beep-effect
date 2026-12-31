/**
 * The corpus restore CLI's program and its run options.
 *
 * **Details**
 *
 * `src/bin.ts` hands both to `BunRuntime.runMain`. They live here so a test
 * can run the program over its own platform layer.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Runtime from "effect/Runtime"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import type * as Digest from "effect/crypto/Digest"
import type * as SecureRandom from "effect/crypto/SecureRandom"

import { drainThenExit } from "@beep/repo-cli-kit/cli/ExitDrain"
import { renderCliFailure } from "@beep/repo-cli-kit/cli/FailureRendering"
import { streamConsole } from "@beep/repo-cli-kit/cli/Stdout"
import { firstFailureOrDefect } from "@beep/utils/Errors"

import { corpusRestoreCommand } from "./CorpusRestore.command.ts"
import { CorpusCommandError } from "./CorpusRestore.errors.ts"

const runCorpusRestore = Command.runWith(corpusRestoreCommand, { version: "0.0.0" })

const diagnostic = (cause: Cause.Cause<unknown>) =>
  O.getOrElse(firstFailureOrDefect(cause), () => ({
    message: Cause.hasInterruptsOnly(cause) ? "All fibers interrupted without error" : "Empty cause"
  }))

/**
 * Build the corpus restore CLI's main effect over a platform layer.
 *
 * **Details**
 *
 * The platform services are built once. Output goes through the stream
 * console. A usage error exits with code 1. So does a failed run, unless its
 * error carries its own exit code, as a refusal of `restore-launch` does.
 *
 * - `options` — The command-line arguments after the runtime and entry path, and the platform services the commands run on.
 * - Result — The effect `BunRuntime.runMain` runs.
 *
 * **Example** (Build the main effect)
 *
 * ```ts
 * import { corpusRestoreMain } from "@beep/corpus-restore/CorpusRestore.main"
 * import { BunCrypto, BunServices } from "@effect/platform-bun"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 *
 * const main = corpusRestoreMain({
 *   argv: ["restore-verify", "--help"],
 *   platform: Layer.mergeAll(BunServices.layer, BunCrypto.layer)
 * })
 * console.log(Effect.isEffect(main)) // true
 * ```
 *
 * @category use-cases
 */
export const corpusRestoreMain = <E>({
  argv,
  platform
}: {
  readonly argv: ReadonlyArray<string>
  readonly platform: Layer.Layer<Command.Environment | Digest.Digest | SecureRandom.SecureRandom, E>
}): Effect.Effect<void, Error> =>
  platform.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provide(runCorpusRestore(argv), context)),
    Effect.scoped,
    Effect.tapCause((cause) =>
      Effect.forEach(
        renderCliFailure(argv)(diagnostic(cause), { cause }),
        (line) =>
          Console.error(Str.replaceAll(Str.replaceAll(line, "##[", "##\u200b["), /^([\s\u0085]*)::/gm, "$1\u200b::")),
        {
          concurrency: 1,
          discard: true
        }
      )
    ),
    Effect.mapError((error) => (P.isError(error) ? error : CorpusCommandError.new(error, "Restore platform failed"))),
    Effect.provideService(Console.Console, streamConsole)
  )

/**
 * The corpus restore CLI's `BunRuntime.runMain` options.
 *
 * **Details**
 *
 * The teardown writes out the stream console before it exits, because a
 * nonzero code ends the process at once. Lines that could not be written are
 * counted in one line on the other stream.
 *
 * **Example** (Read the run options)
 *
 * ```ts
 * import { corpusRestoreRunMainOptions } from "@beep/corpus-restore/CorpusRestore.main"
 *
 * console.log(corpusRestoreRunMainOptions.disableErrorReporting) // true
 * ```
 *
 * @category configuration
 */
export const corpusRestoreRunMainOptions: {
  readonly disableErrorReporting: true
  readonly teardown: Runtime.Teardown
} = {
  disableErrorReporting: true,
  teardown: (exit, onExit) =>
    Runtime.defaultTeardown(exit, (code) =>
      drainThenExit({ label: "corpus-restore", code, onDrained: () => onExit(code) })
    )
}
