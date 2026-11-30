import { restorationArchiveTesting } from "@beep/repo-cli/commands/Corpus/internal/Restoration";
import { assert, describe, it } from "@effect/vitest";
import * as S from "effect/Schema";

const Chunks = S.Array(S.Uint8Array.check(S.isMaxLength(256))).check(S.isMaxLength(8));

describe("restoration streaming digest before and after effect/encoding/Hex", () => {
  it.prop("the streamed digest equals the native hex digest it replaced", [Chunks], ([chunks]) => {
    const hasher = restorationArchiveTesting.createStreamingSha256();
    const reference = new Bun.CryptoHasher("sha256");
    for (const chunk of chunks) {
      hasher.update(chunk);
      reference.update(chunk);
    }
    assert.strictEqual(hasher.digestHex(), reference.digest("hex"));
  });
});
