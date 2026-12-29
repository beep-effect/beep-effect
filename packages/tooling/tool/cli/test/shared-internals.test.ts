import { Git, GitCommandError } from "@beep/git/Git";
import { collectBaseRangeChangedFiles, collectDirtyWorktreeFiles } from "@beep/repo-cli/test/SharedInternals";
import { it } from "@beep/test-runner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

it.layer(Layer.merge(BunCrypto.layer, Path.layer), { timeout: "10 seconds" })((it) => {
  describe("ChangedFiles kit error fold", { concurrent: false }, () => {
    // A `GitCommandError` without an exit code is a spawn that never ran git.
    const spawnFailure = GitCommandError.make({
      kind: "failed",
      args: ["diff"],
      cwd: "/repo",
      stderr: "",
      detail: "spawn ENOENT",
    });
    const withUnspawnableDiffs = Effect.provideService(
      Git,
      Git.makeTest({
        changedFiles: () => Effect.fail(spawnFailure),
        unstagedChanges: () => Effect.fail(spawnFailure),
        stagedChanges: () => Effect.succeed(["packages\\a\\src\\index.ts", " "]),
        untrackedFiles: () => Effect.succeed(A.empty()),
      })
    );

    it.effect("reports an unspawnable base-range diff with the capture's failed-to-run wording", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          collectBaseRangeChangedFiles("/repo", {
            base: "origin/main",
            head: "HEAD",
            diffFilter: "ACMR",
            pathspecs: [],
          })
        );
        expect(error.message).toBe(
          "git diff --name-only -z --no-relative --diff-filter=ACMR origin/main...HEAD failed to run."
        );
      }).pipe(withUnspawnableDiffs)
    );

    it.effect("reports a base-range diff that git refuses with its exit code and trimmed output", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          collectBaseRangeChangedFiles("/repo", { base: "origin/gone", head: "HEAD", pathspecs: [] })
        );
        expect(error.message).toBe(
          "git diff --name-only -z --no-relative origin/gone...HEAD failed with exit code 128: fatal: no merge base"
        );
      }).pipe(
        Effect.provideService(
          Git,
          Git.makeTest({
            changedFiles: () =>
              Effect.fail(
                GitCommandError.make({
                  kind: "failed",
                  args: ["diff"],
                  cwd: "/repo",
                  exitCode: 128,
                  stderr: "fatal: no merge base\n",
                })
              ),
          })
        )
      )
    );

    it.effect("fails a strict dirty scan on an unspawnable probe and degrades a tolerant one", () =>
      Effect.gen(function* () {
        const strict = yield* Effect.flip(
          collectDirtyWorktreeFiles("/repo", { pathspecs: [], onProbeFailure: "fail" })
        );
        expect(strict.message).toBe(
          'Unable to resolve dirty worktree files via "git diff --name-only -z --no-relative HEAD".'
        );
        const tolerant = yield* collectDirtyWorktreeFiles("/repo", { pathspecs: [], onProbeFailure: "ignore" });
        expect(tolerant).toStrictEqual(["packages/a/src/index.ts"]);
      }).pipe(withUnspawnableDiffs)
    );
  });
});
