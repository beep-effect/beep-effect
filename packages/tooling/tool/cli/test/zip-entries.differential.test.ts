import { readZipEntries, ZipInflateLimit } from "@beep/repo-cli/test/SharedInternals";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { unzipSync, zipSync } from "fflate";
import type { Zippable } from "fflate";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const archives: ReadonlyArray<readonly [string, Zippable]> = [
  ["deflated entries", { "record.json": bytes('{"job":"Labs"}'), "logs/test.log": bytes(Str.repeat(4096)("log ")) }],
  [
    "stored and deflated entries side by side",
    {
      "a.json": [bytes('{"a":1}'), { level: 0 }],
      "b.json": [bytes(Str.repeat(2048)("{}")), { level: 9 }],
      "nested/dir/c.onnx": bytes(Str.repeat(10_000)("x")),
    },
  ],
  ["an empty file and a directory", { "empty.json": new Uint8Array(), "dir/": {}, "dir/inside.json": bytes("[]") }],
  ["a non-ASCII path", { "données/é.json": bytes('"é"'), "plain.json": bytes("1") }],
  ["an oversized entry", { "small.json": bytes("{}"), "large.json": bytes(Str.repeat(5000)(" ")) }],
];

const keep = (path: string): boolean => Str.endsWith(".json")(path) || Str.endsWith(".onnx")(path);
const maxKeptEntryBytes = 4096;

const readWithFflate = (zip: Uint8Array): Record<string, Uint8Array> =>
  unzipSync(zip, { filter: (file) => keep(file.name) && file.originalSize <= maxKeptEntryBytes });

describe("readZipEntries differential against fflate", () => {
  it.effect.each(archives)(
    "keeps the entries fflate's filtered unzipSync extracts from %s",
    Effect.fnUntraced(function* ([, files]) {
      const zip = zipSync(files);
      const read = yield* readZipEntries(zip, { keep, maxKeptEntryBytes, maxTotalBytes: 1_000_000 });
      const kept = R.fromEntries(
        A.flatMap(read, (entry) => (entry.content === undefined ? [] : [[entry.path, entry.content] as const]))
      );
      expect(kept).toStrictEqual(R.filter(readWithFflate(zip), (_, path) => !Str.endsWith("/")(path)));
      const sizes = R.fromEntries(A.map(read, (entry) => [entry.path, entry.size] as const));
      expect(sizes).toStrictEqual(R.map(unzipSync(zip), (content) => content.length));
    })
  );

  it.effect(
    "stops keeping content once the kept total would pass its budget, and still sizes every entry",
    Effect.fnUntraced(function* () {
      const zip = zipSync({ "a.json": bytes(Str.repeat(300)("a")), "b.json": bytes(Str.repeat(300)("b")) });
      const read = yield* readZipEntries(zip, {
        keep,
        maxKeptEntryBytes,
        maxKeptTotalBytes: 500,
        maxTotalBytes: 1_000_000,
      });
      expect(A.map(read, (entry) => [entry.path, entry.size, entry.content !== undefined] as const)).toStrictEqual([
        ["a.json", 300, true],
        ["b.json", 300, false],
      ]);
    })
  );

  it.effect(
    "fails once the archive inflates past the total budget",
    Effect.fnUntraced(function* () {
      const zip = zipSync({ "bomb.json": new Uint8Array(1_000_000) });
      const failure = yield* Effect.flip(readZipEntries(zip, { keep, maxKeptEntryBytes, maxTotalBytes: 100_000 }));
      expect(failure).toStrictEqual(ZipInflateLimit.make({ maxTotalBytes: 100_000 }));
    })
  );
});
