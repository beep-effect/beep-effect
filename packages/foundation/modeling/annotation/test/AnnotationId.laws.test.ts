import { AnnotationId, AnnotationTargets, RunEntityId } from "@beep/annotation";
import { it } from "@beep/test-runner";
import { OccurrenceId } from "@beep/text/Occurrence";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const ascending = A.map(["1", "2", "3", "4", "5", "6"], (digit) =>
  OccurrenceId.make(`sha256:${Str.repeat(64)(digit)}`)
);
const decode = S.decodeUnknownEffect(AnnotationTargets);
const encode = S.encodeEffect(AnnotationTargets);

describe("@beep/annotation annotation ids", () => {
  it.effect("L2-2 a target set is written ascending and once, whatever the order it was read in", () =>
    Effect.gen(function* () {
      const targets = yield* decode([...A.reverse(ascending), ...ascending]);
      expect(HashSet.size(targets)).toBe(6);
      const encoded = yield* encode(targets);
      expect(encoded).toStrictEqual(ascending);
    })
  );

  it.effect("L2-2 an annotation without a target is refused", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(decode([]));
      expect(S.isSchemaError(refused)).toBe(true);
    })
  );

  it("L2-2 both ids are prefixed SHA-256 digests", () => {
    const digest = `sha256:${Str.repeat(64)("a")}`;
    expect(S.is(AnnotationId)(digest)).toBe(true);
    expect(S.is(AnnotationId)("8a816f6d")).toBe(false);
    expect(S.is(RunEntityId)(digest)).toBe(true);
    expect(S.is(RunEntityId)("8a816f6d")).toBe(false);
  });
});
