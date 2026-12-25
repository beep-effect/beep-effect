import { TsMorphDiagnostic } from "@beep/repo-utils/TSMorph/index";
import {
  byNormalizedDiagnosticAscending,
  flattenDiagnosticMessageText,
  normalizeDiagnosticCategory,
  readSignature,
} from "@beep/repo-utils/TSMorph/TSMorph.shared";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { DiagnosticCategory, Project } from "ts-morph";

const decodeDiagnostics = S.decodeEffect(S.Array(TsMorphDiagnostic));

const diagnosticAt = (startLine: number, startColumn: number, code: number) => ({
  category: "error" as const,
  code,
  message: "Cannot find name 'User'.",
  source: null,
  startLine,
  startColumn,
  endLine: startLine,
  endColumn: startColumn,
});

describe("TSMorph.shared", () => {
  describe("readSignature", () => {
    it("strips multiline decorator spans before reading the declaration signature", () => {
      const project = new Project({
        compilerOptions: {
          experimentalDecorators: true,
        },
        useInMemoryFileSystem: true,
      });
      const sourceFile = project.createSourceFile(
        "decorated.ts",
        `@trace()
@config({
  nested: {
    enabled: true,
  },
})
export class DecoratedThing {}`
      );
      const declaration = sourceFile.getClassOrThrow("DecoratedThing");

      expect(readSignature(declaration)).toBe("export class DecoratedThing {}");
    });
  });

  describe("diagnostics", () => {
    it("names every TypeScript diagnostic category", () => {
      const categories = [
        DiagnosticCategory.Error,
        DiagnosticCategory.Warning,
        DiagnosticCategory.Suggestion,
        DiagnosticCategory.Message,
      ];

      expect(A.map(categories, normalizeDiagnosticCategory)).toEqual(["error", "warning", "suggestion", "message"]);
    });

    it("joins a nested message chain into one line per message", () => {
      const project = new Project({ compilerOptions: { noLib: true, strict: true }, useInMemoryFileSystem: true });
      const sourceFile = project.createSourceFile(
        "mismatch.ts",
        `declare const source: { inner: { count: number } };
export const target: { inner: { count: string } } = source;`
      );
      const messages = A.map(sourceFile.getPreEmitDiagnostics(), (diagnostic) =>
        flattenDiagnosticMessageText(diagnostic.getMessageText())
      );

      expect(messages).toContain(
        A.join(
          [
            "Type '{ inner: { count: number; }; }' is not assignable to type '{ inner: { count: string; }; }'.",
            "The types of 'inner.count' are incompatible between these types.",
            "Type 'number' is not assignable to type 'string'.",
          ],
          "\n"
        )
      );
    });

    it.effect(
      "sorts by line, then column, then code",
      Effect.fnUntraced(function* () {
        const diagnostics = yield* decodeDiagnostics([
          diagnosticAt(2, 1, 1),
          diagnosticAt(1, 5, 1),
          diagnosticAt(1, 2, 9),
          diagnosticAt(1, 2, 3),
        ]);
        const sorted = A.sort(diagnostics, byNormalizedDiagnosticAscending);

        expect(A.map(sorted, ({ code, startColumn, startLine }) => [startLine, startColumn, code])).toEqual([
          [1, 2, 3],
          [1, 2, 9],
          [1, 5, 1],
          [2, 1, 1],
        ]);
      })
    );
  });
});
