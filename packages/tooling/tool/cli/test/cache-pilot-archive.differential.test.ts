import * as NodeBuffer from "node:buffer";
import * as NodeZlib from "node:zlib";
import { inspectCacheSignedPilotArchive } from "@beep/repo-cli/test/Cache";
import { NodeCrypto } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { Header } from "tar";

const path = "packages/foundation/modeling/identity/.turbo/turbo-lint.log";

const makeTar = (text = "safe task output\n", fields: ConstructorParameters<typeof Header>[0] = {}) => {
  const body = NodeBuffer.Buffer.from(text);
  const bytes = NodeBuffer.Buffer.alloc(512 + Math.ceil(body.length / 512) * 512 + 1024);
  new Header({ path, type: "File", size: body.length, mode: 0o644, ...fields }).encode(bytes);
  body.copy(bytes, 512);
  return bytes;
};

const acceptedByTarHeader = (bytes: Uint8Array): Result.Result<number, string> => {
  if (bytes.byteLength < 1536) return Result.fail("framing");
  let header: Header;
  try {
    header = new Header(NodeBuffer.Buffer.from(bytes.subarray(0, 512)));
  } catch {
    return Result.fail("header");
  }
  const size = header.size ?? -1;
  const regularLog =
    header.cksumValid === true &&
    header.nullBlock === false &&
    header.needPax === false &&
    header.type === "File" &&
    header.path === path &&
    (header.linkpath === undefined || header.linkpath === "") &&
    Number.isInteger(size) &&
    size >= 0 &&
    size <= 64 * 1024;
  if (!regularLog) return Result.fail("log");
  const framed = 512 + Math.ceil(size / 512) * 512 + 1024;
  if (bytes.byteLength !== framed || bytes.subarray(512 + size).some((byte) => byte !== 0))
    return Result.fail("padding");
  return Result.succeed(size);
};

const withChecksumBroken = () => {
  const bytes = makeTar();
  bytes[0] = 0;
  return bytes;
};
const withPaddingByte = () => {
  const bytes = makeTar();
  bytes[600] = 1;
  return bytes;
};
const withBase256Size = () => {
  const bytes = makeTar();
  bytes[124] = 0x81;
  return bytes;
};

const archives: ReadonlyArray<readonly [string, Uint8Array]> = [
  ["the sole task log", makeTar()],
  ["an empty task log", makeTar("")],
  ["a log filling whole blocks", makeTar(Str.repeat(1024)("x"))],
  ["a log at the size bound", makeTar(Str.repeat(64 * 1024)("y"))],
  ["a relative escape", makeTar("safe", { path: "../outside" })],
  ["an absolute path", makeTar("safe", { path: "/absolute" })],
  ["a symlink", makeTar("safe", { type: "SymbolicLink", linkpath: "/outside" })],
  ["a hard link", makeTar("safe", { type: "Link", linkpath: path })],
  ["a pax header", makeTar("safe", { type: "ExtendedHeader" })],
  ["a size past the bound", makeTar("safe", { size: 65537 })],
  ["a broken checksum", withChecksumBroken()],
  ["only zero blocks", NodeBuffer.Buffer.alloc(2048)],
  ["nonzero padding", withPaddingByte()],
  ["two archives", NodeBuffer.Buffer.concat([makeTar(), makeTar()])],
  ["a trailing block", NodeBuffer.Buffer.concat([makeTar(), NodeBuffer.Buffer.alloc(512)])],
  ["a cut archive", makeTar().subarray(0, 1024)],
  ["a base-256 size", withBase256Size()],
];

it.layer(NodeCrypto.layer, { timeout: "30 seconds" })("signed pilot archive differential against tar", (it) => {
  it.effect.each(archives)(
    "accepts %s exactly when tar's Header does",
    Effect.fnUntraced(function* ([, tar]) {
      const expected = acceptedByTarHeader(tar);
      const actual = yield* inspectCacheSignedPilotArchive(NodeZlib.zstdCompressSync(tar), []).pipe(Effect.result);
      expect(Result.isSuccess(actual)).toBe(Result.isSuccess(expected));
      if (Result.isSuccess(actual) && Result.isSuccess(expected))
        expect(actual.success.logBytes).toBe(expected.success);
    })
  );
});
