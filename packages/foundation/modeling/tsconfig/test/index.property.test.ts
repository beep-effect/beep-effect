import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import * as Config from "@beep/tsconfig";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };

const roundTrips = <T, E>(name: string, schema: S.Codec<T, E>): void => {
  it.effect.prop(
    `${name} decodes every encoded value with structural fidelity`,
    [Arbitrary.schema(schema)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(schema)(value);
        const decoded = yield* S.decodeEffect(schema)(encoded);
        assert.isTrue(S.toEquivalence(schema)(decoded, value));
        const value1 = yield* S.encodeEffect(schema)(decoded);
        assert.deepStrictEqual(value1, encoded);
      }),
    runs
  );
};

describe("index exported schema property floor", () => {
  roundTrips("CompilerOptions", Config.CompilerOptions);
  roundTrips("Jsx", Config.Jsx);
  roundTrips("Lib", Config.Lib);
  roundTrips("Module", Config.Module);
  roundTrips("ModuleDetection", Config.ModuleDetection);
  roundTrips("ModuleResolution", Config.ModuleResolution);
  roundTrips("NewLine", Config.NewLine);
  roundTrips("Target", Config.Target);
  roundTrips("ResolvedTsconfig", Config.ResolvedTsconfig);
  roundTrips("FallbackPolling", Config.FallbackPolling);
  roundTrips("Reference", Config.Reference);
  roundTrips("TsconfigJson", Config.TsconfigJson);
  roundTrips("TsconfigJsonFromString", Config.TsconfigJsonFromString);
  roundTrips("TsconfigParseError", Config.TsconfigParseError);
  roundTrips("TypeAcquisition", Config.TypeAcquisition);
  roundTrips("WatchDirectory", Config.WatchDirectory);
  roundTrips("WatchFile", Config.WatchFile);
  roundTrips("WatchOptions", Config.WatchOptions);
});
