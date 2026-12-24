import { $SemanticaId } from "@beep/identity/packages";
import { DatasetDigest } from "@beep/rdf/Canonical";
import { LiteralKit, Sha256Hex } from "@beep/schema";
import * as A from "effect/Array";
import * as Equal from "effect/Equal";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { CorpusPaperId } from "@/corpus/Manifest";
import { digestOmittingSync } from "@/schema/Digest";
import { EvalReport } from "@/schema/Eval";
import { ChunkId, RunId } from "@/schema/Ids";
import { ModelIdentity } from "@/schema/Model";
import { PosInt } from "./PosInt.ts";

const $I = $SemanticaId.create("schema/Projection");
const ProjectionMode = LiteralKit(["live", "replay"]);

class KnnExpectation extends S.Opaque<KnnExpectation, { readonly brand: unique symbol }>()(
  S.Struct({
    neighborChunk: ChunkId,
    queryChunk: ChunkId,
    rank: PosInt,
  }).pipe(
    $I.annoteSchema("KnnExpectation", {
      description: "Known query and neighbour chunk ids with the expected exact-SQL rank.",
    })
  )
) {}

/**
 * Frozen SPARQL query and expected non-empty binding count.
 *
 * **Example** (Inspect the query field)
 *
 * ```ts
 * import { SparqlExpectation } from "@/schema/Projection"
 *
 * console.log(SparqlExpectation.fields.query !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SparqlExpectation extends S.Opaque<SparqlExpectation, { readonly brand: unique symbol }>()(
  S.Struct({
    expectedCount: PosInt,
    id: S.NonEmptyString,
    query: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("SparqlExpectation", {
      description: "Named C1 SPARQL SELECT expectation whose binding count must match exactly and remain non-empty.",
    })
  )
) {}

const goldFields = {
  model: ModelIdentity,
  paper: CorpusPaperId,
  knn: KnnExpectation,
  sparql: S.NonEmptyArray(SparqlExpectation),
};

/**
 * Committed G-projection contract checked before C1 rebuild identity.
 *
 * **Details**
 *
 * The fixture freezes the OpenAI model identity and dimension together with
 * one exact kNN witness and non-empty SPARQL result counts over F1 plus one
 * relation-gold paper.
 *
 * **Example** (Inspect the measured schema version)
 *
 * ```ts
 * import { GProjectionExpectation } from "@/schema/Projection"
 *
 * console.log(GProjectionExpectation.cases["g-projection/v2"].fields.datasetDigest !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GProjectionExpectation = S.Union([
  S.Struct({ schemaVersion: S.tag("g-projection/v1"), ...goldFields }),
  S.Struct({ schemaVersion: S.tag("g-projection/v2"), ...goldFields, datasetDigest: DatasetDigest }),
]).pipe(
  S.toTaggedUnion("schemaVersion"),
  $I.annoteSchema("GProjectionExpectation", {
    description: "Unmeasured or digest-pinned gold projection witnesses.",
  })
);

/**
 * Versioned gold projection evidence decoded from the fixture.
 *
 * **Example** (Select the fixture version)
 *
 * ```ts
 * import type { GProjectionExpectation } from "@/schema/Projection"
 * type Version = GProjectionExpectation["schemaVersion"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GProjectionExpectation = typeof GProjectionExpectation.Type;

/**
 * Exact canonical chunk text submitted to the embedding provider.
 *
 * **Example** (Inspect the chunk field)
 *
 * ```ts
 * import { EmbeddingInput } from "@/schema/Projection"
 *
 * console.log(EmbeddingInput.fields.chunk !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EmbeddingInput extends S.Opaque<EmbeddingInput, { readonly brand: unique symbol }>()(
  S.Struct({ chunk: ChunkId, text: S.NonEmptyString }).pipe(
    $I.annoteSchema("EmbeddingInput", {
      description: "Content-addressed chunk id and its exact non-empty canonical text slice.",
    })
  )
) {}

const EmbeddingVectorFields = S.Struct({
  chunk: ChunkId,
  model: ModelIdentity,
  values: S.NonEmptyArray(S.Finite),
});

const EmbeddingVectorDimensionCheck = S.makeFilter(
  (vector: typeof EmbeddingVectorFields.Type) =>
    vector.model.taskType === "embedding" &&
    O.exists(vector.model.dimension, (dimension) => Equal.equals(dimension, A.length(vector.values))),
  $I.annote("EmbeddingVectorDimensionCheck", {
    title: "Embedding vector dimension",
    description: "Requires an embedding model identity whose positive dimension equals the vector width.",
    message: "EmbeddingVector values must exactly match model.dimension.",
  })
);

/**
 * Provider vector inseparably paired with its chunk and model identity.
 *
 * **Example** (Inspect the values field)
 *
 * ```ts
 * import { EmbeddingVector } from "@/schema/Projection"
 *
 * console.log(EmbeddingVector.fields.values !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EmbeddingVector extends S.Opaque<EmbeddingVector, { readonly brand: unique symbol }>()(
  EmbeddingVectorFields.mapFields(identity)
    .check(EmbeddingVectorDimensionCheck)
    .pipe(
      $I.annoteSchema("EmbeddingVector", {
        description: "Finite embedding values bound to a full chunk id and dimension-carrying model identity.",
      })
    )
) {}

const DegradedEmbeddingReason = LiteralKit([
  "cache-corrupt",
  "cache-miss",
  "dimension-mismatch",
  "provider-failed",
  "response-invalid",
]).pipe(
  $I.annoteSchema("DegradedEmbeddingReason", {
    description: "Cache, provider, and response failures that may prevent one chunk embedding.",
  })
);

/**
 * A chunk embedding that failed closed instead of fabricating a vector.
 *
 * **Example** (Inspect the fixed outcome tag)
 *
 * ```ts
 * import { DegradedEmbedding } from "@/schema/Projection"
 *
 * console.log(DegradedEmbedding.fields.outcome.ast !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DegradedEmbedding extends S.Opaque<DegradedEmbedding, { readonly brand: unique symbol }>()(
  S.TaggedStruct("DegradedEmbedding", {
    chunk: ChunkId,
    detail: S.NonEmptyString,
    model: ModelIdentity,
    reason: DegradedEmbeddingReason,
  }).pipe(
    $I.annoteSchema("DegradedEmbedding", {
      description: "Typed fail-closed embedding degradation that never carries substitute vector values.",
    })
  )
) {}

/**
 * Ordered successful and degraded results for one embedding request set.
 *
 * **Example** (Inspect the degradation field)
 *
 * ```ts
 * import { EmbeddingBatch } from "@/schema/Projection"
 *
 * console.log(EmbeddingBatch.fields.degraded !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EmbeddingBatch extends S.Opaque<EmbeddingBatch, { readonly brand: unique symbol }>()(
  S.Struct({
    degraded: S.Array(DegradedEmbedding),
    vectors: S.Array(EmbeddingVector),
  }).pipe(
    $I.annoteSchema("EmbeddingBatch", {
      description: "Embedding results split into actual vectors and the sole legal typed degradation state.",
    })
  )
) {}

/**
 * One exact-SQL nearest neighbour with deterministic rank.
 *
 * **Example** (Inspect the rank field)
 *
 * ```ts
 * import { KnnNeighbor } from "@/schema/Projection"
 *
 * console.log(KnnNeighbor.fields.rank !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class KnnNeighbor extends S.Opaque<KnnNeighbor, { readonly brand: unique symbol }>()(
  S.Struct({ chunk: ChunkId, distance: S.Finite, rank: PosInt }).pipe(
    $I.annoteSchema("KnnNeighbor", {
      description: "Chunk id, cosine distance, and one-based deterministic exact-kNN rank.",
    })
  )
) {}

/**
 * Exact-SQL neighbour result scoped by model identity and dimension.
 *
 * **Example** (Inspect the neighbour field)
 *
 * ```ts
 * import { KnnQueryResult } from "@/schema/Projection"
 *
 * console.log(KnnQueryResult.fields.neighbors !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class KnnQueryResult extends S.Opaque<KnnQueryResult, { readonly brand: unique symbol }>()(
  S.Struct({
    dimension: PosInt,
    modelKey: Sha256Hex,
    neighbors: S.Array(KnnNeighbor),
    queryChunk: ChunkId,
  }).pipe(
    $I.annoteSchema("KnnQueryResult", {
      description: "Dimension-keyed exact neighbour query result with stable distance and id ordering.",
    })
  )
) {}

const SparqlResultWitnessFields = S.Struct({
  count: S.Natural,
  id: S.NonEmptyString,
  rows: S.Array(S.Record(S.String, S.NonEmptyString)),
});

const SparqlResultWitnessCountCheck = S.makeFilter(
  (witness: typeof SparqlResultWitnessFields.Type) => Equal.equals(witness.count, A.length(witness.rows)),
  $I.annote("SparqlResultWitnessCountCheck", {
    title: "SPARQL witness row count",
    description: "Requires the persisted count to equal the number of canonical SELECT binding rows.",
    message: "SparqlResultWitness count must equal rows.length.",
  })
);

/**
 * Canonicalized SPARQL SELECT bindings retained in the C1 report.
 *
 * **Example** (Inspect the rows field)
 *
 * ```ts
 * import { SparqlResultWitness } from "@/schema/Projection"
 *
 * console.log(SparqlResultWitness.fields.rows !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SparqlResultWitness extends S.Opaque<SparqlResultWitness, { readonly brand: unique symbol }>()(
  SparqlResultWitnessFields.mapFields(identity)
    .check(SparqlResultWitnessCountCheck)
    .pipe(
      $I.annoteSchema("SparqlResultWitness", {
        description: "Named SELECT result represented as canonical RDF-term strings and an exact row count.",
      })
    )
) {}

/**
 * Added and removed canonical quads between two ledger rebuilds.
 *
 * **Example** (Inspect the added field)
 *
 * ```ts
 * import { QuadDelta } from "@/schema/Projection"
 *
 * console.log(QuadDelta.fields.added !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QuadDelta extends S.Opaque<QuadDelta, { readonly brand: unique symbol }>()(
  S.Struct({ added: S.Array(S.NonEmptyString), removed: S.Array(S.NonEmptyString) }).pipe(
    $I.annoteSchema("QuadDelta", {
      description: "Canonical quad additions and removals used solely as the C1 rebuild-identity witness.",
    })
  )
) {}

/**
 * Committed expectation results evaluated before destructive rebuild proof.
 *
 * **Example** (Inspect the kNN witness field)
 *
 * ```ts
 * import { GProjectionWitness } from "@/schema/Projection"
 *
 * console.log(GProjectionWitness.fields.knn !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GProjectionWitness extends S.Opaque<GProjectionWitness, { readonly brand: unique symbol }>()(
  S.Struct({
    expectationDigest: Sha256Hex,
    knn: KnnQueryResult,
    sparql: S.NonEmptyArray(SparqlResultWitness),
  }).pipe(
    $I.annoteSchema("GProjectionWitness", {
      description: "Exact kNN and non-empty SPARQL evidence checked against committed G-projection gold.",
    })
  )
) {}

/**
 * Full-selection query state proven identical after projection drop and rebuild.
 *
 * **Example** (Inspect the quad-delta field)
 *
 * ```ts
 * import { RebuildIdentityWitness } from "@/schema/Projection"
 *
 * console.log(RebuildIdentityWitness.fields.quadDelta !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RebuildIdentityWitness extends S.Opaque<RebuildIdentityWitness, { readonly brand: unique symbol }>()(
  S.Struct({
    knn: KnnQueryResult,
    quadDelta: QuadDelta,
    sparql: S.NonEmptyArray(SparqlResultWitness),
  }).pipe(
    $I.annoteSchema("RebuildIdentityWitness", {
      description: "Full-selection query results and empty quad delta retained after identical projection rebuild.",
    })
  )
) {}

/**
 * Replay-stable C1 projection payload embedded in the evaluation report.
 *
 * **Example** (Inspect the embedded-count field)
 *
 * ```ts
 * import { ProjectionWitness } from "@/schema/Projection"
 *
 * console.log(ProjectionWitness.fields.embeddedCount !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ProjectionWitness extends S.Opaque<ProjectionWitness, { readonly brand: unique symbol }>()(
  S.Struct({
    degraded: S.Array(DegradedEmbedding),
    embeddedCount: PosInt,
    gProjection: GProjectionWitness,
    model: ModelIdentity,
    quadCount: PosInt,
    rebuild: RebuildIdentityWitness,
  }).pipe(
    $I.annoteSchema("ProjectionWitness", {
      description: "Embedding, G-projection, RDF, and rebuild-identity evidence for one C1 execution.",
    })
  )
) {}

const c1SharedFields = {
  base: EvalReport,
  projection: ProjectionWitness,
  reportDigest: Sha256Hex,
  stage: S.tag("c1"),
};

const C1EvalReportV1Fields = S.Struct({ schemaVersion: S.tag("c1-eval-report/v1"), ...c1SharedFields });
const C1EvalReportFields = S.Struct({
  schemaVersion: S.tag("c1-eval-report/v2"),
  ...c1SharedFields,
  datasetDigest: DatasetDigest,
  oracleDigest: DatasetDigest,
  pinStatus: S.Literals(["unmeasured", "pinned"]),
});

const C1EvalReportBody = S.Union([C1EvalReportV1Fields, C1EvalReportFields]);

const C1EvalReportChecks = S.makeFilterGroup([
  S.makeFilter(
    (report: typeof C1EvalReportBody.Type) =>
      (report.schemaVersion === "c1-eval-report/v1" || Equal.equals(report.datasetDigest, report.oracleDigest)) &&
      Equal.equals(report.base.unexpectedDegraded, 0) &&
      A.isReadonlyArrayEmpty(report.projection.degraded) &&
      A.isReadonlyArrayNonEmpty(report.projection.gProjection.knn.neighbors) &&
      A.every(report.projection.gProjection.sparql, (witness) => witness.count > 0) &&
      A.isReadonlyArrayEmpty(report.projection.rebuild.quadDelta.added) &&
      A.isReadonlyArrayEmpty(report.projection.rebuild.quadDelta.removed),
    $I.annote("C1EvalReportProjectionChecks", {
      title: "C1 projection pass evidence",
      description: "Requires zero unexpected degradation, non-empty G-projection results, and an empty rebuild delta.",
      message: "C1EvalReport must retain only passing projection evidence.",
    })
  ),
  S.makeFilter(
    (report: typeof C1EvalReportBody.Type) =>
      digestOmittingSync(
        C1EvalReportBody,
        "reportDigest"
      )(report).pipe(
        Result.match({
          onFailure: () => false,
          onSuccess: (digest) => Str.Equivalence(digest, report.reportDigest),
        })
      ),
    $I.annote("C1EvalReportDigestCheck", {
      title: "C1 evaluation report digest",
      description: "Requires reportDigest to hash the canonical C1 report after omitting only itself.",
      message: "C1EvalReport reportDigest must match its canonical body.",
    })
  ),
]);

/**
 * **Example** (Inspect the historical report version)
 *
 * ```ts
 * import { C1EvalReportV1 } from "@/schema/Projection"
 * console.log(C1EvalReportV1.fields.schemaVersion.schema.literal) // "c1-eval-report/v1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class C1EvalReportV1 extends S.Opaque<C1EvalReportV1, { readonly brand: unique symbol }>()(
  C1EvalReportV1Fields.mapFields(identity)
    .check(C1EvalReportChecks)
    .pipe(
      $I.annoteSchema("C1EvalReportV1", {
        description: "Historical C1 evaluation evidence sealed before canonical dataset digests were introduced.",
      })
    )
) {}

/**
 * Content-addressed C1 report containing C0 truth and derived projection proof.
 *
 * **Example** (Inspect the self-digest field)
 *
 * ```ts
 * import { C1EvalReport } from "@/schema/Projection"
 *
 * console.log(C1EvalReport.fields.reportDigest !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class C1EvalReport extends S.Opaque<C1EvalReport, { readonly brand: unique symbol }>()(
  C1EvalReportFields.mapFields(identity)
    .check(C1EvalReportChecks)
    .pipe(
      $I.annoteSchema("C1EvalReport", {
        description: "Replay-stable C1 evaluation report with base C0 evidence and rebuildable projection witnesses.",
      })
    )
) {}

/**
 * Non-replay-stable C1 projection timing sidecar excluded from report identity.
 *
 * **Example** (Inspect the vector timing field)
 *
 * ```ts
 * import { C1EvalTelemetry } from "@/schema/Projection"
 *
 * console.log(C1EvalTelemetry.fields.vectorRebuildMs !== undefined) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class C1EvalTelemetry extends S.Opaque<C1EvalTelemetry, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("c1-eval-telemetry/v1"),
    embeddingMs: S.Natural,
    mode: ProjectionMode,
    rdfRebuildMs: S.Natural,
    reportDigest: Sha256Hex,
    runId: RunId,
    startedAt: S.DateTimeUtcFromString,
    vectorRebuildMs: S.Natural,
    wallClockMs: S.Natural,
  }).pipe(
    $I.annoteSchema("C1EvalTelemetry", {
      description: "Embedding and rebuild costs kept outside the replay-stable C1 report digest.",
    })
  )
) {}
