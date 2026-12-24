import { $SemanticaId } from "@beep/identity/packages";
import { LiteralKit, Sha256Hex } from "@beep/schema";
import { VerifiedTextAnchorError } from "@beep/text";
import * as S from "effect/Schema";
import { DegradedKind } from "@/schema/Degraded";

const $I = $SemanticaId.create("schema/Errors");

const GoldUnavailableReason = LiteralKit([
  "invalid-selection",
  "manifest-invalid",
  "source-unavailable",
  "parse-degraded",
  "provider-failed",
  "model-output-invalid",
  "write-failed",
  "read-failed",
  "job-mismatch",
  "mixed-proposer",
  "stale-reference",
  "digest-failed",
  "encoding-failed",
]).pipe(
  $I.annoteSchema("GoldUnavailableReason", {
    description: "Stable reason codes for failures in the gold-proposal workflow.",
  })
);

const ModelRevisionPinSetting = LiteralKit(["AI_ANTHROPIC_MODEL"]).pipe(
  $I.annoteSchema("ModelRevisionPinSetting", {
    description: "Configuration boundaries that must name an explicitly versioned hosted model.",
  })
);

const RelationPreviewFailureReason = LiteralKit([
  "manifest-invalid",
  "cache-unavailable",
  "cache-invalid",
  "source-unavailable",
  "parse-degraded",
  "response-invalid",
  "preview-floor-not-met",
]).pipe(
  $I.annoteSchema("RelationPreviewFailureReason", {
    description: "Stable reason codes for the zero-spend evidence-quote preview.",
  })
);

const ProjectionFailureReason = LiteralKit([
  "embedding-degraded",
  "expectation-mismatch",
  "expectation-unavailable",
  "model-mismatch",
  "no-embedding-inputs",
  "oracle-mismatch",
  "rdf-failed",
  "rebuild-mismatch",
  "report-invalid",
  "vector-failed",
]).pipe(
  $I.annoteSchema("ProjectionFailureReason", {
    description: "Stable reason codes for C1 embedding, vector, RDF, expectation, and rebuild failures.",
  })
);

const ReasoningFailureReason = LiteralKit([
  "crash-mismatch",
  "event-invalid",
  "expectation-unavailable",
  "oracle-mismatch",
  "report-invalid",
  "rule-invalid",
  "tier-l-exceeded",
]).pipe(
  $I.annoteSchema("ReasoningFailureReason", {
    description: "Stable reason codes for C2 closure, proof, crash, report, and Tier-L failures.",
  })
);

/**
 * Reports that a requested source document cannot be listed or read.
 *
 * **Example** (Create a document failure)
 *
 * ```ts
 * import { DocumentUnavailable } from "@/schema/Errors"
 *
 * const error = DocumentUnavailable.make({ message: "Document is unavailable." })
 * console.log(error._tag) // "DocumentUnavailable"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DocumentUnavailable extends S.TaggedError<DocumentUnavailable, { readonly brand: unique symbol }>(
  $I`DocumentUnavailable`
)(
  "DocumentUnavailable",
  { message: S.NonEmptyString },
  $I.annoteError<DocumentUnavailable>("DocumentUnavailable", {
    description: "Expected source-document listing or read failure.",
  })
) {}

/**
 * Reports a parser boundary failure classified into the C0 degraded vocabulary.
 *
 * **Example** (Create an extraction failure)
 *
 * ```ts
 * import { ParserFailed } from "@/schema/Errors"
 *
 * const error = ParserFailed.make({ message: "PDF extraction failed.", kind: "extraction-failed" })
 * console.log(error.kind) // "extraction-failed"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ParserFailed extends S.TaggedError<ParserFailed, { readonly brand: unique symbol }>($I`ParserFailed`)(
  "ParserFailed",
  { message: S.NonEmptyString, kind: DegradedKind },
  $I.annoteError<ParserFailed>("ParserFailed", {
    description: "Expected parser failure carrying its typed degraded classification.",
  })
) {}

/**
 * Wraps a shared provenance error when a candidate text anchor is rejected.
 *
 * **Example** (Inspect the cause field)
 *
 * ```ts
 * import { AnchorRejected } from "@/schema/Errors"
 *
 * console.log(AnchorRejected.fields.cause !== undefined) // true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AnchorRejected extends S.TaggedError<AnchorRejected, { readonly brand: unique symbol }>(
  $I`AnchorRejected`
)(
  "AnchorRejected",
  { message: S.NonEmptyString, cause: VerifiedTextAnchorError },
  $I.annoteError<AnchorRejected>("AnchorRejected", {
    description: "Expected canonical-text anchor rejection preserving the shared verification error.",
  })
) {}

/**
 * Reports a live provider failure or an offline provider-cache miss.
 *
 * **Example** (Create an offline cache miss)
 *
 * ```ts
 * import { ProviderUnavailable } from "@/schema/Errors"
 * import { Sha256Hex } from "@beep/schema"
 *
 * const error = ProviderUnavailable.make({
 *   message: "Provider response is unavailable.",
 *   offline: true,
 *   cacheKey: Sha256Hex.make("0".repeat(64))
 * })
 * console.log(error.offline) // true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ProviderUnavailable extends S.TaggedError<ProviderUnavailable, { readonly brand: unique symbol }>(
  $I`ProviderUnavailable`
)(
  "ProviderUnavailable",
  { message: S.NonEmptyString, offline: S.Boolean, cacheKey: Sha256Hex },
  $I.annoteError<ProviderUnavailable>("ProviderUnavailable", {
    description: "Expected provider unavailability, including content-addressed offline cache misses.",
  })
) {}

/**
 * Reports an invalid or conflicting immutable provider-cache entry.
 *
 * **Example** (Create a cache corruption error)
 *
 * ```ts
 * import { ProviderCacheCorrupt } from "@/schema/Errors"
 *
 * const error = ProviderCacheCorrupt.make({ message: "Cache digests disagree." })
 * console.log(error._tag) // "ProviderCacheCorrupt"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ProviderCacheCorrupt extends S.TaggedError<ProviderCacheCorrupt, { readonly brand: unique symbol }>(
  $I`ProviderCacheCorrupt`
)(
  "ProviderCacheCorrupt",
  { message: S.NonEmptyString },
  $I.annoteError<ProviderCacheCorrupt>("ProviderCacheCorrupt", {
    description: "Expected provider-cache integrity or write-once conflict failure.",
  })
) {}

/**
 * Reports an append-only ledger operation failure with a stable reason.
 *
 * **Example** (Create a conflicting-row error)
 *
 * ```ts
 * import { LedgerFailed } from "@/schema/Errors"
 *
 * const error = LedgerFailed.make({ message: "Ledger row conflicts.", reason: "conflicting-row" })
 * console.log(error.reason) // "conflicting-row"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class LedgerFailed extends S.TaggedError<LedgerFailed, { readonly brand: unique symbol }>($I`LedgerFailed`)(
  "LedgerFailed",
  { message: S.NonEmptyString, reason: S.NonEmptyString },
  $I.annoteError<LedgerFailed>("LedgerFailed", {
    description: "Expected append-only ledger failure carrying a stable machine-readable reason.",
  })
) {}

/**
 * Reports that required gold-v1 labels or their digest are unavailable.
 *
 * **Example** (Create a gold availability error)
 *
 * ```ts
 * import { GoldUnavailable } from "@/schema/Errors"
 *
 * const error = GoldUnavailable.make({
 *   message: "Gold labels use multiple proposers.",
 *   reason: "mixed-proposer"
 * })
 * console.log(error.reason) // "mixed-proposer"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class GoldUnavailable extends S.TaggedError<GoldUnavailable, { readonly brand: unique symbol }>(
  $I`GoldUnavailable`
)(
  "GoldUnavailable",
  { message: S.NonEmptyString, reason: GoldUnavailableReason },
  $I.annoteError<GoldUnavailable>("GoldUnavailable", {
    description: "Expected gold-v1 workflow failure carrying a stable machine-readable reason.",
  })
) {}

/**
 * Refuses a hosted model identity whose configured id does not pin a revision.
 *
 * **Example** (Name the setting to pin)
 *
 * ```ts
 * import { ModelRevisionUnpinned } from "@/schema/Errors"
 *
 * const error = ModelRevisionUnpinned.make({
 *   message: "Configure an explicitly versioned model id.",
 *   model: "claude-latest",
 *   setting: "AI_ANTHROPIC_MODEL"
 * })
 * console.log(error.setting) // "AI_ANTHROPIC_MODEL"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ModelRevisionUnpinned extends S.TaggedError<ModelRevisionUnpinned, { readonly brand: unique symbol }>(
  $I`ModelRevisionUnpinned`
)(
  "ModelRevisionUnpinned",
  { message: S.NonEmptyString, model: S.NonEmptyString, setting: ModelRevisionPinSetting },
  $I.annoteError<ModelRevisionUnpinned>("ModelRevisionUnpinned", {
    description: "Expected refusal when a live hosted model id does not expose an immutable revision.",
  })
) {}

/**
 * Reports that an evaluation report violates its schema refinements.
 *
 * **Example** (Create a report validation error)
 *
 * ```ts
 * import { ReportInvalid } from "@/schema/Errors"
 *
 * const error = ReportInvalid.make({ message: "Report digest is invalid." })
 * console.log(error._tag) // "ReportInvalid"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ReportInvalid extends S.TaggedError<ReportInvalid, { readonly brand: unique symbol }>($I`ReportInvalid`)(
  "ReportInvalid",
  { message: S.NonEmptyString },
  $I.annoteError<ReportInvalid>("ReportInvalid", {
    description: "Expected failure raised when an evaluation report violates its schema invariants.",
  })
) {}

/**
 * Reports failure while acquiring a selected C0 implementation layer.
 *
 * **Example** (Create an acquisition failure)
 *
 * ```ts
 * import { C0ExecutionFailed } from "@/schema/Errors"
 *
 * const error = C0ExecutionFailed.make({ message: "The replay ledger could not be opened." })
 * console.log(error._tag) // "C0ExecutionFailed"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class C0ExecutionFailed extends S.TaggedError<C0ExecutionFailed, { readonly brand: unique symbol }>(
  $I`C0ExecutionFailed`
)(
  "C0ExecutionFailed",
  { message: S.NonEmptyString },
  $I.annoteError<C0ExecutionFailed>("C0ExecutionFailed", {
    description: "Expected failure while acquiring the selected live or replay C0 execution layers.",
  })
) {}

/**
 * Reports a typed failure in the zero-spend relation-candidate preview.
 *
 * **Example** (Create a failed preview floor)
 *
 * ```ts
 * import { RelationPreviewFailed } from "@/schema/Errors"
 *
 * const error = RelationPreviewFailed.make({
 *   message: "No cached response grounded a relation.",
 *   reason: "preview-floor-not-met"
 * })
 * console.log(error.reason) // "preview-floor-not-met"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class RelationPreviewFailed extends S.TaggedError<RelationPreviewFailed, { readonly brand: unique symbol }>(
  $I`RelationPreviewFailed`
)(
  "RelationPreviewFailed",
  { message: S.NonEmptyString, reason: RelationPreviewFailureReason },
  $I.annoteError<RelationPreviewFailed>("RelationPreviewFailed", {
    description: "Expected failure while validating or executing the zero-spend relation-candidate preview.",
  })
) {}

/**
 * Reports a fail-closed C1 projection or rebuild boundary failure.
 *
 * **Example** (Create an empty-projection failure)
 *
 * ```ts
 * import { ProjectionFailed } from "@/schema/Errors"
 *
 * const error = ProjectionFailed.make({
 *   message: "No claim-bearing chunks were available.",
 *   reason: "no-embedding-inputs"
 * })
 * console.log(error.reason) // "no-embedding-inputs"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ProjectionFailed extends S.TaggedError<ProjectionFailed, { readonly brand: unique symbol }>(
  $I`ProjectionFailed`
)(
  "ProjectionFailed",
  { message: S.NonEmptyString, reason: ProjectionFailureReason },
  $I.annoteError<ProjectionFailed>("ProjectionFailed", {
    description: "Expected C1 failure with a stable projection or rebuild reason.",
  })
) {}

/**
 * Reports a fail-closed C2 reasoning, proof, crash, or Tier-L failure.
 *
 * **Example** (Create a closure mismatch)
 *
 * ```ts
 * import { ReasoningFailed } from "@/schema/Errors"
 *
 * const error = ReasoningFailed.make({
 *   message: "Runtime and oracle conclusions differ.",
 *   reason: "oracle-mismatch"
 * })
 * console.log(error.reason) // "oracle-mismatch"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ReasoningFailed extends S.TaggedError<ReasoningFailed, { readonly brand: unique symbol }>(
  $I`ReasoningFailed`
)(
  "ReasoningFailed",
  { message: S.NonEmptyString, reason: ReasoningFailureReason },
  $I.annoteError<ReasoningFailed>("ReasoningFailed", {
    description: "Expected C2 failure with a stable rule, proof, crash, report, or budget reason.",
  })
) {}
