import { assert } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";

/**
 * Runs one unsigned git command in a fixture repository and asserts that it succeeded.
 *
 * **Example** (Stage a fixture)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { runGit } from "./Git.ts"
 *
 * console.log(Effect.isEffect(runGit("/fixture", ["add", "."]))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runGit = Effect.fn("Git.runGit")(function* (repoRoot: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", ["-c", "commit.gpgSign=false", ...args], {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode1 = yield* handle.exitCode;
  assert.strictEqual(exitCode1, 0);
});
