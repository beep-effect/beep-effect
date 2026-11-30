import { assert, describe, it } from "@effect/vitest";
import * as Hex from "effect/encoding/Hex";
import * as S from "effect/Schema";

const Key = S.Uint8Array.check(S.isMaxLength(128));

describe("telemetry HMAC hex before and after effect/encoding/Hex", () => {
  it.prop("Hex.encode of the native HMAC digest equals the hex digest it replaced", [Key, S.String], ([key, value]) => {
    const before = new Bun.CryptoHasher("sha256", key).update(value).digest("hex");
    const after = Hex.encode(new Bun.CryptoHasher("sha256", key).update(value).digest());
    assert.strictEqual(after, before);
  });
});
