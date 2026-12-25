import { fcRuns } from "@beep/fc-runs";
import { it } from "@beep/test-runner";
import { PathInput } from "@beep/utils/Struct";
import { describe, expect } from "@effect/vitest";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const encode = <C extends S.Codec<unknown, unknown>>(schema: C, value: C["Type"]): C["Encoded"] =>
  Result.getOrThrow(S.encodeResult(schema)(value));

const decode = <C extends S.Codec<unknown, unknown>>(schema: C, value: C["Encoded"]): C["Type"] =>
  Result.getOrThrow(S.decodeUnknownResult(schema)(value));

const expectRoundTrip = <C extends S.Codec<unknown, unknown>>(schema: C, value: C["Type"]): void => {
  const decoded = decode(schema, encode(schema, value));

  expect(S.toEquivalence(schema)(decoded, value)).toBe(true);
};

describe("@beep/utils schema parity", () => {
  it("preserves representative encoded path shapes", () => {
    expect(encode(PathInput, "profile.name")).toBe("profile.name");
    expect(encode(PathInput, ["profile", "name"])).toEqual(["profile", "name"]);
  });

  it.prop(
    "round-trips PathInput",
    { value: PathInput },
    ({ value }) => {
      expectRoundTrip(PathInput, value);
    },
    { arbitrary: fcRuns(50) }
  );
});
