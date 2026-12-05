import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import { it } from "@beep/test-runner";
import { throwInTest } from "@beep/test-throw";
import { FileSystem, Path } from "@beep/utils";
import { AppendFileSyncOptions, RmSyncOptions } from "@beep/utils/FileSystem";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect, vi } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as PlatformFileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Option from "effect/Option";
import * as P from "effect/Predicate";
import * as Stream from "effect/Stream";

const NFS: typeof import("node:fs") = NodeModule.createRequire(import.meta.url)("node:fs");

const makeTempDir = Effect.fn("FileSystemTest.makeTempDir")(function* () {
  const crypto = yield* SecureRandom.SecureRandom;
  const uuid = yield* crypto.uuidV4();
  const dir = Path.join(NodeOS.tmpdir(), `beep-fs-${uuid}`);
  return yield* Effect.acquireRelease(
    Effect.sync(() => {
      NFS.mkdirSync(dir, { recursive: true });
      return dir;
    }),
    (directory) => Effect.sync(() => NFS.rmSync(directory, { recursive: true, force: true }))
  );
});

it.layer(NodePath.layer)("FileSystem watch wrapper", (it) =>
  it.effect(
    "makeWaitForFile ignores other basenames and supports both call forms",
    Effect.fnUntraced(function* () {
      const directory = "/watched";
      const event: PlatformFileSystem.WatchEvent = { _tag: "Create", path: "/watched/target.txt" };
      const fs = PlatformFileSystem.makeNoop({
        watch: (path) => {
          expect(path).toBe(directory);
          return Stream.fromIterable([
            { _tag: "Update", path: "/watched/other.txt" },
            event,
            { _tag: "Remove", path: "/watched/target.txt" },
          ] satisfies ReadonlyArray<PlatformFileSystem.WatchEvent>);
        },
      });
      const waitForFile = yield* FileSystem.makeWaitForFile.pipe(
        Effect.provideService(PlatformFileSystem.FileSystem, fs)
      );

      const waitForFile1 = yield* waitForFile(directory, "target.txt");
      assertSome(waitForFile1, event);
      const pipe2 = yield* pipe(directory, waitForFile("target.txt"));
      assertSome(pipe2, event);
      const waitForFile3 = yield* waitForFile(directory, "missing.txt");
      assertNone(waitForFile3);
    })
  )
);

it.layer(NodeCrypto.layer, { timeout: "5 seconds" })("FileSystem sync wrappers", (it) => {
  it.effect(
    "appendFileSync appends to a file, creating it",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const file = Path.join(dir, "log.txt");
      yield* FileSystem.appendFileSync(file, "a");
      yield* FileSystem.appendFileSync(file, "b");
      yield* pipe(file, FileSystem.appendFileSync("c", AppendFileSyncOptions.make({ flag: "a" })));
      expect(NFS.readFileSync(file, "utf8")).toBe("abc");
    })
  );

  it.effect(
    "existsSync reports presence without a failure channel",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const file = Path.join(dir, "present.txt");
      yield* FileSystem.appendFileSync(file, "x");
      const existsSync4 = yield* FileSystem.existsSync(file);
      expect(existsSync4).toBe(true);
      const existsSync5 = yield* FileSystem.existsSync(Path.join(dir, "absent.txt"));
      expect(existsSync5).toBe(false);
    })
  );

  it.effect(
    "statSync returns a File.Info with branded bigint size",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const file = Path.join(dir, "data.txt");
      yield* FileSystem.appendFileSync(file, "hello");
      const fileInfo = yield* FileSystem.statSync(file);
      expect(fileInfo.type).toBe("File");
      expect(typeof fileInfo.size).toBe("bigint");
      expect(fileInfo.size).toBe(5n);
      assertSome(fileInfo.nlink, 1n);
      fileInfo.ino.pipe(Option.isSome, assertTrue);
      assertTrue(P.isBigInt(fileInfo.dev));
      assertTrue(fileInfo.mtime.pipe(Option.isSome));

      const dirInfo = yield* FileSystem.statSync(dir);
      expect(dirInfo.type).toBe("Directory");
    })
  );

  it.effect(
    "readdirSync lists names, and Dirent entries with { withFileTypes: true }",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      yield* FileSystem.appendFileSync(Path.join(dir, "file.txt"), "x");
      NFS.mkdirSync(Path.join(dir, "sub"));

      const names = yield* FileSystem.readdirSync(dir);
      expect([...names].sort()).toEqual(["file.txt", "sub"]);

      const entries = yield* FileSystem.readdirSync(dir, { withFileTypes: true });
      const subEntry = A.findFirst(entries, (entry) => entry.name === "sub");
      pipe(
        subEntry,
        Option.exists((entry) => entry.isDirectory()),
        assertTrue
      );
    })
  );

  it.effect(
    "renameSync moves a path",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const from = Path.join(dir, "old.txt");
      const to = Path.join(dir, "new.txt");
      yield* FileSystem.appendFileSync(from, "x");
      yield* FileSystem.renameSync(from, to);
      const existsSync6 = yield* FileSystem.existsSync(from);
      expect(existsSync6).toBe(false);
      const existsSync7 = yield* FileSystem.existsSync(to);
      expect(existsSync7).toBe(true);

      const movedAgain = Path.join(dir, "again.txt");
      yield* pipe(to, FileSystem.renameSync(movedAgain));
      const existsSync8 = yield* FileSystem.existsSync(to);
      expect(existsSync8).toBe(false);
      const existsSync9 = yield* FileSystem.existsSync(movedAgain);
      expect(existsSync9).toBe(true);
    })
  );

  it.effect(
    "rmSync removes a populated directory with { recursive, force }",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const target = Path.join(dir, "tree");
      NFS.mkdirSync(target);
      yield* FileSystem.appendFileSync(Path.join(target, "leaf.txt"), "x");
      yield* FileSystem.rmSync(target, RmSyncOptions.make({ recursive: true, force: true }));
      const existsSync10 = yield* FileSystem.existsSync(target);
      expect(existsSync10).toBe(false);
    })
  );

  it.effect(
    "writes bytes and distinguishes a relative link from its target",
    Effect.fnUntraced(function* () {
      const dir = yield* Effect.acquireRelease(
        FileSystem.mkdtempSync(Path.join(NodeOS.tmpdir(), "beep-sync-fs-")),
        (dir) => FileSystem.rmSync(dir, RmSyncOptions.make({ recursive: true, force: true })).pipe(Effect.orDie)
      );
      const file = Path.join(dir, "nested", "data");
      const link = Path.join(dir, "relative");
      const bytes = Uint8Array.of(0, 127, 255);

      yield* FileSystem.mkdirSync(Path.dirname(file), true);
      yield* FileSystem.writeFileSync(file, bytes);
      yield* FileSystem.symlinkSync(link, "nested/data");

      expect((yield* FileSystem.lstatSync(link)).type).toBe("SymbolicLink");
      expect((yield* FileSystem.statSync(link)).type).toBe("File");
      const target = yield* FileSystem.readlinkSync(link);
      const realLink = yield* FileSystem.realpathSync(link);
      const realFile = yield* FileSystem.realpathSync(file);
      const read = yield* FileSystem.readFileSync(link);
      expect(target).toBe("nested/data");
      expect(realLink).toBe(realFile);
      expect(Uint8Array.from(read)).toEqual(bytes);

      yield* FileSystem.rmSync(file);
      expect((yield* FileSystem.lstatSync(link)).type).toBe("SymbolicLink");
      const missing = yield* Effect.flip(FileSystem.readFileSync(link));
      expect(missing.reason._tag).toBe("NotFound");
      expect(missing.reason.cause).toMatchObject({ code: "ENOENT" });
    })
  );

  it.effect(
    "maps ENOENT to a PlatformError whose reason is NotFound",
    Effect.fnUntraced(function* () {
      const crypto = yield* SecureRandom.SecureRandom;
      const uuid = yield* crypto.uuidV4();
      const error = yield* Effect.flip(FileSystem.statSync(Path.join(NodeOS.tmpdir(), `beep-missing-${uuid}`)));
      expect(error.reason._tag).toBe("NotFound");
      expect(error.reason.module).toBe("FileSystem");
      expect(error.reason.method).toBe("statSync");
    })
  );

  it.effect(
    "statSync classifies socket metadata from the Node backend",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const stats = NFS.statSync(dir);
      const directory = vi.spyOn(stats, "isDirectory").mockReturnValue(false);
      const socket = vi.spyOn(stats, "isSocket").mockReturnValue(true);
      const stat = vi.spyOn(NFS, "statSync").mockReturnValue(stats);
      try {
        expect((yield* FileSystem.statSync("socket")).type).toBe("Socket");
      } finally {
        stat.mockRestore();
        socket.mockRestore();
        directory.mockRestore();
      }
    })
  );

  it.effect(
    "maps failures without an errno code to Unknown and preserves their cause",
    Effect.fnUntraced(function* () {
      const cause = new Error("File-system backend unavailable");
      const stat = vi.spyOn(NFS, "statSync").mockImplementation(() => throwInTest(cause));
      try {
        const error = yield* Effect.flip(FileSystem.statSync("unavailable.txt"));
        expect(error.reason._tag).toBe("Unknown");
        expect(error.reason.method).toBe("statSync");
        expect(error.reason.cause).toBe(cause);
      } finally {
        stat.mockRestore();
      }
    })
  );
});
