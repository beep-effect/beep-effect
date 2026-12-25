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

import { CliRuntime } from "@beep/cli-kit/CliRuntime";
import { renderCliFailure } from "@beep/repo-cli-kit/cli/FailureRendering";
import {
  drainProcessStreams,
  ProcessStreamName,
  streamConsole,
  writeBestEffortLine,
} from "@beep/repo-cli-kit/cli/Stdout";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Runtime from "effect/Runtime";
import { corpusRestoreCommand } from "./CorpusRestore.command.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";

const runCorpusRestore = Command.runWith(corpusRestoreCommand, { version: "0.0.0" });

/**
 * Build the corpus restore CLI's main effect over a platform layer.
 *
 * **Details**
 *
 * The platform services are built once. Output goes through the stream
 * console. A usage error exits with code 1. So does a failed run, unless its
 * error carries its own exit code, as a refusal of `restore-launch` does.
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
 * @param options - The command-line arguments after the runtime and entry path, and the platform services the commands run on.
 * @returns The effect `BunRuntime.runMain` runs.
 * @category use-cases
 * @since 0.0.0
 */
export const corpusRestoreMain = <E>({
  argv,
  platform,
}: {
  readonly argv: ReadonlyArray<string>;
  readonly platform: Layer.Layer<Command.Environment | Digest.Digest | SecureRandom.SecureRandom, E>;
}): Effect.Effect<void, Error> =>
  Effect.provideService(
    CliRuntime.main(
      platform.pipe(
        Layer.build,
        Effect.flatMap((context) => runCorpusRestore(argv).pipe(Effect.provide(context))),
        Effect.scoped
      ),
      { platform: Layer.empty, usageExitCode: 1, render: renderCliFailure(argv) }
    ),
    Console.Console,
    streamConsole
  );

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
 * @since 0.0.0
 */
export const corpusRestoreRunMainOptions: {
  readonly disableErrorReporting: true;
  readonly teardown: Runtime.Teardown;
} = {
  disableErrorReporting: true,
  teardown: (exit, onExit) =>
    Runtime.defaultTeardown(exit, (code) =>
      drainProcessStreams((failure) => {
        if (O.isSome(failure)) {
          const { stream, message, droppedLines } = failure.value;
          const channel = ProcessStreamName.is.stderr(stream) ? process.stdout : process.stderr;
          const fallback = ProcessStreamName.is.stderr(stream) ? process.stderr : process.stdout;
          writeBestEffortLine(
            channel,
            fallback,
            `[corpus-restore] exiting with code ${code}; ${stream} write failed: ${message}; ${droppedLines} line(s) dropped\n`
          );
        }
        onExit(code);
        process.exit(code);
      })
    ),
};
