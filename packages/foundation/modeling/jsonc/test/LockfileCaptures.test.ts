import { JsoncFingerprint } from "@beep/jsonc/JsoncFingerprint";
import { assert, describe, layer } from "@effect/vitest";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as R from "effect/Record";
import * as Str from "effect/String";
import captures from "./lockfile-captures/digests.json" with { type: "json" };

const corpus = import.meta.glob<string>("./lockfile-captures/**/*.fixture", {
  query: "?raw",
  import: "default",
  eager: true,
});
const unsuffixedCaptures = R.keys(
  import.meta.glob<string>("./lockfile-captures/**/{bun.lock,package-lock.json,pnpm-lock.yaml,yarn.lock}", {
    query: "?raw",
    import: "default",
    eager: true,
  })
);
const capturePath = (logicalPath: string) => `./lockfile-captures/${logicalPath}.fixture`;

const WebCryptoSha256 = Layer.mergeAll(Digest.layerWebCrypto, SecureRandom.layerWebCrypto);

describe("historical lockfile documents", () => {
  layer(WebCryptoSha256)((it) => {
    it.effect("preserves every captured document verbatim behind a non-installable filename", () =>
      Effect.gen(function* () {
        assert.strictEqual(captures.length, 38);
        assert.deepStrictEqual(unsuffixedCaptures, []);
        for (const { logicalPath, sha256 } of captures) {
          const path = capturePath(logicalPath);
          assert.isTrue(R.has(corpus, path), logicalPath);
          const utf8Sha256 = yield* JsoncFingerprint.hashText(corpus[path] ?? "");
          assert.strictEqual(utf8Sha256, sha256, logicalPath);
        }
      })
    );

    it.effect("enumerates the stored corpus so a new capture cannot escape the byte-preservation guard", () =>
      Effect.sync(() => {
        assert.deepStrictEqual(
          A.sort(
            A.map(captures, ({ logicalPath }) => capturePath(logicalPath)),
            Str.Order
          ),
          A.sort(R.keys(corpus), Str.Order)
        );
      })
    );
  });
});
