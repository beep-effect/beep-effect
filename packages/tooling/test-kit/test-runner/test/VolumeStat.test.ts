import { nodeErrno } from "@beep/test-runner/internal/errno";
import { MemoryFileSystem, MemoryFileSystemVolumeStat } from "@beep/test-runner/MemoryFileSystem";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

const seeded = MemoryFileSystem.makeHandle({
  "/d/f.txt": MemoryFileSystem.file("abc", { mtime: 1_000 }),
  "/d/link": MemoryFileSystem.symlink("/d/f.txt"),
  "/d/wide": MemoryFileSystem.symlink("/d/é.txt"),
  "/d/empty": MemoryFileSystem.directory(),
});

describe("volume.lstat", () => {
  it.effect("is literal: a link reports symlink, never its target", () =>
    Effect.gen(function* () {
      const { volume } = yield* seeded;
      assert.deepStrictEqual(
        volume.lstat("/d/f.txt"),
        MemoryFileSystemVolumeStat.make({ kind: "file", mtimeMs: 1_000, size: 3 })
      );
      assert.strictEqual(volume.lstat("/d/link")?.kind, "symlink");
      assert.isFalse(volume.isDirectory("/d/link"));
      assert.strictEqual(volume.readLink("/d/link"), "/d/f.txt");
      assert.isUndefined(volume.readLink("/d/f.txt"));
      assert.strictEqual(volume.lstat("/d/link")?.size, "/d/f.txt".length);
      assert.strictEqual(volume.lstat("/d/empty")?.kind, "directory");
    })
  );

  it.effect("a symlink's size is its target's UTF-8 byte length, not its character count", () =>
    Effect.gen(function* () {
      const { volume } = yield* seeded;
      assert.strictEqual("/d/é.txt".length, 8);
      assert.strictEqual(volume.lstat("/d/wide")?.size, 9);
    })
  );

  it.effect("the root is a directory of size 0", () =>
    Effect.gen(function* () {
      const { volume } = yield* seeded;
      const root = volume.lstat("/");
      assert.strictEqual(root?.kind, "directory");
      assert.strictEqual(root?.size, 0);
    })
  );

  it.effect("absence is undefined", () =>
    Effect.gen(function* () {
      const { volume } = yield* seeded;
      assert.isUndefined(volume.lstat("/nope"));
    })
  );
});

describe("nodeErrno", () => {
  it("builds a node-shaped error", () => {
    const e = nodeErrno("EACCES", "open", "/secret.ts");
    assert.instanceOf(e, Error);
    assert.strictEqual(e.code, "EACCES");
    assert.strictEqual(e.syscall, "open");
    assert.strictEqual(e.path, "/secret.ts");
    assert.strictEqual(e.message, "EACCES: permission denied, open '/secret.ts'");
  });

  it("an unmapped code keeps node's format with the description 'error'", () => {
    const e = nodeErrno("EXDEV", "rename", "/a");
    assert.strictEqual(e.message, "EXDEV: error, rename '/a'");
    assert.strictEqual(e.code, "EXDEV");
  });

  it("a descriptor-based syscall carries no path, like node's read EISDIR", () => {
    const e = nodeErrno("EISDIR", "read", undefined);
    assert.strictEqual(e.message, "EISDIR: illegal operation on a directory, read");
    assert.isFalse("path" in e);
  });
});
