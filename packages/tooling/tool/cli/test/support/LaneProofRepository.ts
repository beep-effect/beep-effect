import { GithubCheckLaneSpec, QualityTaskStep } from "@beep/repo-cli/test/Quality";
import { assert } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import type { GithubCheckLaneWave } from "@beep/repo-cli/test/Quality";

/**
 * Runs one unsigned git command in a fixture repository and asserts that it succeeded.
 *
 * **Example** (Stage a fixture)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { runGit } from "./LaneProofRepository.ts"
 *
 * console.log(Effect.isEffect(runGit("/fixture", ["add", "."]))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const runGit = Effect.fn("LaneProofRepository.runGit")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const handle = yield* ChildProcess.make("git", ["-c", "commit.gpgSign=false", ...args], {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode1 = yield* handle.exitCode;
  assert.strictEqual(exitCode1, 0);
});

/**
 * Creates a one-commit repository whose `origin/main` is its own `HEAD` and which ignores `/.beep/`.
 *
 * **Example** (Build a base repository)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { initializeLaneProofRepository } from "./LaneProofRepository.ts"
 *
 * console.log(Effect.isEffect(initializeLaneProofRepository("/fixture"))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const initializeLaneProofRepository = Effect.fn("LaneProofRepository.initialize")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(path.join(repoRoot, ".gitignore"), "/.beep/\n");
  yield* fs.writeFileString(path.join(repoRoot, "README.md"), "# baseline\n");
  yield* runGit(repoRoot, ["init"]);
  yield* runGit(repoRoot, ["config", "user.email", "lane-proof@example.test"]);
  yield* runGit(repoRoot, ["config", "user.name", "Lane Proof Test"]);
  yield* runGit(repoRoot, ["config", "commit.gpgsign", "false"]);
  yield* runGit(repoRoot, ["add", "."]);
  yield* runGit(repoRoot, ["commit", "-m", "baseline"]);
  yield* runGit(repoRoot, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
});

/**
 * Describes a pre-push lane that runs one bash source in a fixture repository.
 *
 * **Example** (Describe a passing lane)
 *
 * ```ts
 * import { laneProofTestLane } from "./LaneProofRepository.ts"
 *
 * console.log(laneProofTestLane("/fixture")("lint", "preflight", "exit 0").id) // "lint"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const laneProofTestLane =
  (repoRoot: string) =>
  (
    id: string,
    wave: GithubCheckLaneWave,
    source: string,
    useLocalEnv = false,
    env?: Readonly<Record<string, string>>
  ): GithubCheckLaneSpec =>
    GithubCheckLaneSpec.make({
      id,
      tier: "pre-push",
      stage: "repo-quality",
      wave,
      blockedBy: [],
      step: QualityTaskStep.make({
        label: id,
        command: "bash",
        args: ["-c", source],
        cwd: repoRoot,
        ...(P.isUndefined(env) ? {} : { env }),
        useLocalEnv,
      }),
    });
