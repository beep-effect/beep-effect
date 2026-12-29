import { bindingOf } from "@beep/identity/Registry";
import { it, TestContextUnavailable, TestHang } from "@beep/test-runner/Vitest";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as S from "effect/Schema";

it("carries the registry-bound vitest identities on the runner", () => {
  const annotated = [
    ["TestContextUnavailable", S.resolveAnnotations(TestContextUnavailable)],
    ["TestContextUnavailable.method", S.resolveAnnotationsKey(TestContextUnavailable.fields.method)],
    ["TestHang", S.resolveAnnotations(TestHang)],
    ["TestHang.lastLogLine", S.resolveAnnotationsKey(TestHang.fields.lastLogLine)],
    ["TestHang.testName", S.resolveAnnotationsKey(TestHang.fields.testName)],
    ["TestHang.timeoutMillis", S.resolveAnnotationsKey(TestHang.fields.timeoutMillis)],
  ] as const;
  expect(
    A.map(annotated, ([, annotations]) => ({
      identifier: annotations?.identifier,
      iri: annotations?.iri,
      curie: annotations?.curie,
    }))
  ).toStrictEqual(
    A.map(annotated, ([local]) => {
      const code = `@beep/test-runner/Vitest/${local}`;
      const term = O.getOrThrow(bindingOf(code));
      return { identifier: code, iri: term.iri, curie: `${term.namespace}:${term.local}` };
    })
  );
});
