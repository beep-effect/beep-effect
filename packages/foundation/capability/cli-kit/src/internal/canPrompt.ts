import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import type { TerminalEnvShape } from "@beep/runtime-env"

/**
 * Whether the terminal facts let a run prompt: a terminal on standard input and on standard output, and a `TERM` that
 * is not `dumb`. A dumb terminal is a terminal, but it cannot move the cursor or take synchronized output, which every
 * redrawing prompt and screen needs. `TERM` is read through `Config` (never `process`), and only when both streams are
 * terminals; a read that fails counts as unset, as the env package treats every read.
 *
 * **Example** (Refuse a prompt with redirected input)
 *
 * ```ts import.meta.vitest name="Refuse a prompt with redirected input"
 * import { canPrompt } from "./canPrompt.ts"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { StreamEnv, TerminalSnapshot } from "@beep/runtime-env/TerminalEnv"
 *
 * const stream = StreamEnv.make({ isTerminal: false, color: "none", hyperlinks: false, columns: O.none<number>() })
 * const terminal = {
 *   ...TerminalSnapshot.make({ stdinIsTerminal: false, stdout: stream, stderr: stream }),
 *   width: () => 80,
 * }
 * Effect.runSync(canPrompt(terminal)) // => false
 * ```
 *
 * @category predicates
 */
export const canPrompt = (terminal: TerminalEnvShape): Effect.Effect<boolean> =>
  terminal.stdinIsTerminal && terminal.stdout.isTerminal
    ? Effect.map(
        Config.option(Config.String("TERM")).pipe(Effect.orElseSucceed(O.none<string>)),
        (term) => !(O.isSome(term) && term.value === "dumb")
      )
    : Effect.succeed(false)
