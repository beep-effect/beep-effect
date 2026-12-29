import { BlockedHostError } from "@beep/schema";
import { LiteralKitTaggedUnionLiteralError } from "@beep/schema/LiteralKit";
import { MappedLiteralDuplicateError } from "@beep/schema/MappedLiteralKit";
import * as SchemaUtils from "@beep/schema/SchemaUtils";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const expectDeclaredEquivalence = <Schema extends S.Top>(
  schema: Schema,
  first: Schema["Type"],
  second: Schema["Type"],
  different: Schema["Type"],
  caseName: string
): void => {
  const same = S.toEquivalence(schema);

  expect(same(first, second), `${caseName}: equivalent declared fields`).toBe(true);
  expect(same(first, different), `${caseName}: different declared fields`).toBe(false);
};

const capture = (evaluate: () => unknown): unknown =>
  Result.match(Result.try(evaluate), {
    onFailure: identity,
    onSuccess: identity,
  });

describe("@beep/schema tagged-error declared equivalence", { concurrent: false }, () => {
  it("compares LiteralKit and MappedLiteralKit errors by declared fields", () => {
    expectDeclaredEquivalence(
      LiteralKitTaggedUnionLiteralError,
      LiteralKitTaggedUnionLiteralError.make({ literal: BigInt(1) }),
      LiteralKitTaggedUnionLiteralError.make({ literal: BigInt(1) }),
      LiteralKitTaggedUnionLiteralError.make({ literal: BigInt(2) }),
      "LiteralKitTaggedUnionLiteralError"
    );
    expectDeclaredEquivalence(
      MappedLiteralDuplicateError,
      MappedLiteralDuplicateError.make({ firstIndex: 0, literal: "200", secondIndex: 1, side: "to" }),
      MappedLiteralDuplicateError.make({ firstIndex: 0, literal: "200", secondIndex: 1, side: "to" }),
      MappedLiteralDuplicateError.make({ firstIndex: 0, literal: "200", secondIndex: 2, side: "to" }),
      "MappedLiteralDuplicateError"
    );
  });

  it("excludes opaque causes from blocked-host diagnostic identity", () => {
    expectDeclaredEquivalence(
      BlockedHostError,
      BlockedHostError.make({
        cause: O.some({ side: "left" }),
        host: "127.0.0.1",
        message: "Blocked host",
        url: O.none(),
      }),
      BlockedHostError.make({
        cause: O.some({ side: "right" }),
        host: "127.0.0.1",
        message: "Blocked host",
        url: O.none(),
      }),
      BlockedHostError.make({
        cause: O.none(),
        host: "169.254.169.254",
        message: "Blocked host",
        url: O.none(),
      }),
      "BlockedHostError"
    );
  });

  it("compares the private withStatics invariant error by declared fields", () => {
    const trigger = (key: string, value: string): unknown => {
      const schema = S.Struct({});
      Reflect.defineProperty(schema, key, { configurable: false, value });
      return SchemaUtils.withStatics(() => ({ [key]: `${value}-different` }))(schema);
    };
    const first = capture(() => trigger("locked", "before"));
    const second = capture(() => trigger("locked", "before"));
    const different = capture(() => trigger("other", "before"));
    const schema = P.isObject(first) ? Reflect.get(first, "constructor") : first;

    expect(S.isSchema(schema)).toBe(true);
    if (S.isSchema(schema)) {
      const same = S.toEquivalence(schema);
      expect(same(first, second)).toBe(true);
      expect(same(first, different)).toBe(false);
    }
  });
});
