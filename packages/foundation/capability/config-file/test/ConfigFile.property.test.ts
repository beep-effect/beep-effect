import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const runs = { arbitrary: fcRuns(100) };

import {
  ConfigDefaultPathMissingError,
  ConfigFileNotFoundError,
  ConfigFileReadError,
  ConfigFileWriteError,
  ConfigValidationError,
} from "@beep/config-file/ConfigFile";

const roundTrips = <T, E>(name: string, schema: S.Codec<T, E>): void => {
  it.effect.prop(
    `${name}: decoding an encoded value succeeds and recovers the value`,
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

describe("ConfigFile schema properties", () => {
  roundTrips("ConfigFileNotFoundError", ConfigFileNotFoundError);
  roundTrips("ConfigFileReadError", ConfigFileReadError);
  roundTrips("ConfigFileWriteError", ConfigFileWriteError);
  roundTrips("ConfigDefaultPathMissingError", ConfigDefaultPathMissingError);
  roundTrips("ConfigValidationError", ConfigValidationError);
});

import { ConfigFile } from "@beep/config-file/ConfigFile";
import { JsoncCodec } from "@beep/config-file/JsoncCodec";
import { MergeStrategy } from "@beep/config-file/MergeStrategy";
import { MemoryFileSystem } from "@beep/memfs";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

class JsonConfig extends ConfigFile.Service<JsonConfig, S.Json>()("property/JsonConfig") {}
const jsonPlatform = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);
it.layer(
  ConfigFile.layer(JsonConfig, {
    schema: S.Json,
    codec: JsoncCodec,
    resolvers: [],
    strategy: MergeStrategy.firstMatch(),
  }).pipe(Layer.provideMerge(jsonPlatform)),
  { timeout: "30 seconds" }
)((it) => {
  it.effect.prop(
    "ConfigFile encode/write/read preserves schema values and its formatting is idempotent",
    [Arbitrary.schema(S.Json)],
    ([value]) =>
      Effect.gen(function* () {
        const config = yield* JsonConfig;
        const fs = yield* FileSystem.FileSystem;
        const encoded = yield* config.encode(value);
        yield* config.write(value, "/property.json");
        const readFileString2 = yield* fs.readFileString("/property.json");
        assert.strictEqual(readFileString2, encoded);
        const parsed = yield* ConfigFile.read("/property.json", { schema: S.Json, codec: JsoncCodec });
        assert.isTrue(S.toEquivalence(S.Json)(parsed, value));
        const encoded3 = yield* config.encode(parsed);
        assert.strictEqual(encoded3, encoded);
        yield* config.write(parsed, "/property.json");
        const argument = S.toEquivalence(S.Json);
        const loadedFrom = yield* config.loadFrom("/property.json");
        assert.isTrue(argument(loadedFrom, parsed));
      }),
    runs
  );
});
