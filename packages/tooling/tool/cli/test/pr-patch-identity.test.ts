import { finalCheckPatchIdentityDigest } from "@beep/repo-cli/commands/Pr/internal/PatchIdentity";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const encodeText = (text: string): Uint8Array => new TextEncoder().encode(text);

const digestOf = (...chunks: ReadonlyArray<Uint8Array>) => finalCheckPatchIdentityDigest(Stream.fromIterable(chunks));

const hunkDiff = (blob: string, hunk: string, body: string) =>
  `diff --git a/f b/f\nindex ${blob}..${blob} 100644\n--- a/f\n+++ b/f\n${hunk}\n${body}`;

describe("finalCheckPatchIdentityDigest", () => {
  it.effect("matches the same edit under different headers and hunk line numbers", () =>
    Effect.gen(function* () {
      const atReceipt = yield* digestOf(encodeText(hunkDiff("1111", "@@ -1,2 +1,2 @@ ctx", " keep\n-old\n+new\n")));
      const atFinal = yield* digestOf(encodeText(hunkDiff("2222", "@@ -9,2 +9,2 @@ other", " keep\n-old\n+new\n")));
      expect(atFinal).toBe(atReceipt);
    })
  );

  it.effect("keeps whitespace and carriage returns in content lines", () =>
    Effect.gen(function* () {
      const plain = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b\n")));
      const trailingSpace = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b \n")));
      const crlf = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b\r\n")));
      expect(trailingSpace).not.toBe(plain);
      expect(crlf).not.toBe(plain);
      expect(crlf).not.toBe(trailingSpace);
    })
  );

  it.effect("keeps binary patch bytes after the marker", () =>
    Effect.gen(function* () {
      const binary = (delta: string) =>
        encodeText(`diff --git a/f b/f\nindex 1..2 100644\nGIT binary patch\n${delta}\n\nliteral 0\nHcmV?d00001\n`);
      const digestOf4 = yield* digestOf(binary("delta 14\nabc"));
      const argument = expect(digestOf4).not;
      const digestOf1 = yield* digestOf(binary("delta 14\nabd"));
      argument.toBe(digestOf1);
    })
  );

  it.effect("does not depend on where the stream splits its chunks", () =>
    Effect.gen(function* () {
      const bytes = encodeText(hunkDiff("1", "@@ -1 +1 @@ \u00e9t\u00e9", "-caf\u00e9\n+na\u00efve \u2713\n"));
      const whole = yield* digestOf(bytes);
      const splits = A.range(1, bytes.length - 1);
      const pieces = yield* Effect.forEach(splits, (at) => digestOf(bytes.subarray(0, at), bytes.subarray(at)), {
        concurrency: 1,
      });
      expect(A.dedupe(pieces)).toEqual([whole]);
    })
  );

  it.effect("tells apart content bytes that are not valid UTF-8", () =>
    Effect.gen(function* () {
      const latin1 = (byte: number) =>
        Uint8Array.from([...encodeText(hunkDiff("1", "@@ -1 +1 @@", "-caf\n+caf")), byte, NEWLINE]);
      const acute = yield* digestOf(latin1(0xe9));
      const grave = yield* digestOf(latin1(0xe8));
      expect(grave).not.toBe(acute);
    })
  );

  it.effect("streams a long line split across many chunks the same as whole", () =>
    Effect.gen(function* () {
      const long = Str.repeat(50_000)("ab");
      const bytes = encodeText(hunkDiff("1", "@@ -1 +1 @@", `-${long}\n+${long}c\n`));
      const whole = yield* digestOf(bytes);
      const chunked = yield* digestOf(
        ...A.map(A.range(0, Math.ceil(bytes.length / 7) - 1), (at) => bytes.subarray(at * 7, at * 7 + 7))
      );
      expect(chunked).toBe(whole);
      const digestOf5 = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", `-${long}\n+${long}d\n`)));
      expect(digestOf5).not.toBe(whole);
    })
  );

  it.effect("keeps a header-shaped line once the hunk body has started", () =>
    Effect.gen(function* () {
      const withHeaderShape = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n--- b\n")));
      const without = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n")));
      expect(withHeaderShape).not.toBe(without);
    })
  );
});

const NEWLINE = 0x0a;
