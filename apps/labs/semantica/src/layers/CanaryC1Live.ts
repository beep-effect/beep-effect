import { $SemanticaId } from "@beep/identity/packages";
import { CanonicalWorkBound, canonicalDigest, DatasetDigest } from "@beep/rdf/Canonical";
import { serializeQuad } from "@beep/rdf/Rdf";
import { Sha256Hex } from "@beep/schema";
import { ContentHash } from "@beep/schema/ContentHash";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { dual, flow } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as N from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { canonize } from "rdf-canonize";
import { writeJsonArtifact } from "@/canary/Artifact";
import { CanaryOptions } from "@/canary/Command";
import { EmbedderRuntimeLive } from "@/layers/EmbedderLive";
import { LabConfig } from "@/runtime/Config";
import { contentDigest, digestOmitting } from "@/schema/Digest";
import { Origin } from "@/schema/Document";
import { ProjectionFailed } from "@/schema/Errors";
import { ExtractOutcome } from "@/schema/Evidence";
import { C1ExecutionResult } from "@/schema/Execution";
import { LedgerSnapshot } from "@/schema/Ledger";
import { ModelIdentity } from "@/schema/Model";
import {
  C1EvalReport,
  C1EvalTelemetry,
  EmbeddingInput,
  GProjectionExpectation,
  GProjectionWitness,
  KnnQueryResult,
  ProjectionWitness,
  QuadDelta,
  RebuildIdentityWitness,
  SparqlResultWitness,
} from "@/schema/Projection";
import { CanaryC0 } from "@/services/CanaryC0";
import { CanaryC1 } from "@/services/CanaryC1";
import { ActiveEmbeddingIdentity, Embedder } from "@/services/Embedder";
import { ProviderCache } from "@/services/ProviderCache";
import { RdfProjection } from "@/services/RdfProjection";
import { VectorProjection } from "@/services/VectorProjection";
import { PosInt } from "../schema/PosInt.ts";
import type { Dataset } from "@beep/rdf/Rdf";
import type * as EmbeddingModel from "effect/ai/EmbeddingModel";
import type { ChunkId, DocumentId } from "@/schema/Ids";
import type { EmbeddingVector } from "@/schema/Projection";

const GProjectionExpectationJson = S.fromJsonString(GProjectionExpectation, { space: 2 });
const C1EvalReportJson = S.fromJsonString(C1EvalReport, { space: 2 });
const C1EvalTelemetryJson = S.fromJsonString(C1EvalTelemetry, { space: 2 });
const modelEquivalence = S.toEquivalence(ModelIdentity);
const knnEquivalence = S.toEquivalence(KnnQueryResult);
const sparqlEquivalence = S.toEquivalence(S.Array(SparqlResultWitness));
const stringOrder = Order.String;

const failed = (reason: ProjectionFailed["reason"], message: string): ProjectionFailed =>
  ProjectionFailed.make({ message, reason });

const extractedClaims = (snapshot: LedgerSnapshot) =>
  A.flatMap(snapshot.batches, (outcome) =>
    ExtractOutcome.match(outcome, {
      Degraded: () => [],
      Extracted: ({ batch }) => batch.claims,
    })
  );

const claimedChunkIds = (snapshot: LedgerSnapshot): HashSet.HashSet<ChunkId> =>
  HashSet.fromIterable(A.map(extractedClaims(snapshot), (claim) => claim.chunk));

const embeddingInputs = Effect.fn("CanaryC1.embeddingInputs")(function* (
  snapshot: LedgerSnapshot
): Effect.fn.Return<ReadonlyArray<EmbeddingInput>, ProjectionFailed> {
  const claimed = claimedChunkIds(snapshot);
  const inputs = A.sort(
    A.flatMap(snapshot.documents, (document) =>
      O.match(document.canonical, {
        onNone: () => [],
        onSome: (canonical) =>
          A.getSomes(
            A.map(document.chunks, (chunk) => {
              if (!HashSet.has(claimed, chunk.id)) {
                return O.none<EmbeddingInput>();
              }
              const text = Str.slice(chunk.anchor.startChar, chunk.anchor.endChar)(canonical.text);
              return Str.isNonEmpty(text)
                ? EmbeddingInput.makeOption({ chunk: chunk.id, text })
                : O.none<EmbeddingInput>();
            })
          ),
      })
    ),
    Order.mapInput(stringOrder, (input: EmbeddingInput) => input.chunk)
  );
  if (HashSet.size(claimed) === 0 || A.isReadonlyArrayEmpty(inputs)) {
    return yield* failed("no-embedding-inputs", "The C1 ledger has no claim-bearing canonical chunks to embed.");
  }
  if (!Equal.equals(HashSet.size(claimed), A.length(inputs))) {
    return yield* failed(
      "no-embedding-inputs",
      "The C1 ledger does not retain exactly one canonical text slice for every claim-bearing chunk."
    );
  }
  return inputs;
});

const isGDocument = (expectation: GProjectionExpectation) => (snapshot: LedgerSnapshot["documents"][number]) =>
  Origin.match(snapshot.document.origin, {
    Fixture: () => true,
    W1Paper: (origin) => Str.Equivalence(origin.paperId, expectation.paper),
  });

const outcomeDocument = (outcome: LedgerSnapshot["batches"][number]): DocumentId =>
  ExtractOutcome.match(outcome, {
    Degraded: ({ document }) => document,
    Extracted: ({ batch }) => batch.document,
  });

const gSnapshot = (snapshot: LedgerSnapshot, expectation: GProjectionExpectation): LedgerSnapshot => {
  const documents = A.filter(snapshot.documents, isGDocument(expectation));
  const documentIds = HashSet.fromIterable(A.map(documents, (document) => document.document.id));
  return LedgerSnapshot.make({
    batches: A.filter(snapshot.batches, (outcome) => HashSet.has(documentIds, outcomeDocument(outcome))),
    documents,
    events: [],
    legacyConfidence: A.filter(snapshot.legacyConfidence, (legacy) => HashSet.has(documentIds, legacy.document)),
    run: snapshot.run,
  });
};

const vectorsFor = (snapshot: LedgerSnapshot, vectors: ReadonlyArray<EmbeddingVector>) => {
  const claimed = claimedChunkIds(snapshot);
  return A.filter(vectors, (vector) => HashSet.has(claimed, vector.chunk));
};

const requiredVector = (
  vectors: ReadonlyArray<EmbeddingVector>,
  chunk: ChunkId,
  message: string
): Effect.Effect<EmbeddingVector, ProjectionFailed> =>
  A.findFirst(vectors, (vector) => Str.Equivalence(vector.chunk, chunk)).pipe(
    Effect.fromOption(() => failed("expectation-mismatch", message))
  );

/**
 * Verifies the committed exact-rank kNN witness before any rebuild-identity check.
 *
 * **Example** (Inspect the curried verifier)
 *
 * ```ts
 * import { verifyGNeighbors } from "@/layers/CanaryC1Live"
 *
 * console.log(typeof verifyGNeighbors) // "function"
 * ```
 *
 * @param expectation - Committed G-projection model, query, neighbour, and rank.
 * @returns A verifier for one exact DuckDB kNN result.
 * @category validation
 * @since 0.0.0
 */
export const verifyGNeighbors =
  (expectation: GProjectionExpectation) =>
  (result: KnnQueryResult): Effect.Effect<void, ProjectionFailed> =>
    A.findFirst(result.neighbors, (neighbor) => Equal.equals(neighbor.rank, expectation.knn.rank)).pipe(
      O.match({
        onNone: () => Effect.fail(failed("expectation-mismatch", "The committed G-projection kNN rank was absent.")),
        onSome: (neighbor) =>
          Str.Equivalence(neighbor.chunk, expectation.knn.neighborChunk)
            ? Effect.void
            : Effect.fail(
                failed("expectation-mismatch", "The committed G-projection kNN neighbour did not match its exact rank.")
              ),
      })
    );

/**
 * Verifies every committed non-empty exact-count SPARQL witness before rebuild identity.
 *
 * **Example** (Inspect the curried verifier)
 *
 * ```ts
 * import { verifyGSparql } from "@/layers/CanaryC1Live"
 *
 * console.log(typeof verifyGSparql) // "function"
 * ```
 *
 * @param expectation - Committed named SPARQL queries and exact non-empty counts.
 * @returns A verifier for canonical Oxigraph SELECT witnesses.
 * @category validation
 * @since 0.0.0
 */
export const verifyGSparql =
  (expectation: GProjectionExpectation) =>
  (results: ReadonlyArray<SparqlResultWitness>): Effect.Effect<void, ProjectionFailed> => {
    const matches =
      Equal.equals(A.length(results), A.length(expectation.sparql)) &&
      A.every(expectation.sparql, (expected) =>
        A.findFirst(results, (result) => Str.Equivalence(result.id, expected.id)).pipe(
          O.exists((result) => result.count > 0 && Equal.equals(result.count, expected.expectedCount))
        )
      );
    return matches
      ? Effect.void
      : Effect.fail(
          failed(
            "expectation-mismatch",
            "The committed G-projection SPARQL counts were empty or did not match exactly."
          )
        );
  };

/**
 * Replaces each committed SPARQL count with its measured non-empty witness count.
 *
 * **Example** (Inspect the measurement helper)
 *
 * ```ts
 * import { measureGSparql } from "@/layers/CanaryC1Live"
 *
 * console.log(typeof measureGSparql) // "function"
 * ```
 *
 * @param expectation - Committed named SPARQL queries whose counts are replaced.
 * @param results - Canonical Oxigraph SELECT witnesses from the gold subset.
 * @returns The expectation carrying measured counts, or a typed mismatch.
 * @category validation
 * @since 0.0.0
 */
export const measureGSparql: {
  (
    results: ReadonlyArray<SparqlResultWitness>
  ): (expectation: GProjectionExpectation) => Effect.Effect<GProjectionExpectation, ProjectionFailed>;
  (
    expectation: GProjectionExpectation,
    results: ReadonlyArray<SparqlResultWitness>
  ): Effect.Effect<GProjectionExpectation, ProjectionFailed>;
} = dual(
  2,
  (
    expectation: GProjectionExpectation,
    results: ReadonlyArray<SparqlResultWitness>
  ): Effect.Effect<GProjectionExpectation, ProjectionFailed> =>
    Effect.forEach(
      expectation.sparql,
      (expected) =>
        A.findFirst(results, (result) => Str.Equivalence(result.id, expected.id) && result.count > 0).pipe(
          O.match({
            onNone: () =>
              Effect.fail(
                failed("expectation-mismatch", "A measured G-projection SPARQL witness was absent or empty.")
              ),
            onSome: (result) => Effect.succeed({ ...expected, expectedCount: PosInt.make(result.count) }),
          })
        ),
      { concurrency: 1 }
    ).pipe(Effect.map((sparql) => ({ ...expectation, sparql })))
);

const quadDelta = (before: Dataset, after: Dataset): QuadDelta => {
  const lines = (left: Dataset, right: Dataset) =>
    A.sort(A.map(A.fromIterable(HashSet.difference(left.quads, right.quads)), serializeQuad), stringOrder);
  return QuadDelta.make({ added: lines(after, before), removed: lines(before, after) });
};

const driverOracle = Effect.fn("CanaryC1.driverOracle")(function* (dataset: Dataset) {
  const input = A.join(
    A.map(A.fromIterable(dataset.quads), (quad) => `${serializeQuad(quad)}\n`),
    ""
  );
  return yield* Effect.tryPromise({
    try: () =>
      canonize(input, {
        algorithm: "RDFC-1.0",
        inputFormat: "application/n-quads",
        maxDeepIterations: CanonicalWorkBound,
      }),
    catch: () => failed("rdf-failed", "The RDFC-1.0 oracle could not canonicalize the gold projection."),
  });
});

type Oracle = (dataset: Dataset) => Effect.Effect<string, ProjectionFailed>;
interface VerifiedGold {
  readonly datasetDigest: DatasetDigest;
  readonly oracleDigest: DatasetDigest;
  readonly pinStatus: C1EvalReport["pinStatus"];
  readonly publish: (
    outputDirectory: string,
    expectationPath: string
  ) => Effect.Effect<void, ProjectionFailed, FileSystem.FileSystem | Path.Path>;
  readonly verified: GProjectionExpectation;
}

const $I = $SemanticaId.create("layers/CanaryC1Live");

/**
 * Independent RDFC-1.0 oracle for C1, backed by rdf-canonize.
 *
 * **Example** (Read the oracle service)
 *
 * ```ts
 * import { GoldOracle } from "@/layers/CanaryC1Live"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(GoldOracle)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const GoldOracle = Context.Reference<Oracle>($I`GoldOracle`, { defaultValue: () => driverOracle });

/**
 * Verify the gold dataset and defer publication until the full rebuild and report succeed.
 *
 * **Example** (Select the default oracle)
 *
 * ```ts
 * import { verifyGDataset } from "@/layers/CanaryC1Live"
 * console.log(typeof verifyGDataset) // "function"
 * ```
 *
 * @param expectation - Decoded gold witnesses.
 * @param dataset - Gold subset before the full rebuild.
 * @param measure - Allow replacing the pin after verification.
 * @returns Digest evidence and a deferred artifact writer.
 * @category validation
 * @since 0.0.0
 */
export const verifyGDataset: {
  (
    dataset: Dataset,
    measure: boolean
  ): (expectation: GProjectionExpectation) => Effect.Effect<VerifiedGold, ProjectionFailed, Digest.Digest>;
  (
    expectation: GProjectionExpectation,
    dataset: Dataset,
    measure: boolean
  ): Effect.Effect<VerifiedGold, ProjectionFailed, Digest.Digest>;
} = dual(
  3,
  Effect.fn("CanaryC1.verifyGDataset")(function* (
    expectation: GProjectionExpectation,
    dataset: Dataset,
    measure: boolean
  ) {
    const crypto = yield* Digest.Digest;
    const rdfFailure = () => failed("rdf-failed", "The gold projection could not be canonicalized.");
    const datasetDigest = yield* canonicalDigest(dataset).pipe(Effect.mapError(rdfFailure));
    if (
      !measure &&
      expectation.schemaVersion === "g-projection/v2" &&
      !Equal.equals(datasetDigest, expectation.datasetDigest)
    ) {
      return yield* failed("expectation-mismatch", "The gold dataset differs from its committed digest.");
    }
    const oracle = yield* GoldOracle;
    const oracleText = yield* oracle(dataset);
    const hex = yield* crypto.digestHex(Digest.sha256, new TextEncoder().encode(oracleText));
    const oracleDigest = DatasetDigest.make(ContentHash.make(`sha256:${hex}`));
    if (!Equal.equals(datasetDigest, oracleDigest)) {
      return yield* failed("oracle-mismatch", "The gold dataset digest disagrees with rdf-canonize.");
    }
    const verified: GProjectionExpectation = measure
      ? GProjectionExpectation.cases["g-projection/v2"].make({
          ...expectation,
          schemaVersion: "g-projection/v2",
          datasetDigest,
        })
      : expectation;
    const pinStatus: C1EvalReport["pinStatus"] = verified.schemaVersion === "g-projection/v2" ? "pinned" : "unmeasured";
    const publish = Effect.fn("CanaryC1.publish")(function* (outputDirectory: string, expectationPath: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const write = failed("report-invalid", "The canonical gold artifacts could not be written.");
      yield* fs
        .writeFileString(path.join(outputDirectory, "canonical.nq"), oracleText)
        .pipe(Effect.mapError(() => write));
      if (measure) {
        yield* Effect.gen(function* () {
          const temp = yield* fs.makeTempDirectoryScoped({ directory: path.dirname(expectationPath) });
          const pending = path.join(temp, "g-projection.json");
          yield* writeJsonArtifact(fs, GProjectionExpectationJson, pending, verified, {
            encode: failed("report-invalid", "The measured gold expectation did not encode."),
            write,
          });
          yield* fs.rename(pending, expectationPath);
        }).pipe(
          Effect.scoped,
          Effect.mapError(() => write)
        );
      }
    });
    return { datasetDigest, oracleDigest, pinStatus, verified, publish };
  })
);

const makeCanaryC1 = Effect.fn("CanaryC1.make")(function* <E>(
  embeddingProvider: Layer.Layer<EmbeddingModel.EmbeddingModel | EmbeddingModel.Dimensions, E>
) {
  const activeEmbeddingIdentity = yield* ActiveEmbeddingIdentity;
  const c0 = yield* CanaryC0;
  const config = yield* LabConfig;
  const crypto = yield* Digest.Digest;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const providerCache = yield* ProviderCache;
  const rdf = yield* RdfProjection;
  const vector = yield* VectorProjection;

  const rebuildTwice = Effect.fn("CanaryC1.rebuildTwice")(function* (
    expectation: GProjectionExpectation,
    vectors: ReadonlyArray<EmbeddingVector>,
    snapshot: LedgerSnapshot
  ) {
    const fullQuery = yield* requiredVector(
      vectors,
      expectation.knn.queryChunk,
      "The full-selection rebuild query chunk was absent."
    );
    const fullVectorStartedAt = yield* Clock.currentTimeMillis;
    yield* vector.rebuild(vectors);
    const firstKnn = yield* vector.neighbors(fullQuery, PosInt.make(10));
    yield* vector.drop;
    yield* vector.rebuild(vectors);
    const secondKnn = yield* vector.neighbors(fullQuery, PosInt.make(10));
    const vectorEndedAt = yield* Clock.currentTimeMillis;
    if (!knnEquivalence(firstKnn, secondKnn)) {
      return yield* failed("rebuild-mismatch", "DuckDB exact-kNN results changed after drop and rebuild.");
    }

    const fullRdfStartedAt = yield* Clock.currentTimeMillis;
    const firstRdf = yield* rdf.rebuild(snapshot);
    const firstSparql = yield* rdf.query(firstRdf, expectation.sparql);
    const secondRdf = yield* rdf.rebuild(snapshot);
    const secondSparql = yield* rdf.query(secondRdf, expectation.sparql);
    const rdfEndedAt = yield* Clock.currentTimeMillis;
    const delta = quadDelta(firstRdf.dataset, secondRdf.dataset);
    if (
      A.isReadonlyArrayNonEmpty(delta.added) ||
      A.isReadonlyArrayNonEmpty(delta.removed) ||
      !sparqlEquivalence(firstSparql, secondSparql)
    ) {
      return yield* failed("rebuild-mismatch", "Oxigraph query state changed after discard and ledger rebuild.");
    }
    const nonEmptySparql = yield* A.match(secondSparql, {
      onEmpty: () => Effect.fail(failed("rebuild-mismatch", "The full RDF rebuild retained no SPARQL witnesses.")),
      onNonEmpty: Effect.succeed,
    });
    const quadCount = yield* A.match(secondRdf.serializedQuads, {
      onEmpty: () => Effect.fail(failed("rebuild-mismatch", "The full RDF rebuild retained no canonical quads.")),
      onNonEmpty: (quads) => Effect.succeed(PosInt.make(A.length(quads))),
    });
    return {
      delta,
      knn: secondKnn,
      quadCount,
      rdfMs: N.max(0, rdfEndedAt - fullRdfStartedAt),
      sparql: nonEmptySparql,
      vectorMs: N.max(0, vectorEndedAt - fullVectorStartedAt),
    };
  });

  const artifactWriteFailed = failed("report-invalid", "A C1 output artifact could not be written.");
  const measuredArtifacts = Effect.fn("CanaryC1.measuredArtifacts")(function* (outputDirectory: string) {
    const reportPath = path.join(outputDirectory, "eval-report.json");
    const telemetryPath = path.join(outputDirectory, "eval-telemetry.json");
    const reportTarget = path.join(outputDirectory, "eval-report.candidate.json");
    const telemetryTarget = path.join(outputDirectory, "eval-telemetry.candidate.json");
    const stale = failed("report-invalid", "Previous C1 output artifacts could not be removed.");
    yield* fs.remove(reportPath, { force: true }).pipe(Effect.mapError(() => stale));
    yield* fs.remove(telemetryPath, { force: true }).pipe(Effect.mapError(() => stale));
    return {
      promote: fs.rename(telemetryTarget, telemetryPath).pipe(
        Effect.andThen(fs.rename(reportTarget, reportPath)),
        Effect.mapError(() => artifactWriteFailed)
      ),
      reportTarget,
      telemetryTarget,
    };
  });
  const artifactsFor = (outputDirectory: string, measure: boolean) =>
    measure
      ? measuredArtifacts(outputDirectory)
      : Effect.succeed({
          promote: Effect.void,
          reportTarget: path.join(outputDirectory, "eval-report.json"),
          telemetryTarget: path.join(outputDirectory, "eval-telemetry.json"),
        });

  const runWithSnapshot = Effect.fn("CanaryC1.runWithSnapshot")(function* (options: CanaryOptions, measure = false) {
    const startedAt = yield* Clock.currentTimeMillis;
    const base = yield* c0.runWithSnapshot(
      CanaryOptions.make({ ...options, offline: measure || options.offline, out: O.none() })
    );
    const expectationPath = path.join(config.goldDirectory, "g-projection.json");
    const expectation = yield* fs.readFileString(expectationPath).pipe(
      Effect.flatMap(S.decodeEffect(GProjectionExpectationJson)),
      Effect.mapError(() =>
        failed("expectation-unavailable", "The committed G-projection expectation could not be decoded.")
      )
    );
    if (!modelEquivalence(activeEmbeddingIdentity, expectation.model)) {
      return yield* failed(
        "model-mismatch",
        "The active OpenAI embedding identity differs from the committed G-projection identity."
      );
    }

    const inputs = yield* embeddingInputs(base.snapshot);
    const mode = base.telemetry.mode;
    const outputDirectory = options.out.pipe(
      O.getOrElse(() => path.join(".beep/semantica/runs", base.report.run.id, mode, "c1"))
    );
    const artifacts = yield* artifactsFor(outputDirectory, measure);
    const selectedConfig = LabConfig.of({ ...config, mode, offline: mode === "replay" });
    const embeddingLayer = EmbedderRuntimeLive(embeddingProvider).pipe(
      Layer.provide(Layer.succeed(ActiveEmbeddingIdentity, activeEmbeddingIdentity)),
      Layer.provide(Layer.succeed(Digest.Digest, crypto)),
      Layer.provide(Layer.succeed(LabConfig, selectedConfig)),
      Layer.provide(Layer.succeed(ProviderCache, providerCache))
    );
    const embeddingStartedAt = yield* Clock.currentTimeMillis;
    const embedded = yield* embeddingLayer.pipe(
      Layer.build,
      Effect.flatMap((context) =>
        Embedder.pipe(
          Effect.flatMap((service) => service.embed(inputs)),
          Effect.provide(context)
        )
      ),
      Effect.scoped,
      Effect.mapError(() => failed("embedding-degraded", "The live OpenAI embedding provider was unavailable."))
    );
    const embeddingEndedAt = yield* Clock.currentTimeMillis;
    if (A.isReadonlyArrayNonEmpty(embedded.degraded)) {
      return yield* failed(
        "embedding-degraded",
        `C1 failed closed because ${A.length(embedded.degraded)} claim-bearing chunks did not produce actual vectors.`
      );
    }
    if (!Equal.equals(A.length(embedded.vectors), A.length(inputs))) {
      return yield* failed("embedding-degraded", "C1 did not receive one actual vector for every embedding input.");
    }

    const selectedGSnapshot = gSnapshot(base.snapshot, expectation);
    const gVectors = vectorsFor(selectedGSnapshot, embedded.vectors);
    const gQuery = yield* requiredVector(
      gVectors,
      expectation.knn.queryChunk,
      "The committed G-projection query chunk was absent from the selected ledger projection."
    );
    const vectorStartedAt = yield* Clock.currentTimeMillis;
    yield* vector.rebuild(gVectors);
    const gKnn = yield* vector.neighbors(gQuery, expectation.knn.rank);
    yield* verifyGNeighbors(expectation)(gKnn);
    const vectorGEndedAt = yield* Clock.currentTimeMillis;

    const rdfStartedAt = yield* Clock.currentTimeMillis;
    const gRdf = yield* rdf.rebuild(selectedGSnapshot);
    if (A.isReadonlyArrayEmpty(gRdf.serializedQuads)) {
      return yield* failed("expectation-mismatch", "The committed G-projection RDF rebuild was empty.");
    }
    const gSparql = yield* rdf.query(gRdf, expectation.sparql);
    const witnessed = measure === true ? yield* measureGSparql(expectation, gSparql) : expectation;
    yield* verifyGSparql(witnessed)(gSparql);
    const gold = yield* verifyGDataset(witnessed, gRdf.dataset, measure).pipe(
      Effect.provideService(Digest.Digest, crypto)
    );
    const rdfGEndedAt = yield* Clock.currentTimeMillis;
    const nonEmptyGSparql = yield* A.match(gSparql, {
      onEmpty: () =>
        Effect.fail(failed("expectation-mismatch", "The committed G-projection retained no SPARQL witnesses.")),
      onNonEmpty: Effect.succeed,
    });
    const expectationDigest = yield* contentDigest(GProjectionExpectation)(gold.verified).pipe(
      Effect.provideService(Digest.Digest, crypto),
      Effect.mapError(() => failed("expectation-unavailable", "The G-projection expectation digest failed."))
    );
    const gWitness = GProjectionWitness.make({
      expectationDigest,
      knn: gKnn,
      sparql: nonEmptyGSparql,
    });

    const full = yield* rebuildTwice(expectation, embedded.vectors, base.snapshot);
    const projection = ProjectionWitness.make({
      degraded: embedded.degraded,
      embeddedCount: PosInt.make(A.length(embedded.vectors)),
      gProjection: gWitness,
      model: activeEmbeddingIdentity,
      quadCount: full.quadCount,
      rebuild: RebuildIdentityWitness.make({ knn: full.knn, quadDelta: full.delta, sparql: full.sparql }),
    });
    const provisional = {
      base: base.report,
      projection,
      reportDigest: Sha256Hex.make(Str.repeat(64)("0")),
      schemaVersion: "c1-eval-report/v2" as const,
      datasetDigest: gold.datasetDigest,
      oracleDigest: gold.oracleDigest,
      pinStatus: gold.pinStatus,
      stage: "c1" as const,
    };
    const reportDigest = yield* digestOmitting(
      S.Struct(C1EvalReport.fields),
      "reportDigest"
    )(provisional).pipe(
      Effect.provideService(Digest.Digest, crypto),
      Effect.mapError(() => failed("report-invalid", "The C1 report digest preimage did not encode."))
    );
    const report = yield* C1EvalReport.makeEffect({ ...provisional, reportDigest }).pipe(
      Effect.mapError(() => failed("report-invalid", "The completed C1 report violates its schema contract."))
    );
    const endedAt = yield* Clock.currentTimeMillis;
    yield* fs
      .makeDirectory(outputDirectory, { recursive: true })
      .pipe(Effect.mapError(() => failed("report-invalid", "The C1 output directory could not be created.")));
    const telemetry = C1EvalTelemetry.make({
      embeddingMs: S.Natural.make(N.max(0, embeddingEndedAt - embeddingStartedAt)),
      mode,
      rdfRebuildMs: S.Natural.make(N.max(0, rdfGEndedAt - rdfStartedAt) + full.rdfMs),
      reportDigest,
      runId: base.report.run.id,
      schemaVersion: "c1-eval-telemetry/v1",
      startedAt: base.telemetry.startedAt,
      vectorRebuildMs: S.Natural.make(N.max(0, vectorGEndedAt - vectorStartedAt) + full.vectorMs),
      wallClockMs: S.Natural.make(N.max(0, endedAt - startedAt)),
    });
    const artifactFailure = {
      encode: failed("report-invalid", "A C1 output artifact did not encode."),
      write: artifactWriteFailed,
    };
    yield* writeJsonArtifact(fs, C1EvalReportJson, artifacts.reportTarget, report, artifactFailure);
    yield* writeJsonArtifact(fs, C1EvalTelemetryJson, artifacts.telemetryTarget, telemetry, artifactFailure);
    yield* gold
      .publish(outputDirectory, expectationPath)
      .pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.provideService(Path.Path, path));
    yield* artifacts.promote;
    yield* Console.log(report.reportDigest);
    return C1ExecutionResult.make({
      baseTelemetry: base.telemetry,
      report,
      snapshot: base.snapshot,
      telemetry,
    });
  });

  return CanaryC1.of({
    run: flow(
      runWithSnapshot,
      Effect.map((result) => result.report)
    ),
    runWithSnapshot,
  });
});

/**
 * C1 orchestration Layer over C0 truth, cached OpenAI embeddings, DuckDB, and Oxigraph.
 *
 * **Example** (Inspect the C1 Layer constructor)
 *
 * ```ts
 * import { CanaryC1Live } from "@/layers/CanaryC1Live"
 *
 * console.log(typeof CanaryC1Live) // "function"
 * ```
 *
 * @param embeddingProvider - Live OpenAI Layer deferred until a non-replay invocation.
 * @returns A Layer providing the complete headless C1 workflow.
 * @category layers
 * @since 0.0.0
 */
export const CanaryC1Live = <E>(
  embeddingProvider: Layer.Layer<EmbeddingModel.EmbeddingModel | EmbeddingModel.Dimensions, E>
) => Layer.effect(CanaryC1, makeCanaryC1(embeddingProvider));
