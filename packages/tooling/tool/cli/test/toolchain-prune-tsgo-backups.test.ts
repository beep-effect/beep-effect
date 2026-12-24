import { pruneTsgoBackups } from "@beep/repo-cli/commands/Toolchain";
import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";

// The root `prepare` lifecycle runs `beep toolchain prune-tsgo-backups` from the install root,
// so the CLI cases spawn the real bin with the fixture as its working directory.
const runCli = Effect.fn("ToolchainPruneTest.runCli")(function* (cwd: string) {
  const path = yield* Path.Path;
  const entry = yield* path.fromFileUrl(new URL("../src/bin.ts", import.meta.url));
  const handle = yield* ChildProcess.make("bun", [entry, "toolchain", "prune-tsgo-backups"], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = yield* Effect.all(
    [
      handle.exitCode,
      handle.stdout.pipe(Stream.decodeText, Stream.mkString),
      handle.stderr.pipe(Stream.decodeText, Stream.mkString),
    ],
    { concurrency: "unbounded" }
  );
  return { exitCode, stdout, stderr };
}, Effect.scoped);

const decodePrepareManifest = S.decodeEffect(S.fromJsonString(S.Struct({ scripts: S.Struct({ prepare: S.String }) })));

const BACKUP_FIXTURE_FILES = [
  "tsc.original",
  "tsc.original.1",
  "tsc.original.12",
  "tsc.patched",
  "tsc.original.old",
  "tsc",
];

const seedBackupDirectory = Effect.fn("ToolchainPruneTest.seedBackupDirectory")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(directory, { recursive: true });
  yield* Effect.forEach(BACKUP_FIXTURE_FILES, (file) => fs.writeFileString(path.join(directory, file), file), {
    concurrency: 1,
    discard: true,
  });
});

const expectPrunedDirectory = Effect.fn("ToolchainPruneTest.expectPrunedDirectory")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const removed = yield* Effect.forEach(
    ["tsc.original.1", "tsc.original.12", "tsc.original.7", "tsc.patched"],
    (file) => fs.exists(path.join(directory, file)),
    { concurrency: 1 }
  );
  expect(removed).toEqual([false, false, false, false]);
  const kept = ["tsc.original", "tsc.original.old", "tsc"];
  const contents = yield* Effect.forEach(kept, (file) => fs.readFileString(path.join(directory, file)), {
    concurrency: 1,
  });
  expect(contents).toEqual(kept);
});

it.layer(NodeServices.layer, { timeout: "60 seconds" })("beep toolchain prune-tsgo-backups", (it) => {
  it.effect("keeps compiler originals and unrelated files while removing only rotations and patched leftovers", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "tsgo-prune-fixture-" });
      const directories = [
        path.join(root, "node_modules", "@typescript", "native", "lib"),
        path.join(root, "node_modules", "@typescript", "typescript-linux-x64", "lib"),
        path.join(root, "node_modules", "@tsrs", "linux-x64"),
      ];
      yield* Effect.forEach(directories, seedBackupDirectory, { concurrency: 1, discard: true });
      // A 3 MiB rotation proves the reclaimed size is reported in rounded MB.
      yield* fs.writeFile(path.join(directories[0] ?? root, "tsc.original.7"), new Uint8Array(3 * 1024 * 1024));
      yield* pruneTsgoBackups(root);
      // CI runners also route effect-vitest lifecycle events through the test console.
      const reported = yield* Effect.map(
        TestConsole.logLines,
        A.filter((line) => P.isString(line) && Str.startsWith("[prune-tsgo-backups]")(line))
      );
      expect(reported).toEqual(["[prune-tsgo-backups] reclaimed ~3 MB of stale binary backups"]);
      yield* Effect.forEach(directories, expectPrunedDirectory, { concurrency: 1, discard: true });
      const rerun = yield* runCli(root);
      expect(rerun).toEqual({
        exitCode: 0,
        stdout: "[prune-tsgo-backups] reclaimed ~0 MB of stale binary backups\n",
        stderr: "",
      });
    })
  );

  it.effect("does nothing before install and warns without blocking install on an invalid package directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "tsgo-prune-noop-" });
      const fresh = yield* runCli(root);
      expect(fresh).toEqual({ exitCode: 0, stdout: "", stderr: "" });
      yield* fs.makeDirectory(path.join(root, "node_modules"));
      yield* fs.writeFileString(path.join(root, "node_modules", "@typescript"), "not a directory");
      const failed = yield* runCli(root);
      expect(failed.exitCode).toBe(0);
      expect(failed.stdout).toBe("");
      expect(failed.stderr).toMatch(/^\[prune-tsgo-backups\] skipped: .+\n$/u);
    })
  );

  it.effect("still patches after a failing prune, and never patches after a failing unpatch", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const manifestPath = yield* path.fromFileUrl(new URL("../../../../../package.json", import.meta.url));
      const { scripts } = yield* fs.readFileString(manifestPath).pipe(Effect.flatMap(decodePrepareManifest));
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "prepare-lifecycle-" });
      const stub = (name: string, body: string) => {
        const file = path.join(root, name);
        return Effect.andThen(
          fs.writeFileString(file, `#!/bin/sh\necho "${name} $*" >> "${root}/calls"\n${body}\n`),
          fs.chmod(file, 0o755)
        );
      };
      const prepare = Effect.fnUntraced(function* (unpatchExit: number) {
        yield* fs.writeFileString(path.join(root, "calls"), "");
        yield* stub("bun", "exit 1");
        yield* stub("effect-tsgo", `[ "$1" != unpatch ] || exit ${unpatchExit}`);
        const handle = yield* ChildProcess.make("sh", ["-c", scripts.prepare], {
          cwd: root,
          env: { PATH: `${root}:/usr/bin:/bin` },
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        });
        const exitCode = yield* handle.exitCode;
        return { calls: yield* fs.readFileString(path.join(root, "calls")), exitCode };
      }, Effect.scoped);
      const unpatch = "effect-tsgo unpatch --tsrs\n";
      const afterFailedPrune = yield* prepare(0);
      expect(afterFailedPrune).toEqual({
        exitCode: 0,
        calls: `${unpatch}bun run beep toolchain prune-tsgo-backups\neffect-tsgo patch --tsrs\n`,
      });
      const afterFailedUnpatch = yield* prepare(1);
      expect(afterFailedUnpatch).toEqual({ exitCode: 1, calls: unpatch });
    })
  );
});
