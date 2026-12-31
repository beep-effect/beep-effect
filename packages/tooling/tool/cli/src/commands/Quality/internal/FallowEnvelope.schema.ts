/**
 * Shared Fallow report-envelope schema.
 *
 * Single source of truth for the Fallow report envelope wire shape that
 * `FallowQuality.command.ts` writes and reads back.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { dual } from "effect/Function"
import * as S from "effect/Schema"
import * as Tuple from "effect/Tuple"

import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Quality/internal/FallowEnvelope")

/**
 * @category schema
 */
export const FallowFeatureFamily = LiteralKit([
  "audit",
  "dead-code",
  "health",
  "boundaries",
  "flags",
  "security",
  "fix-preview"
]).pipe(
  $I.annoteSchema("FallowFeatureFamily", {
    description: "Fallow feature family implemented by the quality wrapper."
  })
)

/**
 * Decoded Fallow feature family value.
 *
 * @category schema
 */
export type FallowFeature = typeof FallowFeatureFamily.Type

/**
 * Return the fixed envelope filename for a Fallow feature and execution mode.
 *
 * - `feature` — The Fallow feature family the envelope belongs to.
 * - `advisory` — Whether the envelope was produced in advisory mode.
 * - Result — The fixed envelope filename for the feature and mode.
 *
 * **Example** (Resolve a check-mode envelope filename)
 *
 * ```ts
 * import { fallowEnvelopeFileName } from "./FallowEnvelope.schema.ts"
 *
 * console.log(fallowEnvelopeFileName("audit", false))
 * // "audit.check.json"
 * ```
 *
 * @category utilities
 */
export const fallowEnvelopeFileName: {
  (advisory: boolean): (feature: FallowFeature) => string
  (feature: FallowFeature, advisory: boolean): string
} = dual(2, (feature: FallowFeature, advisory: boolean): string => `${feature}.${advisory ? "advisory" : "check"}.json`)

/**
 * Attribution kind retained by repo-cli Fallow envelopes.
 *
 * @category schema
 */
export const FindingAttributionKind = LiteralKit(["introduced", "inherited-adjacent", "not-applicable"]).pipe(
  $I.annoteSchema("FallowFindingAttributionKind", {
    description: "Attribution kind retained by repo-cli Fallow envelopes."
  })
)

/**
 * @category schema
 */
export const FallowEnvelopeStatus = LiteralKit([
  "ok",
  "tool-failed",
  "invalid-json",
  "invalid-report",
  "base-resolution-failed"
]).pipe(
  $I.annoteSchema("FallowEnvelopeStatus", {
    description: "Status discriminator for Fallow quality envelopes."
  })
)

/**
 * @category schema
 */
export const FallowFailureEnvelopeStatus = LiteralKit([
  "tool-failed",
  "invalid-json",
  "invalid-report",
  "base-resolution-failed"
]).pipe(
  $I.annoteSchema("FallowFailureEnvelopeStatus", {
    description: "Failure status discriminator for Fallow quality envelopes."
  })
)

/**
 * @category schema
 */
export const PositiveExitStatus = S.Int.pipe(S.brand("PositiveExitStatus"))
  .check(
    S.isGreaterThan(0, {
      message: "Expected a positive process exit status",
      description: "A positive process exit status"
    })
  )
  .pipe(
    $I.annoteSchema("PositiveExitStatus", {
      description: "Positive process exit status used by failure Fallow envelopes."
    })
  )

/**
 * Equivalence over Fallow finding attribution kinds.
 *
 * @category equivalence
 */
export const sameAttributionKind: {
  (that: typeof FindingAttributionKind.Type): (self: typeof FindingAttributionKind.Type) => boolean
  (self: typeof FindingAttributionKind.Type, that: typeof FindingAttributionKind.Type): boolean
} = dual(2, S.toEquivalence(FindingAttributionKind))

/**
 * Equivalence over Fallow envelope status discriminators.
 *
 * @category equivalence
 */
export const sameEnvelopeStatus: {
  (that: typeof FallowEnvelopeStatus.Type): (self: typeof FallowEnvelopeStatus.Type) => boolean
  (self: typeof FallowEnvelopeStatus.Type, that: typeof FallowEnvelopeStatus.Type): boolean
} = dual(2, S.toEquivalence(FallowEnvelopeStatus))

/**
 * Equivalence over Fallow feature families.
 *
 * @category equivalence
 */
export const sameFeatureFamily: {
  (that: FallowFeature): (self: FallowFeature) => boolean
  (self: FallowFeature, that: FallowFeature): boolean
} = dual(2, S.toEquivalence(FallowFeatureFamily))

/**
 * @category schema
 */
export class FindingAttributionSummary extends S.Opaque<FindingAttributionSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    introduced: S.Natural,
    inheritedAdjacent: S.Natural,
    notApplicable: S.Natural
  }).pipe(
    $I.annoteSchema("FindingAttributionSummary", {
      description: "Count summary for normalized Fallow finding attribution."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportFinding extends S.Opaque<FallowReportFinding, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    featureFamily: FallowFeatureFamily,
    attribution: FindingAttributionKind,
    parser: S.String,
    subCategory: S.String,
    blocking: S.Boolean,
    sourceRef: S.String
  }).pipe(
    $I.annoteSchema("FallowReportFinding", {
      description: "Normalized Fallow finding inside the repo-cli report envelope."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportPayload extends S.Opaque<FallowReportPayload, { readonly brand: unique symbol }>()(
  S.Struct({
    findingCount: S.Natural,
    findings: S.Array(FallowReportFinding)
  }).pipe(
    $I.annoteSchema("FallowReportPayload", {
      description: "Normalized report payload carried by successful Fallow envelopes."
    })
  )
) {}

/**
 * @category schema
 */
export const FallowAttributionKinds = S.NonEmptyArray(FindingAttributionKind).pipe(
  $I.annoteSchema("FallowAttributionKinds", {
    description: "Non-empty attribution-kind list emitted by Fallow report envelopes."
  })
)

/**
 * @category schema
 */
export type FallowAttributionKinds = typeof FallowAttributionKinds.Type

/**
 * Common metadata required on every Fallow report envelope variant.
 *
 * @category schema
 */
export const FallowReportBaseFields = {
  schemaVersion: S.tag("fallow-report-envelope/v1"),
  toolVersion: S.String,
  command: S.String,
  subcommand: FallowFeatureFamily,
  baseRef: S.String,
  generatedAt: S.String,
  advisory: S.Boolean,
  dirtyWorktree: S.Boolean,
  reportPath: S.String,
  rawOutputRef: S.String,
  attributionKinds: FallowAttributionKinds,
  findingAttributionSummary: FindingAttributionSummary
}

/**
 * @category schema
 */
export class FallowReportOk extends S.Opaque<FallowReportOk, { readonly brand: unique symbol }>()(
  S.Struct({
    ...FallowReportBaseFields,
    status: S.tag("ok"),
    exitStatus: S.Natural,
    report: FallowReportPayload
  }).pipe(
    $I.annoteSchema("FallowReportOk", {
      description: "Successful Fallow envelope. The raw tool exit status is preserved separately."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportToolFailed extends S.Opaque<FallowReportToolFailed, { readonly brand: unique symbol }>()(
  S.Struct({
    ...FallowReportBaseFields,
    status: S.tag("tool-failed"),
    exitStatus: PositiveExitStatus,
    stderrExcerpt: S.String
  }).pipe(
    $I.annoteSchema("FallowReportToolFailed", {
      description: "Fallow envelope emitted when the tool failed without decodable JSON."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportInvalidJson extends S.Opaque<FallowReportInvalidJson, { readonly brand: unique symbol }>()(
  S.Struct({
    ...FallowReportBaseFields,
    status: S.tag("invalid-json"),
    exitStatus: S.Natural,
    stderrExcerpt: S.String
  }).pipe(
    $I.annoteSchema("FallowReportInvalidJson", {
      description: "Fallow envelope emitted when the tool succeeded but emitted invalid JSON."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportInvalidReport extends S.Opaque<FallowReportInvalidReport, { readonly brand: unique symbol }>()(
  S.Struct({
    ...FallowReportBaseFields,
    status: S.tag("invalid-report"),
    exitStatus: S.Natural,
    stderrExcerpt: S.String
  }).pipe(
    $I.annoteSchema("FallowReportInvalidReport", {
      description: "Fallow envelope emitted when JSON decodes but does not match the expected feature report shape."
    })
  )
) {}

/**
 * @category schema
 */
export class FallowReportBaseResolutionFailed extends S.Opaque<
  FallowReportBaseResolutionFailed,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ...FallowReportBaseFields,
    status: S.tag("base-resolution-failed"),
    exitStatus: PositiveExitStatus,
    stderrExcerpt: S.String
  }).pipe(
    $I.annoteSchema("FallowReportBaseResolutionFailed", {
      description: "Fallow envelope emitted when a diff-aware base ref cannot be resolved."
    })
  )
) {}

/**
 * Schema union for decoded Fallow report envelopes.
 *
 * @category schema
 */
export const FallowReportEnvelope = FallowEnvelopeStatus.mapMembers(
  Tuple.evolve([
    () => FallowReportOk,
    () => FallowReportToolFailed,
    () => FallowReportInvalidJson,
    () => FallowReportInvalidReport,
    () => FallowReportBaseResolutionFailed
  ])
).pipe(
  S.toTaggedUnion("status"),
  $I.annoteSchema("FallowReportEnvelope", {
    description: "Internal decoded Fallow report envelope discriminated by status."
  })
)

/**
 * @category schema
 */
export type FallowReportEnvelope = typeof FallowReportEnvelope.Type
