import { assert, describe, it } from "@effect/vitest";
import * as Base64 from "effect/encoding/Base64";
import * as S from "effect/Schema";

const AsciiText = S.String.check(S.isPattern(/^[ -~]*$/));

describe("CSP nonce encoding before and after effect/encoding/Base64", () => {
  it.prop("Base64.encode of a UUID equals the btoa nonce it replaced", [S.String.check(S.isUUID(4))], ([uuid]) => {
    assert.strictEqual(Base64.encode(uuid), btoa(uuid));
  });

  it.prop("Base64.encode equals btoa on every printable ASCII string", [AsciiText], ([text]) => {
    assert.strictEqual(Base64.encode(text), btoa(text));
  });
});
