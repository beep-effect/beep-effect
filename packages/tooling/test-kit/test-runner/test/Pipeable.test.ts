import { errnoError, nodeErrno } from "@beep/test-runner/internal/errno";
import { assertKnownFaultKeys, wrapFaulty } from "@beep/test-runner/internal/faults";
import { runNode } from "@beep/test-runner/internal/ports";
import { applyRoot } from "@beep/test-runner/internal/seed";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import { denied, thrown } from "./helpers.ts";

describe("memfs pipeable helpers", () => {
  it("preserves errno metadata and descriptions in both call forms", () => {
    for (const description of [undefined, "ENOENT", "custom description"]) {
      const direct = errnoError("readFile", "/missing", "ENOENT", description);
      const piped = pipe("readFile", errnoError("/missing", "ENOENT", description));
      assert.deepStrictEqual(piped.reason, direct.reason);
    }
    for (const path of [undefined, "/missing"]) {
      const direct = nodeErrno("ENOENT", "open", path);
      const piped = pipe("ENOENT", nodeErrno("open", path));
      assert.strictEqual(piped.message, direct.message);
      assert.strictEqual(piped.code, direct.code);
      assert.strictEqual(piped.errno, direct.errno);
      assert.strictEqual(piped.path, direct.path);
    }
    assert.deepStrictEqual(pipe("readFile", denied("/missing")).reason, denied("readFile", "/missing").reason);
  });

  it("preserves root normalization and validation in both call forms", () => {
    const seed = { "a.txt": "a" };
    for (const root of [undefined, "/work/./repo", "relative"]) {
      assert.deepStrictEqual(pipe(seed, applyRoot(root)), applyRoot(seed, root));
    }
  });

  it.effect("checks fault keys in both call forms", () =>
    Effect.gen(function* () {
      const port = { read: () => "original" };
      const faults = { read: () => "fault" };
      pipe(faults, assertKnownFaultKeys(port, "port"));
      assert.strictEqual(
        thrown(() => pipe({ missing: () => undefined }, assertKnownFaultKeys(port, "port"))).message,
        thrown(() => assertKnownFaultKeys({ missing: () => undefined }, port, "port")).message
      );
    })
  );

  it.effect("preserves filesystem faults and synchronous error translation", () =>
    Effect.gen(function* () {
      const { fileSystem } = yield* MemoryFileSystem.makeHandle({ "/a.txt": "a" });
      const faulty = pipe(fileSystem, wrapFaulty({ readFile: () => Effect.fail(denied("readFile", "/a.txt")) }));
      assert.strictEqual((yield* Effect.flip(faulty.readFile("/a.txt"))).reason._tag, "PermissionDenied");
      assert.strictEqual(
        pipe(
          Effect.succeed(42),
          runNode(() => ({ syscall: "read", path: "/a.txt" }))
        ),
        42
      );
    })
  );
});
