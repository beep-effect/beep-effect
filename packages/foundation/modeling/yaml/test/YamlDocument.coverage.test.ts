import { StringifyFailure } from "@beep/yaml/internal/stringifier";
import { YamlParseError, YamlStringifyError } from "@beep/yaml/Yaml";
import { YamlDocument } from "@beep/yaml/YamlDocument";
import { YamlScalar } from "@beep/yaml/YamlNode";
import { assert, describe, it } from "@effect/vitest";
import { assertExitFailure } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const scalarFailure = YamlScalar.make({
  value: {
    toString() {
      throw StringifyFailure.new("Circular reference detected");
    },
  },
  style: "plain",
  offset: 0,
  length: 1,
});
const cyclic = YamlDocument.make({ contents: scalarFailure, errors: [], warnings: [], directives: [] });
describe("document uncovered contracts", () => {
  it.effect("stream fatal diagnostics aggregate from directives and documents", () =>
    Effect.gen(function* () {
      const documents = yield* YamlDocument.parseAll("---\na: 1\n---\nb: 2\n");
      assert.deepStrictEqual(
        A.map(documents, (doc) => doc.toValue()),
        [{ a: 1 }, { b: 2 }]
      );
      const tagStream = "%TAG !e! tag:example.com,2020:\n---\na: !e!foo x\n---\nb: !e!foo y\n";
      const localTags = yield* Effect.flip(YamlDocument.parseAll(tagStream));
      assert.instanceOf(localTags, YamlParseError);
      assert.strictEqual(localTags.input, tagStream);
      assert.deepStrictEqual(
        A.map(localTags.diagnostics, (d) => d.code),
        ["UnresolvedTag"]
      );
      const explicitEnd = "%TAG !e! tag:example.com,2000:\n---\n!e!foo bar\n...\n---\n!e!foo baz\n";
      const error = yield* Effect.flip(YamlDocument.parseAll(explicitEnd));
      assert.instanceOf(error, YamlParseError);
      assert.strictEqual(error.input, explicitEnd);
      assert.deepStrictEqual(
        A.map(error.diagnostics, (d) => [d.code, d.offset]),
        [["UnresolvedTag", 54]]
      );
      for (const input of ["a: 1\n%YAML 1.2\n---\nb: 2", "---\n*missing"]) {
        const error = yield* Effect.flip(YamlDocument.parseAll(input));
        assert.strictEqual(error.input, input);
        assert.isAbove(error.diagnostics.length, 0);
      }
    })
  );
  it.effect("scalar conversion failures become typed document and codec failures", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(cyclic.stringify());
      assert.instanceOf(error, YamlStringifyError);
      assert.deepStrictEqual(
        A.map(error.diagnostics, (d) => d.code),
        ["CircularReference"]
      );
      assert.include((yield* Effect.flip(S.encodeEffect(YamlDocument.schema())(cyclic))).message, "Circular");
    })
  );
  it.effect("unexpected scalar getter defects propagate without becoming stringify errors", () =>
    Effect.gen(function* () {
      const defect = YamlStringifyError.make({ diagnostics: [], value: "getter" });
      const scalar = YamlScalar.make({ value: "x", style: "plain", offset: 0, length: 1 });
      const node = Object.defineProperty(scalar, "value", {
        get: () => {
          throw defect;
        },
      });
      const doc = YamlDocument.make({ contents: node, errors: [], warnings: [], directives: [] });
      const exit = yield* Effect.exit(doc.stringify());
      assertExitFailure(exit, Cause.die(defect));
    })
  );
});
