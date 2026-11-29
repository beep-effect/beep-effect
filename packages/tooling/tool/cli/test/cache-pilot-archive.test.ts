import * as NodeBuffer from "node:buffer";
import * as NodeZlib from "node:zlib";
import { inspectCacheSignedPilotArchive } from "@beep/repo-cli/test/Cache";
import { NodeCrypto } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Tar from "effect/encoding/Tar";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const path = "packages/foundation/modeling/identity/.turbo/turbo-lint.log";
const encodeTar = (entry: Tar.Entry) =>
  Stream.make(entry).pipe(Stream.pipeThroughChannel(Tar.encode()), Stream.mkUint8Array);
const makeTar = (text = "safe task output\n", options: Tar.EntryOptions = {}) =>
  encodeTar(Tar.file(path, text, { mode: 0o644, ...options }));
const inspect = (tar: Uint8Array) => inspectCacheSignedPilotArchive(NodeZlib.zstdCompressSync(tar), []);
const resealHeaderChecksum = (tar: Uint8Array): Uint8Array => {
  tar.fill(0x20, 148, 156);
  const sum = tar.subarray(0, 512).reduce((total, byte) => total + byte, 0);
  tar.set(new TextEncoder().encode(`${Str.padStart(6, "0")(sum.toString(8))}\0 `), 148);
  return tar;
};

it.layer(NodeCrypto.layer, { timeout: "30 seconds" })("bounded signed pilot archive", (it) => {
  it.effect("inspects the sole task log without extraction", () =>
    Effect.gen(function* () {
      const tar = yield* makeTar();
      const result = yield* inspect(tar);
      expect(result.path).toBe(path);
      expect(result.logBytes).toBe(17);
      expect(result.decodedBytes).toBe(2048);
      expect(result.logSha256).toHaveLength(64);
    })
  );
  it.effect("rejects archive type, path, size and checksum substitutions", () =>
    Effect.gen(function* () {
      const invalidChecksum = yield* makeTar();
      invalidChecksum[0] = 0;
      for (const bytes of [
        yield* encodeTar(Tar.file("../outside", "safe")),
        yield* encodeTar(Tar.file("/absolute", "safe")),
        yield* encodeTar(Tar.symlink(path, "/outside")),
        yield* encodeTar(Tar.hardlink(path, path)),
        yield* makeTar("safe", { pax: { comment: "extended" } }),
        yield* makeTar(Str.repeat(65537)("x")),
        invalidChecksum,
        NodeBuffer.Buffer.alloc(2048),
      ])
        (yield* inspect(bytes).pipe(Effect.result)).pipe(Result.isFailure, assertTrue);
    })
  );
  it.effect("rejects hidden padding, trailing entries and incomplete framing", () =>
    Effect.gen(function* () {
      const nonzeroPadding = yield* makeTar();
      nonzeroPadding[600] = 1;
      const valid = yield* makeTar();
      for (const bytes of [
        nonzeroPadding,
        NodeBuffer.Buffer.concat([valid, valid]),
        NodeBuffer.Buffer.concat([valid, NodeBuffer.Buffer.alloc(512)]),
        valid.subarray(0, 1024),
        NodeBuffer.Buffer.alloc(256 * 1024),
      ])
        (yield* inspect(bytes).pipe(Effect.result)).pipe(Result.isFailure, assertTrue);
      (yield* inspectCacheSignedPilotArchive(NodeBuffer.Buffer.from("invalid"), []).pipe(Effect.result)).pipe(
        Result.isFailure,
        assertTrue
      );
    })
  );
  it.effect("rejects empty or oversized compressed inputs before decompression", () =>
    Effect.gen(function* () {
      for (const archive of [NodeBuffer.Buffer.alloc(0), NodeBuffer.Buffer.alloc(1024 * 1024 + 1)]) {
        const failure = yield* inspectCacheSignedPilotArchive(archive, []).pipe(Effect.flip);
        expect(failure.message).toBe("Signed pilot archive exceeds its compressed bound.");
      }
    })
  );
  it.effect("reports malformed base-256 header numbers as typed failures", () =>
    Effect.gen(function* () {
      const intact = yield* makeTar();
      const resealed = yield* inspect(resealHeaderChecksum(intact.slice())).pipe(Effect.result);
      expect(Result.isSuccess(resealed)).toBe(true);
      const bytes = yield* makeTar();
      bytes[124] = 0x81;
      const failure = yield* inspect(resealHeaderChecksum(bytes)).pipe(Effect.flip);
      expect(failure.message).toBe("Signed pilot archive header is invalid.");
    })
  );
  it.effect("rejects credentials in both task text and header metadata", () =>
    Effect.gen(function* () {
      const secret = Redacted.make("synthetic-archive-credential");
      const secretText = Redacted.value(secret);
      for (const bytes of [yield* makeTar(secretText), yield* makeTar("safe", { uname: secretText })])
        (yield* inspectCacheSignedPilotArchive(NodeZlib.zstdCompressSync(bytes), [secret]).pipe(Effect.result)).pipe(
          Result.isFailure,
          assertTrue
        );
    })
  );
});
