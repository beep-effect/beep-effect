import { ImportBinding } from "@beep/lint-rules/oxlint";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { JsonReportError, jsonReportParser } from "./codec.ts";
import { OxlintReport } from "./oxlint-harness.ts";

const isJsonReportError = S.is(JsonReportError);

const ImportBindingArbitrary = Arbitrary.schema(ImportBinding);
const OxlintReportArbitrary = Arbitrary.schema(OxlintReport);

const decodeImportBinding = S.decodeUnknownEffect(ImportBinding);
const encodeImportBinding = S.encodeEffect(ImportBinding);
const decodeOxlintReport = S.decodeUnknownEffect(OxlintReport);
const encodeOxlintReport = S.encodeEffect(OxlintReport);

describe("crispened schema parity", () => {
  it.effect.prop(
    "round-trips schema-derived import bindings",
    [ImportBindingArbitrary],
    Effect.fnUntraced(function* ([binding]) {
      const encodedImportBinding = yield* encodeImportBinding(binding);
      const decodedImportBinding = yield* decodeImportBinding(encodedImportBinding);
      expect(decodedImportBinding).toEqual(binding);
      expect(
        ImportBinding.match(binding, {
          named: ({ local }) => local,
          namespace: ({ local }) => local,
          default: ({ local }) => local,
        })
      ).toBe(binding.local);
    }),
    { arbitrary: fcRuns(50) }
  );

  it.effect.prop(
    "round-trips oxlint reports with integer source coordinates",
    [OxlintReportArbitrary],
    Effect.fnUntraced(function* ([report]) {
      const encodedOxlintReport = yield* encodeOxlintReport(report);
      const decodedOxlintReport = yield* decodeOxlintReport(encodedOxlintReport);
      expect(decodedOxlintReport).toEqual(report);
      for (const diagnostic of report.diagnostics ?? []) {
        for (const label of diagnostic.labels ?? []) {
          if (label.span?.line !== undefined) {
            expect(Number.isInteger(label.span.line)).toBe(true);
            expect(label.span.line).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }),
    { arbitrary: fcRuns(50) }
  );
});

describe("subprocess report failures", () => {
  for (const stdout of ["not JSON", '{"diagnostics":"invalid"}']) {
    it.effect(`rejects malformed oxlint output: ${stdout}`, () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(jsonReportParser(OxlintReport)(stdout));
        error.pipe(isJsonReportError, assertTrue);
        expect(error.stdout).toBe(stdout);
        expect(error.cause).toBeDefined();
      })
    );
  }
  it.effect(`accepts an empty valid oxlint report`, () =>
    Effect.gen(function* () {
      const value = yield* jsonReportParser(OxlintReport)("{}");
      expect(value).toEqual({});
    })
  );
});

it.effect("bounds malformed report stdout context", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(jsonReportParser(OxlintReport)(Str.repeat(5000)("x")));
    expect(error.stdout).toBe(Str.repeat(4096)("x"));
    error.pipe(isJsonReportError, assertTrue);
    expect(error.cause).toBeDefined();
  })
);
