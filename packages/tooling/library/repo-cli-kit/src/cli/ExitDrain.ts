/**
 * Stream-console drain shared by the command-line entry points.
 *
 * **Details**
 *
 * The runner's `onExit` hard-exits on a nonzero code, so the stream console
 * must drain first; a dropped-line report goes to the other stream. Each entry
 * point drains here, then exits from its own module.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "effect/Option";
import { drainProcessStreams, ProcessStreamName, writeBestEffortLine } from "./Stdout.ts";

/**
 * Drain the process streams, report any dropped lines, then call `onDrained`.
 *
 * **Example** (Exit after the stream console drains)
 *
 * ```ts
 * import { drainThenExit } from "@beep/repo-cli-kit/cli/ExitDrain"
 *
 * drainThenExit({ label: "beep-ci", code: 0, onDrained: () => console.log("drained") })
 * ```
 *
 * @param options - The entry point `label` and the teardown's exit `code`, both printed in the dropped-line report, and `onDrained`, called once the streams have drained.
 * @returns Nothing; `onDrained` runs after the streams have drained or have failed.
 * @category services
 * @since 0.0.0
 */
export const drainThenExit = ({
  label,
  code,
  onDrained,
}: {
  readonly label: string;
  readonly code: number;
  readonly onDrained: () => void;
}): void =>
  drainProcessStreams((failure) => {
    if (O.isSome(failure)) {
      const { stream, message, droppedLines } = failure.value;
      const channel = ProcessStreamName.is.stderr(stream) ? process.stdout : process.stderr;
      const fallback = ProcessStreamName.is.stderr(stream) ? process.stderr : process.stdout;
      writeBestEffortLine(
        channel,
        fallback,
        `[${label}] exiting with code ${code}; ${stream} write failed: ${message}; ${droppedLines} line(s) dropped\n`
      );
    }
    onDrained();
  });
