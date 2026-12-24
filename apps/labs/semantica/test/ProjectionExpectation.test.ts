// @vitest-environment node

import { canonicalDigest, canonicalize, DatasetDigest } from "@beep/rdf/Canonical";
import { makeBlankNode, makeDataset, makeLiteral, makeNamedNode, makeQuad } from "@beep/rdf/Rdf";
import { it } from "@beep/test-runner";
import * as BunServices from "@effect/platform-bun/BunServices";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { GoldOracle, verifyGDataset } from "@/layers/CanaryC1Live";
import { GProjectionExpectation } from "@/schema/Projection";

const GProjectionExpectationJson = S.fromJsonString(GProjectionExpectation);
const decodeGProjectionExpectationJson = S.decodeEffect(GProjectionExpectationJson);
describe("G-projection expectations", () => {
  it.layer(Layer.merge(BunServices.layer, Digest.layerWebCrypto), { timeout: "30 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("freezes the model, dimension, known neighbour, and non-empty SPARQL counts before C1", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const source = yield* fs.readFileString("fixtures/gold/v1/g-projection.json");
          const expected = yield* decodeGProjectionExpectationJson(source);
          if (expected.schemaVersion === "g-projection/v2") {
            assertTrue(S.is(DatasetDigest)(expected.datasetDigest));
            const mismatch = yield* verifyGDataset(expected, makeDataset([]), false).pipe(Effect.flip);
            expect(mismatch.reason).toBe("expectation-mismatch");
          } else {
            expect(expected.schemaVersion).toBe("g-projection/v1");
            expect(source).not.toContain("datasetDigest");
            const unmeasured = yield* verifyGDataset(expected, sample, false);
            expect(unmeasured.pinStatus).toBe("unmeasured");
          }

          expect(expected.model.provider).toBe("openai");
          expect(expected.model.name).toBe("text-embedding-3-small");
          expect(Option.getOrThrow(expected.model.dimension)).toBe(1536);
          expect(expected.paper).toBe("057e356e94f8");
          expect(expected.knn.rank).toBe(1);
          expect(expected.knn.queryChunk).not.toBe(expected.knn.neighborChunk);
          expect(A.map(expected.sparql, (query) => query.expectedCount)).toEqual([577, 22]);
          pipe(
            A.every(expected.sparql, (query) => query.expectedCount > 0),
            assertTrue
          );
        })
      );
    }
  );
});

const sample = makeDataset([
  makeQuad(makeBlankNode("sample"), makeNamedNode("urn:predicate"), makeLiteral("two\nlines")),
]);

const setup = Effect.fn("test.setup")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped();
  const fixture = path.join(directory, "g-projection.json");
  const nq = path.join(directory, "canonical.nq");
  const committed = yield* fs.readFileString("fixtures/gold/v1/g-projection.json");
  const { model, paper, knn, sparql } = yield* decodeGProjectionExpectationJson(committed);
  const expectation = GProjectionExpectation.cases["g-projection/v1"].make({ model, paper, knn, sparql });
  const source = yield* S.encodeEffect(GProjectionExpectationJson)(expectation);
  yield* fs.writeFileString(fixture, source);
  return { fs, directory, fixture, nq, expectation, source };
});

it.layer(Layer.merge(BunServices.layer, Digest.layerWebCrypto), { timeout: "30 seconds", excludeTestServices: true })(
  (it) => {
    it.effect("publishes oracle-verified canonical bytes and a replayable v2 pin only after rebuild", () =>
      Effect.gen(function* () {
        const { fs, directory, fixture, nq, expectation, source } = yield* setup();
        const gold = yield* verifyGDataset(expectation, sample, true);
        const unchanged = yield* fs.readFileString(fixture);
        expect(unchanged).toBe(source);
        const exists = yield* fs.exists(nq);
        expect(exists).toBe(false);
        yield* gold.publish(directory, fixture);
        const updated = yield* fs.readFileString(fixture);
        const pinned = yield* decodeGProjectionExpectationJson(updated);
        const digest = yield* canonicalDigest(sample);
        expect(pinned).toEqual({ ...expectation, schemaVersion: "g-projection/v2", datasetDigest: digest });
        expect(gold.oracleDigest).toBe(digest);
        const bytes = yield* fs.readFileString(nq);
        const form = yield* canonicalize(sample);
        expect(bytes).toBe(form.nquads);
        const replay = yield* verifyGDataset(pinned, sample, false);
        expect(replay.pinStatus).toBe("pinned");
        const mismatch = yield* verifyGDataset(pinned, makeDataset([]), false).pipe(Effect.flip);
        expect(mismatch.reason).toBe("expectation-mismatch");
      })
    );

    it.effect("keeps the previous fixture when canonical output cannot be written", () =>
      Effect.gen(function* () {
        const { fs, fixture, expectation, source } = yield* setup();
        const gold = yield* verifyGDataset(expectation, sample, true);
        const failure = yield* gold.publish(fixture, fixture).pipe(Effect.flip);
        expect(failure.reason).toBe("report-invalid");
        const unchanged = yield* fs.readFileString(fixture);
        expect(unchanged).toBe(source);
      })
    );

    it.effect("refuses a disagreeing oracle without creating canonical output or changing the fixture", () =>
      Effect.gen(function* () {
        const { fs, fixture, nq, expectation, source, directory } = yield* setup();
        const error = yield* verifyGDataset(expectation, sample, true).pipe(
          Effect.provideService(GoldOracle, () => Effect.succeed("")),
          Effect.flatMap((gold) => gold.publish(directory, fixture)),
          Effect.flip
        );
        expect(error.reason).toBe("oracle-mismatch");
        const unchanged = yield* fs.readFileString(fixture);
        expect(unchanged).toBe(source);
        const exists = yield* fs.exists(nq);
        expect(exists).toBe(false);
      })
    );
  }
);
