import { RegistryProjection, ReleaseVersion } from "@beep/identity/Term";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as S from "effect/Schema";

const isRelease = S.is(ReleaseVersion);

describe("identity registry parity with @beep/schema", () => {
  it("accepts only core major.minor.patch release versions", () => {
    for (const version of ["0.0.0", "1.0.0", "10.20.30"]) {
      assert.isTrue(isRelease(version), version);
    }
    for (const version of ["01.0.0", "1.0", "1.0.0-beta", "1.0.0+sha", "", "v1.0.0"]) {
      assert.isFalse(isRelease(version), version);
    }
  });

  it("the S.Literals domains of identity equal a LiteralKit of the same members", () => {
    for (const [domain, foreign] of [[RegistryProjection, ["@beep/schema", "test-runner", ""]]] as const) {
      const Kit = LiteralKit(domain.literals);
      assert.deepStrictEqual(Kit.literals, domain.literals);
      for (const candidate of A.appendAll<string, string>(domain.literals, foreign)) {
        assert.strictEqual(S.is(Kit)(candidate), S.is(domain)(candidate), candidate);
      }
    }
  });
});
