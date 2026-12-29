import { AnswerRow, VerdictRow } from "@beep/law-practice-domain";
import { PracticeKgEpistemicStatus } from "@beep/law-practice-domain/values";
import { RecordVerdictInput } from "@beep/law-practice-use-cases/ReviewQueue";
import {
  ApplicationLookupParams,
  BudgetParams,
  CorpusGetDocumentTool,
  CorpusSearchTextTool,
  CorrespondentLookupParams,
  DocketFamilyParams,
  EmailSearchParams,
  EmailSearchTool,
  FindParams,
  GetDocumentParams,
  KgApplicationLookupTool,
  KgClientsTool,
  KgCorrespondentLookupTool,
  KgDocketFamilyTool,
  KgFindTool,
  KgMatterLookupTool,
  KgProvenanceTool,
  MatterLookupParams,
  PracticeKgDocumentToolRow,
  PracticeKgEmailToolRow,
  PracticeKgFamilyToolRow,
  PracticeKgGraphToolRow,
  PracticeKgToolkit,
  PracticeKgToolResult,
  ProvenanceParams,
  ReviewHub,
  SearchTextParams,
} from "@beep/law-practice-use-cases/server";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type * as Tool from "effect/ai/Tool";

const declaredSchemas: ReadonlyArray<readonly [Tool.Any, S.Top, S.Top]> = [
  [KgClientsTool, BudgetParams, PracticeKgToolResult],
  [KgDocketFamilyTool, DocketFamilyParams, PracticeKgToolResult],
  [KgApplicationLookupTool, ApplicationLookupParams, PracticeKgToolResult],
  [KgFindTool, FindParams, PracticeKgToolResult],
  [CorpusSearchTextTool, SearchTextParams, PracticeKgToolResult],
  [CorpusGetDocumentTool, GetDocumentParams, PracticeKgToolResult],
  [EmailSearchTool, EmailSearchParams, PracticeKgToolResult],
  [KgMatterLookupTool, MatterLookupParams, PracticeKgToolResult],
  [KgCorrespondentLookupTool, CorrespondentLookupParams, PracticeKgToolResult],
  [KgProvenanceTool, ProvenanceParams, PracticeKgToolResult],
  [ReviewHub.OpenItemsTool, ReviewHub.OpenItemsRequest, ReviewHub.OpenItems],
  [ReviewHub.RecordVerdictTool, RecordVerdictInput, VerdictRow],
  [ReviewHub.LockBatchTool, ReviewHub.LockBatchRequest, VerdictRow],
  [ReviewHub.RecordAnswerTool, ReviewHub.RecordAnswerRequest, AnswerRow],
];

const assertArbitraryValueDecodesToSelf = Effect.fn("SchemaParityTest.assertArbitraryValueDecodesToSelf")(function* <
  Schema extends S.Codec<unknown>,
>(schema: Schema, value: Schema["Type"]) {
  const decode = S.decodeUnknownEffect(schema);
  const equivalent = S.toEquivalence(schema);
  const isValue = S.is(schema);
  const decoded = yield* decode(value);
  assertTrue(isValue(value) && equivalent(decoded, value));
});

describe("@beep/law-practice-use-cases schema parity", () => {
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgDocumentToolRow)",
    [Arbitrary.schema(PracticeKgDocumentToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgDocumentToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgEmailToolRow)",
    [Arbitrary.schema(PracticeKgEmailToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgEmailToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgFamilyToolRow)",
    [Arbitrary.schema(PracticeKgFamilyToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgFamilyToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips schema-derived values through their source schemas (PracticeKgGraphToolRow)",
    [Arbitrary.schema(PracticeKgGraphToolRow)],
    ([value]) => assertArbitraryValueDecodesToSelf(PracticeKgGraphToolRow, value),
    { arbitrary: fcRuns(10) }
  );
  it.effect.prop(
    "round-trips every generated PracticeKgEpistemicStatus through its encoding",
    [Arbitrary.schema(PracticeKgEpistemicStatus)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(PracticeKgEpistemicStatus)(value);
        const decoded = yield* S.decodeEffect(PracticeKgEpistemicStatus)(encoded);
        expect(decoded).toBe(value);
      }),
    { arbitrary: fcRuns(25) }
  );

  it("composes the ten-tool practice surface", () => {
    expect(R.keys(PracticeKgToolkit.tools)).toHaveLength(10);
  });

  it("every law-practice tool publishes its declared domain schemas", () => {
    const listed = A.map(declaredSchemas, ([tool]) => tool.name);
    expect(A.sort(listed, Str.Order)).toEqual(
      A.sort([...R.keys(PracticeKgToolkit.tools), ...R.keys(ReviewHub.ReviewHubToolkit.tools)], Str.Order)
    );
    for (const [tool, parameters, success] of declaredSchemas) {
      expect(S.toJsonSchemaDocument(tool.parametersSchema)).toEqual(S.toJsonSchemaDocument(parameters));
      expect(S.toJsonSchemaDocument(tool.successSchema)).toEqual(S.toJsonSchemaDocument(success));
    }
  });
});
