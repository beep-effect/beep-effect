/**
 * The GitHub CLI as the pull request commands start it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Run } from "@beep/commands/Run";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Stream from "effect/Stream";

/**
 * Runs `gh` in a checkout and answers with what it printed.
 *
 * **Details**
 *
 * A non-zero exit fails with an error that names the command and carries the
 * end of what `gh` said.
 *
 * **Gotchas**
 *
 * That error shows every argument. Pass a body or a query through `stdin`.
 *
 * **Example** (Read the state of a pull request)
 *
 * ```ts import.meta.vitest name="Read the state of a pull request"
 * import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner"
 * import { gh } from "@beep/repo-cli/commands/Pr/Gh"
 * import * as Effect from "effect/Effect"
 *
 * const spawner = ScriptedSpawner.make(() => ({ stdout: "OPEN\n" }))
 * const state = gh("/repo", ["pr", "view", "7", "--json", "state", "--jq", ".state"], "").pipe(
 *   Effect.provide(spawner.layer)
 * )
 * await Effect.runPromise(state) // => "OPEN"
 * ```
 *
 * @param cwd - A folder inside the checkout, from which `gh` finds the repository.
 * @param args - The arguments after `gh`.
 * @param stdin - The text `gh` reads from standard input, or an empty string.
 * @returns Standard output without surrounding blanks.
 * @category processes
 * @since 0.0.0
 */
export const gh = Effect.fn("Pr.gh")(function* (cwd: string, args: ReadonlyArray<string>, stdin: string) {
  return yield* Run.text(
    // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-22): the pull request commands use gh's own sign-in
    ChildProcess.make("gh", args, { cwd, stdin: Stream.make(stdin).pipe(Stream.encodeText) }),
    { timeout: "2 minutes" }
  );
});
