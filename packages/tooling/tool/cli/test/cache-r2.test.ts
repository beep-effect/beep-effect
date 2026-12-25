import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git, NotARepositoryError, WorktreeEntry } from "@beep/git/Git";
import { CacheR2FleetRequest, CacheRuntimeProcess, cacheR2Command, runCacheR2Fleet } from "@beep/repo-cli/test/Cache";
import { currentHostPlatform } from "@beep/utils/HostProcess";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const canonical = "https://github.com/beep-effect/beep-effect.git";

const gitIn = Effect.fnUntraced(function* (cwd: string, ...args: ReadonlyArray<string>) {
  const result = yield* CacheRuntimeProcess.runCapturedStreams({
    command: "git",
    args: ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", ...args],
    cwd,
  });
  expect(result.exitCode).toBe(0);
});

const fleetFixture = Effect.fnUntraced(function* (exitCode: number) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fs.makeTempDirectoryScoped({ prefix: "cache-r2-fleet-" });
  const parent = yield* fs.realPath(temporary);
  const main = path.join(parent, "beep-effect-main");
  const fork = path.join(parent, "beep-effect-fork");
  for (const clone of [main, fork]) {
    yield* fs.makeDirectory(clone, { recursive: true });
    yield* gitIn(clone, "init", "--quiet", "--template=");
    yield* gitIn(clone, "commit", "--quiet", "--allow-empty", "-m", "init");
  }
  yield* gitIn(main, "remote", "add", "origin", canonical);
  yield* gitIn(fork, "remote", "add", "origin", "https://github.com/someone/beep-effect.git");
  const lane = path.join(parent, "lanes", "lane-a");
  yield* gitIn(main, "worktree", "add", "--quiet", lane, "-b", "lane-a");
  const policy = path.join(main, "packages/tooling/library/repo-cli-kit/src/cli/TurboCache.ts");
  yield* fs.makeDirectory(path.dirname(policy), { recursive: true });
  yield* fs.writeFileString(policy, 'const mode = "local:rw,remote:r"; // BEEP_TURBO_TRUSTED_WRITER\n');
  const calls = path.join(parent, "calls.txt");
  const workstation = path.join(parent, "workstation.sh");
  yield* fs.writeFileString(workstation, `#!/bin/sh\necho "$@" >> "${calls}"\nexit ${exitCode}\n`);
  yield* fs.chmod(workstation, 0o700);
  return { fs, path, parent, main, lane, calls, workstation };
});

describe.skipIf(currentHostPlatform !== "linux")("R2 fleet enrollment", () => {
  it.layer(NodeTestLayer, { timeout: "60 seconds" })("fleet", (it) => {
    it.effect("plans canonical clones and their worktrees without changing them", () =>
      Effect.gen(function* () {
        const f = yield* fleetFixture(0);
        const output = f.path.join(f.parent, "state", "fleet.json");
        const result = yield* runCacheR2Fleet(
          CacheR2FleetRequest.make({
            roots: [f.parent],
            apply: false,
            output: O.some(output),
            workstation: f.workstation,
          })
        );
        expect(A.map(result.receipt.checkouts, (row) => [row.checkout, row.mode, row.status])).toEqual([
          [f.main, "local:rw,remote:rw", "planned"],
          [f.lane, "local:rw,remote:r", "legacy-use-beep-turbo"],
        ]);
        expect(result.lines).toEqual(["legacy-use-beep-turbo: 1", "planned: 1", "Read-write capable: 1"]);
        expect(result.blocked).toBe(false);
        const called = yield* f.fs.exists(f.calls);
        expect(called).toBe(false);
        const info = yield* f.fs.stat(output);
        expect(info.mode & 0o777).toBe(0o600);
        const written = yield* f.fs.readFileString(output);
        expect(written).toContain('"applied": false');
      })
    );

    it.effect("enrolls supported checkouts through workstation.sh and reports blocks", () =>
      Effect.gen(function* () {
        const enrolled = yield* fleetFixture(0);
        const applied = yield* runCacheR2Fleet(
          CacheR2FleetRequest.make({
            roots: [enrolled.main],
            apply: true,
            output: O.none(),
            workstation: enrolled.workstation,
          })
        );
        expect(A.map(applied.receipt.checkouts, (row) => [row.status, row.exit_code])).toEqual([
          ["enrolled", 0],
          ["legacy-use-beep-turbo", undefined],
        ]);
        const calls = yield* enrolled.fs.readFileString(enrolled.calls);
        expect(Str.trim(calls)).toBe(`enable ${enrolled.main} local:rw,remote:rw`);
        const blocked = yield* fleetFixture(3);
        const refused = yield* runCacheR2Fleet(
          CacheR2FleetRequest.make({
            roots: [blocked.main],
            apply: true,
            output: O.none(),
            workstation: blocked.workstation,
          })
        );
        expect(refused.blocked).toBe(true);
        expect(A.map(refused.receipt.checkouts, (row) => row.status)).toEqual(["blocked", "legacy-use-beep-turbo"]);
      })
    );
  });
});

const runR2 = Command.runWith(cacheR2Command, { version: "0.0.0" });
const consoleLines = Effect.map(TestConsole.logLines, flow(A.filter(P.isString), A.join("\n")));

// Git reads of the fleet: the orphan clone's origin read fails, the local clone has no origin,
// and the canonical clone lists itself as its one worktree.
const fleetGit = (clones: { readonly main: string; readonly orphan: string }) =>
  Git.makeTest({
    remoteUrl: (cwd) =>
      cwd === clones.orphan
        ? Effect.fail(NotARepositoryError.make({ cwd }))
        : Effect.succeed(cwd === clones.main ? O.some(canonical) : O.none()),
    worktreeList: () =>
      Effect.succeed([WorktreeEntry.make({ path: clones.main, detached: false, bare: false, prunable: false })]),
    revParse: () => Effect.succeed(Str.repeat(40)("a")),
  });

describe("R2 command surface", () => {
  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, Git.layerTest()), { timeout: "60 seconds" })(
    "commands",
    (it) => {
      it.effect("lists fleet as its only subcommand", () =>
        Effect.gen(function* () {
          yield* runR2([]);
          const listed = yield* consoleLines;
          expect(listed).toBe("cache r2 commands: fleet");
        })
      );

      it.effect("reports a fleet run that cannot write its receipt", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const parent = yield* fs.makeTempDirectoryScoped({ prefix: "cache-r2-receipt-" });
          const dangling = path.join(parent, "dangling");
          yield* fs.symlink(path.join(parent, "gone", "state"), dangling);
          const before = yield* consoleLines;
          const refused = yield* runR2(["fleet", "--output", path.join(dangling, "fleet.json"), parent]).pipe(
            Effect.exit
          );
          refused.pipe(Exit.isFailure, assertTrue);
          const reported = yield* TestConsole.errorLines;
          expect(A.filter(reported, P.isString)).toEqual([expect.stringContaining("Fleet enrollment failed.")]);
          const after = yield* consoleLines;
          expect(after).toBe(before);
        })
      );

      it.effect("plans and enrolls fleet checkouts, failing when one is blocked", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporary = yield* fs.makeTempDirectoryScoped({ prefix: "cache-r2-fleet-cli-" });
          const parent = yield* fs.realPath(temporary);
          const main = path.join(parent, "beep-effect-main");
          const orphan = path.join(parent, "beep-effect-orphan");
          const local = path.join(parent, "beep-effect-local");
          for (const clone of [main, orphan, local])
            yield* fs.makeDirectory(path.join(clone, ".git"), { recursive: true });
          const policy = path.join(main, "packages/tooling/library/repo-cli-kit/src/cli/TurboCache.ts");
          yield* fs.makeDirectory(path.dirname(policy), { recursive: true });
          yield* fs.writeFileString(policy, 'const mode = "local:rw,remote:r"; // BEEP_TURBO_TRUSTED_WRITER\n');
          const workstation = path.join(process.cwd(), "packages/tooling/infra/turbo-cache/r2-pilot/workstation.sh");
          const spawner = ScriptedSpawner.make((command) =>
            command === workstation ? ScriptedSpawner.notFound(workstation) : { exit: 0 }
          );
          const git = fleetGit({ main, orphan });
          const missing = path.join(parent, "missing");
          yield* runR2(["fleet", parent, missing]).pipe(Effect.provideService(Git, git), provideSpawner(spawner));
          const planned = yield* consoleLines;
          expect(planned).toContain("planned: 1");
          const applied = yield* runR2(["fleet", "--apply", parent, missing]).pipe(
            Effect.provideService(Git, git),
            provideSpawner(spawner),
            Effect.exit
          );
          applied.pipe(Exit.isFailure, assertTrue);
          const enrolled = yield* consoleLines;
          expect(enrolled).toContain("blocked: 1");
          expect(enrolled).toContain("Read-write capable: 1");
          expect(A.map(spawner.spawns, (spawn) => [spawn.command, ...spawn.args])).toEqual([
            [workstation, "enable", main, "local:rw,remote:rw"],
          ]);
        })
      );
    }
  );
});
