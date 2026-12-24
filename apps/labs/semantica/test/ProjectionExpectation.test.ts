// @vitest-environment node

import { OxigraphSparqlQueryServiceLive } from "@beep/oxigraph";
import { canonicalDigest, canonicalize, DatasetDigest } from "@beep/rdf/Canonical";
import { makeBlankNode, makeDataset, makeLiteral, makeNamedNode, makeQuad } from "@beep/rdf/Rdf";
import { it } from "@beep/test-runner";
import { assertSchemaArbitraryDecodesToSelf, provideScopedLayer } from "@beep/test-utils";
import * as BunServices from "@effect/platform-bun/BunServices";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as EmbeddingModel from "effect/ai/EmbeddingModel";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { CanaryOptions } from "@/canary/Command";
import { CanaryC1Live, GoldOracle, verifyGDataset } from "@/layers/CanaryC1Live";
import { RdfProjectionLive } from "@/layers/RdfProjectionLive";
import { LabConfig } from "@/runtime/Config";
import { contentDigestSync, sha256TextSync } from "@/schema/Digest";
import { ProjectionFailed } from "@/schema/Errors";
import { ExtractOutcome } from "@/schema/Evidence";
import { ChunkId } from "@/schema/Ids";
import {
  C1EvalReport,
  C1EvalTelemetry,
  EmbeddingVector,
  GProjectionExpectation,
  KnnNeighbor,
  KnnQueryResult,
} from "@/schema/Projection";
import { ProviderCacheEntry, ProviderCacheKey } from "@/schema/ProviderCache";
import { CanaryC0 } from "@/services/CanaryC0";
import { CanaryC1 } from "@/services/CanaryC1";
import { ActiveEmbeddingIdentity } from "@/services/Embedder";
import { ProviderCache } from "@/services/ProviderCache";
import { VectorProjection } from "@/services/VectorProjection";
import { setupF1Slice } from "./helpers/F1Slice";

const GProjectionExpectationJson = S.fromJsonString(GProjectionExpectation);
const decodeGProjectionExpectationJson = S.decodeEffect(GProjectionExpectationJson);
const C1EvalReportJson = S.fromJsonString(C1EvalReport);
const decodeC1EvalReportJson = S.decodeEffect(C1EvalReportJson);
const C1EvalTelemetryJson = S.fromJsonString(C1EvalTelemetry);
const decodeC1EvalTelemetryJson = S.decodeEffect(C1EvalTelemetryJson);
describe("G-projection expectations", () => {
  it("decodes generated exact-kNN neighbors to themselves", () => {
    assertSchemaArbitraryDecodesToSelf(KnnNeighbor, { runs: 10 });
  });
  it.layer(Layer.merge(BunServices.layer, Digest.layerWebCrypto), { timeout: "30 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("freezes the model, dimension, known neighbour, and non-empty SPARQL counts before C1", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const source = yield* fs.readFileString("fixtures/gold/v1/g-projection.json");
          const expected = yield* decodeGProjectionExpectationJson(source);
          if (expected.schemaVersion !== "g-projection/v2") {
            return yield* Effect.die("The committed gold projection must carry its measured dataset digest.");
          }
          assertTrue(S.is(DatasetDigest)(expected.datasetDigest));
          expect(expected.datasetDigest).toBe(
            "sha256:9ce2328fa51331142172823c947f99afe1e7815157364cffd609fd80fa113949"
          );
          const mismatch = yield* verifyGDataset(expected, makeDataset([]), false).pipe(Effect.flip);
          expect(mismatch.reason).toBe("expectation-mismatch");

          expect(expected.model.provider).toBe("openai");
          expect(expected.model.name).toBe("text-embedding-3-small");
          expect(Option.getOrThrow(expected.model.dimension)).toBe(1536);
          expect(expected.paper).toBe("057e356e94f8");
          expect(expected.knn.rank).toBe(1);
          expect(expected.knn.queryChunk).not.toBe(expected.knn.neighborChunk);
          expect(A.map(expected.sparql, (query) => query.expectedCount)).toEqual([830, 22]);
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

const encodeVector = S.encodeEffect(S.fromJsonString(EmbeddingVector));

const measureWorkflow = Effect.fn("test.measureWorkflow")(function* (stage: "rebuild" | "telemetry" | "success") {
  const { fs, directory, fixture, nq, expectation } = yield* setup();
  const path = yield* Path.Path;
  const { runtime, liveOut, replayOut } = yield* setupF1Slice();
  const options = CanaryOptions.make({
    manifest: "fixtures/w1.manifest.json",
    offline: false,
    out: Option.some(directory),
    paper: Option.none(),
    selection: "f1",
  });
  const { base, config } = yield* Effect.gen(function* () {
    const c0 = yield* CanaryC0;
    yield* c0.run(CanaryOptions.make({ ...options, out: Option.some(liveOut) }));
    const base = yield* c0.runWithSnapshot(
      CanaryOptions.make({ ...options, offline: true, out: Option.some(replayOut) })
    );
    return { base, config: yield* LabConfig };
  }).pipe(provideScopedLayer(runtime));
  const chunks = A.dedupe(
    A.flatMap(base.snapshot.batches, (outcome) =>
      ExtractOutcome.match(outcome, {
        Degraded: () => [],
        Extracted: ({ batch }) => A.map(batch.claims, (claim) => claim.chunk),
      })
    )
  );
  const queryChunk = A.getUnsafe(chunks, 0);
  const neighborChunk = A.getUnsafe(chunks, 1);
  const { model, paper } = expectation;
  const rank = expectation.knn.rank;
  const measuredInput = GProjectionExpectation.cases["g-projection/v1"].make({
    model,
    paper,
    knn: { queryChunk, neighborChunk, rank },
    sparql: [A.headNonEmpty(expectation.sparql)],
  });
  const source = yield* S.encodeEffect(GProjectionExpectationJson)(measuredInput);
  yield* fs.writeFileString(fixture, source);
  const before = yield* fs.readFile(fixture);
  const dimension = Option.getOrThrow(model.dimension);
  const values = A.replicate(1, dimension);
  const neighbors = KnnQueryResult.make({
    dimension,
    modelKey: model.artifactHash,
    queryChunk,
    neighbors: [KnnNeighbor.make({ chunk: neighborChunk, distance: 0, rank })],
  });
  const dropped = yield* Ref.make(false);
  const injected = ProjectionFailed.make({ reason: "vector-failed", message: "Failed to rebuild after drop." });
  const workflow = CanaryC1Live(
    Layer.merge(
      Layer.effect(EmbeddingModel.EmbeddingModel, Effect.die("Unexpected live embedding provider")),
      Layer.succeed(EmbeddingModel.Dimensions, dimension)
    )
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(CanaryC0, {
          runWithSnapshot: (input) => {
            expect(input.offline).toBe(true);
            return Effect.succeed(base);
          },
        }),
        Layer.succeed(ActiveEmbeddingIdentity, model),
        Layer.mock(ProviderCache, {
          lookup: (key) =>
            encodeVector(
              EmbeddingVector.make({
                chunk: ChunkId.make(key.inputDigest),
                model,
                values,
              })
            ).pipe(
              Effect.orDie,
              Effect.map((response) =>
                ProviderCacheEntry.makeOption({
                  key,
                  cacheKey: Result.getOrThrow(contentDigestSync(ProviderCacheKey)(key)),
                  response,
                  responseDigest: sha256TextSync(response),
                })
              )
            ),
        }),
        RdfProjectionLive.pipe(Layer.provide(OxigraphSparqlQueryServiceLive)),
        Layer.mock(VectorProjection, {
          drop: Ref.set(dropped, true),
          neighbors: () => Effect.succeed(neighbors),
          rebuild: () =>
            Ref.get(dropped).pipe(
              Effect.flatMap((afterDrop) => (afterDrop && stage === "rebuild" ? Effect.fail(injected) : Effect.void))
            ),
        })
      )
    ),
    Layer.provide(Layer.succeed(LabConfig, LabConfig.of({ ...config, goldDirectory: directory })))
  );
  const reportPath = path.join(directory, "eval-report.json");
  const telemetryPath = path.join(directory, "eval-telemetry.json");
  const reportCandidate = path.join(directory, "eval-report.candidate.json");
  const telemetryCandidate = path.join(directory, "eval-telemetry.candidate.json");
  yield* fs.writeFileString(reportPath, "stale report");
  yield* fs.writeFileString(telemetryPath, "stale telemetry");
  if (stage === "telemetry") {
    yield* fs.makeDirectory(telemetryCandidate);
  }
  const run = CanaryC1.pipe(
    Effect.flatMap((canary) => canary.run(options, true)),
    provideScopedLayer(workflow)
  );
  return { run, fs, fixture, before, nq, reportPath, telemetryPath, reportCandidate, telemetryCandidate, injected };
});

const measureFailure = Effect.fn("test.measureFailure")(function* (stage: "rebuild" | "telemetry") {
  const { run, fs, fixture, before, nq, reportPath, telemetryPath, reportCandidate, injected } =
    yield* measureWorkflow(stage);
  const failure = yield* Effect.flip(run);
  const after = yield* fs.readFile(fixture);
  const present = yield* Effect.forEach([nq, reportPath, telemetryPath], (file) => fs.exists(file), {
    concurrency: 1,
  });
  expect(after).toEqual(before);
  expect(present).toEqual([false, false, false]);
  return { failure, injected, fs, reportCandidate };
});

it.layer(Layer.merge(BunServices.layer, Digest.layerWebCrypto), { timeout: "30 seconds", excludeTestServices: true })(
  (it) => {
    it.effect("preserves gold and clears stale reports when the second full vector rebuild fails", () =>
      Effect.gen(function* () {
        const { failure, injected } = yield* measureFailure("rebuild");
        expect(failure).toBe(injected);
      })
    );
    it.effect("preserves gold and withholds the report when candidate telemetry cannot be written", () =>
      Effect.gen(function* () {
        const { failure, fs, reportCandidate } = yield* measureFailure("telemetry");
        const candidateKept = yield* fs.exists(reportCandidate);
        expect(candidateKept).toBe(true);
        expect(failure).toMatchObject({
          reason: "report-invalid",
          message: "A C1 output artifact could not be written.",
        });
      })
    );
    it.effect("promotes both candidates after publishing the measured fixture", () =>
      Effect.gen(function* () {
        const { run, fs, fixture, nq, reportPath, telemetryPath, reportCandidate, telemetryCandidate } =
          yield* measureWorkflow("success");
        const measured = yield* run;
        const report = yield* fs.readFileString(reportPath).pipe(Effect.flatMap(decodeC1EvalReportJson));
        expect(report.pinStatus).toBe("pinned");
        expect(report.reportDigest).toBe(measured.reportDigest);
        const telemetry = yield* fs.readFileString(telemetryPath).pipe(Effect.flatMap(decodeC1EvalTelemetryJson));
        expect(telemetry.reportDigest).toBe(report.reportDigest);
        const present = yield* Effect.forEach([reportCandidate, telemetryCandidate, nq], (file) => fs.exists(file), {
          concurrency: 1,
        });
        expect(present).toEqual([false, false, true]);
        const pinned = yield* fs.readFileString(fixture).pipe(Effect.flatMap(decodeGProjectionExpectationJson));
        expect(pinned).toMatchObject({ schemaVersion: "g-projection/v2", datasetDigest: report.datasetDigest });
      })
    );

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
