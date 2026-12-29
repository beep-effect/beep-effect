import { ActionEnvironment } from "@beep/github-actions/ActionEnvironment";
import {
  ActionOutputs,
  DetachedOutputError,
  InvalidOutputNameError,
  OutputEncodeError,
  RecordedOutput,
  RunnerFileUnavailableError,
  RunnerFileWriteError,
} from "@beep/github-actions/ActionOutputs";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, describe, it } from "@effect/vitest";
import { assertDefined } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const Defect = S.Defect();
const runs = { arbitrary: fcRuns(100) };
const defectWireForm = Effect.fn("defectWireForm")(function* <A extends object>(value: A) {
  const fields = "name" in value ? { ...value, name: value.name } : { ...value };
  return "cause" in value ? { ...fields, cause: yield* S.encodeEffect(Defect)(value.cause) } : fields;
});
const roundTrips = <A extends object, I>(name: string, schema: S.Codec<A, I>): void => {
  it.effect.prop(
    name,
    [Arbitrary.schema(schema)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(schema)(value);
        const decoded = yield* S.decodeEffect(schema)(encoded);
        const structural1 = yield* defectWireForm(decoded);
        const structural6 = yield* defectWireForm(value);
        assert.deepStrictEqual(
          structural1,
          structural6,
          "causes compare in Defect's JSON wire form, which omits Error stacks and normalizes non-JSON values"
        );
        const value2 = yield* S.encodeEffect(schema)(decoded);
        assert.deepStrictEqual(value2, encoded);
      }),
    runs
  );
};
describe("ActionOutputs schema fidelity", () => {
  roundTrips("RunnerFileUnavailableError round-trips without decode failure", RunnerFileUnavailableError);
  roundTrips("RunnerFileWriteError round-trips without decode failure", RunnerFileWriteError);
  roundTrips("InvalidOutputNameError round-trips without decode failure", InvalidOutputNameError);
  roundTrips("OutputEncodeError round-trips without decode failure", OutputEncodeError);
  roundTrips("DetachedOutputError round-trips without decode failure", DetachedOutputError);
  roundTrips("RecordedOutput round-trips without decode failure", RecordedOutput);
});

const OutputPayload = S.Struct({ text: S.String, count: S.Int });
const OutputJson = S.fromJsonString(OutputPayload);
it.layer(
  ActionOutputs.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(ActionEnvironment.layerTest({ GITHUB_OUTPUT: "/output" }), MemoryFileSystem.layer)
    )
  ),
  { timeout: "30 seconds" }
)((it) => {
  it.effect.prop(
    "JSON output formatting is stable and the runner receives the original value",
    [Arbitrary.schema(OutputPayload)],
    ([value]) =>
      Effect.gen(function* () {
        const outputs = yield* ActionOutputs;
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString("/output", "");
        yield* outputs.setJson("payload", value, OutputPayload);
        const readFileString3 = yield* fs.readFileString("/output");
        const text = Str.split(readFileString3, "\n")[1];
        assertDefined(text);
        const parsed = yield* S.decodeEffect(OutputJson)(text);
        assert.isTrue(S.toEquivalence(OutputPayload)(parsed, value));
        yield* fs.writeFileString("/output", "");
        yield* outputs.setJson("payload", parsed, OutputPayload);
        const readFileString4 = yield* fs.readFileString("/output");
        const reformatted = Str.split(readFileString4, "\n")[1];
        assertDefined(reformatted);
        assert.strictEqual(reformatted, text);
        const value5 = yield* S.decodeEffect(OutputJson)(reformatted);
        assert.deepStrictEqual(value5, parsed);
      }),
    runs
  );
});
