import { jsonParse, jsonStringifyPretty } from "@beep/repo-utils/JsonUtils";
import { guardLiteralArg, insertEndOfOptions, isOptionLike } from "@beep/repo-utils/ProcessArgs";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("ProcessArgs", () => {
  it("neutralizes option-like data behind an end-of-options marker", () => {
    expect(isOptionLike("--privileged")).toBe(true);
    expect(isOptionLike("graph")).toBe(false);
    expect(isOptionLike("")).toBe(false);
    expect(insertEndOfOptions([], ["-rf"])).toStrictEqual(["--", "-rf"]);
    expect(insertEndOfOptions(["restart"], [])).toStrictEqual(["restart"]);
    expect(insertEndOfOptions(["restart", "--"], ["name"])).toStrictEqual(["restart", "--", "name"]);
    expect(insertEndOfOptions(["restart"], ["name"])).toStrictEqual(["restart", "--", "name"]);
  });

  it.effect(
    "guards literal arguments and rejects option-like data",
    Effect.fnUntraced(function* () {
      const rejected = yield* guardLiteralArg("--privileged").pipe(Effect.flip);

      const guardLiteralArg1 = yield* guardLiteralArg("graph");
      expect(guardLiteralArg1).toBe("graph");
      expect(rejected._tag).toBe("OptionInjectionError");
    })
  );
});

describe("JsonUtils", () => {
  it.effect(
    "pretty-prints and parses json",
    Effect.fnUntraced(function* () {
      const pretty = yield* jsonStringifyPretty({ ok: true });
      const malformed = yield* jsonParse("{").pipe(
        Effect.match({ onFailure: (error) => error._tag, onSuccess: () => "Parsed" })
      );

      expect(pretty).toContain("\n");
      const jsonParse3 = yield* jsonParse(pretty);
      expect(jsonParse3).toStrictEqual({ ok: true });
      expect(malformed).toBe("DomainError");
    })
  );
});
