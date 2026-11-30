import { BlockedHostError } from "@beep/schema";
import { LiteralKitTaggedUnionLiteralError } from "@beep/schema/LiteralKit";
import { MappedLiteralDuplicateError } from "@beep/schema/MappedLiteralKit";
import * as SchemaUtils from "@beep/schema/SchemaUtils";
import {
  CoreError,
  CrossOriginEmbedderPolicyError,
  CrossOriginOpenerPolicyError,
  CrossOriginResourcePolicyError,
  CspError,
  ExpectCtError,
  ForceHttpsRedirectError,
  FrameGuardError,
  NoOpenError,
  NoSniffError,
  PermissionsPolicyError,
  PermittedCrossDomainPoliciesError,
  ReferrerPolicyError,
  XssProtectionError,
} from "@beep/schema/SecureHeaderError";
import { it } from "@beep/test-runner";
import { describe, expect, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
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

  it("compares every secure-header error by message and ignores its opaque cause", () => {
    expectDeclaredEquivalence(
      CspError,
      CspError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      CspError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      CspError.make({ cause: O.none(), message: "different" }),
      "CspError"
    );
    expectDeclaredEquivalence(
      ForceHttpsRedirectError,
      ForceHttpsRedirectError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      ForceHttpsRedirectError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      ForceHttpsRedirectError.make({ cause: O.none(), message: "different" }),
      "ForceHttpsRedirectError"
    );
    expectDeclaredEquivalence(
      XssProtectionError,
      XssProtectionError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      XssProtectionError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      XssProtectionError.make({ cause: O.none(), message: "different" }),
      "XssProtectionError"
    );
    expectDeclaredEquivalence(
      ReferrerPolicyError,
      ReferrerPolicyError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      ReferrerPolicyError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      ReferrerPolicyError.make({ cause: O.none(), message: "different" }),
      "ReferrerPolicyError"
    );
    expectDeclaredEquivalence(
      NoSniffError,
      NoSniffError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      NoSniffError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      NoSniffError.make({ cause: O.none(), message: "different" }),
      "NoSniffError"
    );
    expectDeclaredEquivalence(
      NoOpenError,
      NoOpenError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      NoOpenError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      NoOpenError.make({ cause: O.none(), message: "different" }),
      "NoOpenError"
    );
    expectDeclaredEquivalence(
      FrameGuardError,
      FrameGuardError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      FrameGuardError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      FrameGuardError.make({ cause: O.none(), message: "different" }),
      "FrameGuardError"
    );
    expectDeclaredEquivalence(
      ExpectCtError,
      ExpectCtError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      ExpectCtError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      ExpectCtError.make({ cause: O.none(), message: "different" }),
      "ExpectCtError"
    );
    expectDeclaredEquivalence(
      PermissionsPolicyError,
      PermissionsPolicyError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      PermissionsPolicyError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      PermissionsPolicyError.make({ cause: O.none(), message: "different" }),
      "PermissionsPolicyError"
    );
    expectDeclaredEquivalence(
      CrossOriginOpenerPolicyError,
      CrossOriginOpenerPolicyError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      CrossOriginOpenerPolicyError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      CrossOriginOpenerPolicyError.make({ cause: O.none(), message: "different" }),
      "CrossOriginOpenerPolicyError"
    );
    expectDeclaredEquivalence(
      CrossOriginEmbedderPolicyError,
      CrossOriginEmbedderPolicyError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      CrossOriginEmbedderPolicyError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      CrossOriginEmbedderPolicyError.make({ cause: O.none(), message: "different" }),
      "CrossOriginEmbedderPolicyError"
    );
    expectDeclaredEquivalence(
      CrossOriginResourcePolicyError,
      CrossOriginResourcePolicyError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      CrossOriginResourcePolicyError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      CrossOriginResourcePolicyError.make({ cause: O.none(), message: "different" }),
      "CrossOriginResourcePolicyError"
    );
    expectDeclaredEquivalence(
      PermittedCrossDomainPoliciesError,
      PermittedCrossDomainPoliciesError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      PermittedCrossDomainPoliciesError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      PermittedCrossDomainPoliciesError.make({ cause: O.none(), message: "different" }),
      "PermittedCrossDomainPoliciesError"
    );
    expectDeclaredEquivalence(
      CoreError,
      CoreError.make({ cause: O.some({ side: "left" }), message: "invalid" }),
      CoreError.make({ cause: O.some({ side: "right" }), message: "invalid" }),
      CoreError.make({ cause: O.none(), message: "different" }),
      "CoreError"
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

  it.effect("refuses a Float16 decode in a runtime without Float16Array as a typed schema issue", () => {
    const descriptor = Reflect.getOwnPropertyDescriptor(globalThis, "Float16Array");
    const restore = Effect.sync(() => {
      if (P.isNotUndefined(descriptor)) {
        Reflect.defineProperty(globalThis, "Float16Array", descriptor);
      } else {
        Reflect.deleteProperty(globalThis, "Float16Array");
      }
      vi.resetModules();
    });

    return Effect.gen(function* () {
      Reflect.deleteProperty(globalThis, "Float16Array");
      vi.resetModules();

      const { Float16ArrayFromArray } = yield* Effect.promise(() => import("@beep/schema/Float16Array"));
      const refusal = yield* S.decodeEffect(Float16ArrayFromArray)([0.5, 1.25]).pipe(Effect.flip);

      expect(S.isSchemaError(refusal)).toBe(true);
      expect(refusal.message).toContain("Float16Array is not available in this runtime");
    }).pipe(Effect.ensuring(restore));
  });
});
