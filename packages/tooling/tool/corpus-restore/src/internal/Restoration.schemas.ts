/**
 * Schema models for bounded corpus preservation and restoration runs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Eq from "effect/Equal"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { FileProcessingOperationErrorReason } from "@beep/file-processing/Operation"
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec"
import { PosInt } from "@beep/repo-cli-kit/schema/PosInt"
import { LiteralKit, Sha256Hex } from "@beep/schema"

import { $CorpusRestoreId } from "./CorpusRestoreId.ts"

const $I = $CorpusRestoreId.create("internal/Restoration.schemas")

const SchemaVersion = S.tag("oppold-corpus-restoration/v1").pipe(
  $I.annoteSchema("RestorationSchemaVersion", {
    description: "Version identifier shared by preservation, transformation, and acceptance evidence."
  })
)
const RecordedAt = S.NonEmptyString.pipe(
  $I.annoteSchema("RestorationRecordedAt", {
    description: "Non-empty ISO timestamp recorded with immutable restoration evidence."
  })
)
const RunId = S.NonEmptyString.pipe(
  $I.annoteSchema("RestorationRunId", {
    description: "Opaque identity for one preservation or transformation execution."
  })
)
const ObjectId = S.NonEmptyString.pipe(
  $I.annoteSchema("RestorationObjectId", {
    description: "Stable identity assigned to one preserved source occurrence."
  })
)
const AttemptId = S.NonEmptyString.check(
  S.isPattern(
    /^[A-Za-z0-9][A-Za-z0-9._:-]{0,511}$/u,
    $I.annote("RestorationAttemptIdCheck", {
      title: "Restoration Attempt Identifier",
      description: "Attempt identifiers are bounded portable path segments and may not carry traversal syntax.",
      message: "Expected one bounded alphanumeric attempt-id segment."
    })
  )
).pipe(
  $I.annoteSchema("RestorationAttemptId", {
    description: "Stable traversal-safe single-segment identity assigned to one bounded processing attempt."
  })
)

const isSafeRelativePath = (value: string): boolean =>
  Eq.equals(value, ".") ||
  (A.isReadonlyArrayNonEmpty(Str.split("/")(value)) &&
    A.every(
      Str.split("/")(value),
      (segment) => Str.isNonEmpty(segment) && !Eq.equals(segment, ".") && !Eq.equals(segment, "..")
    ))

const RelativePath = S.NonEmptyString.check(
  S.isPattern(
    /^(?:\.|(?![\\/]|[A-Za-z]:)[^\\\u0000]+)$/u,
    $I.annote("RestorationRelativePathSyntaxCheck", {
      title: "Restoration Relative Path Syntax",
      description: "Restoration paths must be root-relative POSIX paths without backslashes or drive prefixes.",
      message: "Expected a root-relative POSIX path."
    })
  ),
  S.makeFilter(
    isSafeRelativePath,
    $I.annote("RestorationRelativePathSegmentCheck", {
      title: "Restoration Relative Path Segments",
      description: "Restoration path segments must not be empty, current-directory, or parent-directory markers.",
      message: "Restoration paths must not contain empty, '.' or '..' segments."
    })
  )
).pipe(
  $I.annoteSchema("RestorationRelativePath", {
    description: "Traversal-safe POSIX path relative to a pinned restoration authority root."
  })
)

const RunLabel = S.NonEmptyString.check(
  S.isPattern(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u,
    $I.annote("RestorationRunLabelCheck", {
      title: "Restoration Run Label",
      description: "Run labels are one bounded portable filesystem segment.",
      message: "Expected one portable run-label segment beginning with an alphanumeric character."
    })
  )
).pipe(
  $I.annoteSchema("RestorationRunLabel", {
    description: "Traversal-safe single-segment label used to isolate one restoration run."
  })
)

const PositiveFinite = S.Finite.check(
  S.isGreaterThan(
    0,
    $I.annote("RestorationPositiveFiniteCheck", {
      title: "Positive Finite Restoration Limit",
      description: "A bounded restoration ratio or fidelity threshold that must be greater than zero.",
      message: "Expected a finite number greater than zero."
    })
  )
).pipe(
  $I.annoteSchema("RestorationPositiveFinite", {
    description: "Strictly positive finite restoration limit."
  })
)

const NonNegativeFinite = S.Finite.check(
  S.isGreaterThanOrEqualTo(
    0,
    $I.annote("RestorationNonNegativeFiniteCheck", {
      title: "Non-negative Finite Restoration Limit",
      description: "A restoration fidelity threshold that must not be negative.",
      message: "Expected a finite number greater than or equal to zero."
    })
  )
).pipe(
  $I.annoteSchema("RestorationNonNegativeFinite", {
    description: "Finite restoration threshold greater than or equal to zero."
  })
)

const RestorationFamily = LiteralKit(["legacy-word", "mail", "preservation", "recycle"]).pipe(
  $I.annoteSchema("RestorationFamily", {
    description: "Acceptance family represented by one restoration evidence row."
  })
)

/**
 * Filesystem object kinds accepted by the preservation runner.
 *
 * **Example** (Validate archive object kinds)
 *
 * ```ts
 * import { ArchiveObjectKind } from "@beep/corpus-restore"
 *
 * console.log(ArchiveObjectKind.is.file("file")) // true
 * console.log(ArchiveObjectKind.is["root-archive"]("root-archive")) // true
 * ```
 *
 * @category schemas
 */
export const ArchiveObjectKind = LiteralKit(["directory", "file", "root-archive"]).pipe(
  $I.annoteSchema("ArchiveObjectKind", {
    description: "Filesystem object kind preserved by the bar-v2 archive runner."
  })
)

/**
 * @see {@link ArchiveObjectKind} for the runtime schema and helper surface.
 * @category models
 */
export type ArchiveObjectKind = typeof ArchiveObjectKind.Type

const PreservationCrashPoint = LiteralKit(["none", "after-payload-sync", "after-rename", "before-pass"]).pipe(
  $I.annoteSchema("PreservationCrashPoint", {
    description: "Synthetic interruption point used to prove copy, verification, and PASS recovery ordering."
  })
)

const restorationPreserveOptionsChunkSizeBytesDefault = PosInt.make(8 * 1024 * 1024)
const restorationPreserveOptionsCollectorDestinationPrefixSegmentsDefault = S.Natural.make(2)
const restorationPreserveOptionsExpectedCollectorCopiedCountDefault = S.Natural.make(10_871)
const restorationPreserveOptionsExpectedCollectorErrorCountDefault = S.Natural.make(5_986)
const restorationPreserveOptionsExpectedCollectorExcludedSecretCountDefault = S.Natural.make(12)
const restorationPreserveOptionsExpectedCollectorPresentSuccessfulRowCountDefault = S.Natural.make(21_489)
const restorationPreserveOptionsExpectedCollectorResumedCountDefault = S.Natural.make(11_639)
const restorationPreserveOptionsExpectedCollectorUniqueSuccessfulDestinationCountDefault = S.Natural.make(10_871)
/**
 * Validated inputs for one preservation run.
 *
 * **Example** (Create preservation options)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationPreserveOptions } from "@beep/corpus-restore"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const options = RestorationPreserveOptions.make({
 *   absentRecycleTreePath: "/media/absent-recycle-tree",
 *   capacityCeilingBytes: PosInt.make(1024),
 *   corpusRoot: "/data/corpus",
 *   expectedCollectorRowCount: S.Natural.make(28508),
 *   expectedMissingRecyclePayloadCount: S.Natural.make(13),
 *   expectedMutatedDestinationCount: S.Natural.make(1021),
 *   expectedRootArchiveBytes: S.Natural.make(147731138560),
 *   expectedSourceDirectoryCount: S.Natural.make(755),
 *   expectedSourceFileCount: S.Natural.make(12156),
 *   expectedSourceTreeBytes: S.Natural.make(207772579526),
 *   minimumFreeAfterBytes: S.Natural.make(128),
 *   rootArchivePath: "/media/archive.zip",
 *   sourceManifestPath: "/media/salvage/_meta/manifest.jsonl",
 *   sourceRoot: "/media/salvage"
 * })
 * console.log(options.runLabel) // "t7-salvage-2026-08-10"
 * ```
 *
 * @category configuration
 */
export class RestorationPreserveOptions extends S.Opaque<
  RestorationPreserveOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    absentRecycleTreePath: S.NonEmptyString,
    capacityCeilingBytes: PosInt,
    chunkSizeBytes: PosInt.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsChunkSizeBytesDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(restorationPreserveOptionsChunkSizeBytesDefault))
    ),
    collectorDestinationPrefixSegments: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsCollectorDestinationPrefixSegmentsDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(restorationPreserveOptionsCollectorDestinationPrefixSegmentsDefault))
    ),
    corpusRoot: S.NonEmptyString,
    crashPoint: PreservationCrashPoint.pipe(
      S.withConstructorDefault(Effect.succeed("none" as const)),
      S.withDecodingDefaultTypeKey(Effect.succeed("none" as const))
    ),
    expectedCollectorRowCount: S.Natural,
    expectedCollectorCopiedCount: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsExpectedCollectorCopiedCountDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(restorationPreserveOptionsExpectedCollectorCopiedCountDefault))
    ),
    expectedCollectorErrorCount: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsExpectedCollectorErrorCountDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(restorationPreserveOptionsExpectedCollectorErrorCountDefault))
    ),
    expectedCollectorExcludedSecretCount: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsExpectedCollectorExcludedSecretCountDefault)),
      S.withDecodingDefaultTypeKey(
        Effect.succeed(restorationPreserveOptionsExpectedCollectorExcludedSecretCountDefault)
      )
    ),
    expectedOperatorDeletedDestinationCount: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(S.Natural.make(0))),
      S.withDecodingDefaultTypeKey(Effect.succeed(S.Natural.make(0)))
    ),
    expectedCollectorPresentSuccessfulRowCount: S.Natural.pipe(
      S.withConstructorDefault(
        Effect.succeed(restorationPreserveOptionsExpectedCollectorPresentSuccessfulRowCountDefault)
      ),
      S.withDecodingDefaultTypeKey(
        Effect.succeed(restorationPreserveOptionsExpectedCollectorPresentSuccessfulRowCountDefault)
      )
    ),
    expectedCollectorResumedCount: S.Natural.pipe(
      S.withConstructorDefault(Effect.succeed(restorationPreserveOptionsExpectedCollectorResumedCountDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(restorationPreserveOptionsExpectedCollectorResumedCountDefault))
    ),
    expectedCollectorUniqueSuccessfulDestinationCount: S.Natural.pipe(
      S.withConstructorDefault(
        Effect.succeed(restorationPreserveOptionsExpectedCollectorUniqueSuccessfulDestinationCountDefault)
      ),
      S.withDecodingDefaultTypeKey(
        Effect.succeed(restorationPreserveOptionsExpectedCollectorUniqueSuccessfulDestinationCountDefault)
      )
    ),
    expectedMissingRecyclePayloadCount: S.Natural,
    expectedMutatedDestinationCount: S.Natural,
    expectedRootArchiveBytes: S.Natural,
    expectedSourceDirectoryCount: S.Natural,
    expectedSourceFileCount: S.Natural,
    expectedSourceTreeBytes: S.Natural,
    minimumFreeAfterBytes: S.Natural,
    rootArchivePath: S.NonEmptyString,
    runLabel: RunLabel.pipe(
      S.withConstructorDefault(Effect.succeed("t7-salvage-2026-08-10")),
      S.withDecodingDefaultTypeKey(Effect.succeed("t7-salvage-2026-08-10"))
    ),
    sourceManifestPath: S.NonEmptyString,
    sourceRoot: S.NonEmptyString
  }).pipe(
    $I.annoteSchema("RestorationPreserveOptions", {
      description:
        "Explicit capacity policy, source locations, archive destination label, and optional recovery-test controls for one preservation run."
    })
  )
) {}

/**
 * Inputs for a fresh-process archive verification pass.
 *
 * **Example** (Create verification options)
 *
 * ```ts
 * import { RestorationVerifyOptions } from "@beep/corpus-restore"
 *
 * const options = RestorationVerifyOptions.make({ corpusRoot: "/data/corpus" })
 * console.log(options.runLabel) // "t7-salvage-2026-08-10"
 * ```
 *
 * @category configuration
 */
export class RestorationVerifyOptions extends S.Opaque<RestorationVerifyOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    corpusRoot: S.NonEmptyString,
    runLabel: RunLabel.pipe(
      S.withConstructorDefault(Effect.succeed("t7-salvage-2026-08-10")),
      S.withDecodingDefaultTypeKey(Effect.succeed("t7-salvage-2026-08-10"))
    )
  }).pipe(
    $I.annoteSchema("RestorationVerifyOptions", {
      description: "Corpus root and preservation run label independently reparsed and verified from a fresh process."
    })
  )
) {}

/**
 * **Example** (Select the vertical-slice scope)
 *
 * ```ts
 * import { MailRestorationScope } from "@beep/corpus-restore"
 *
 * console.log(MailRestorationScope.is.slice("slice")) // true
 * ```
 *
 * @category schemas
 */
export const MailRestorationScope = LiteralKit(["slice", "full"]).pipe(
  $I.annoteSchema("MailRestorationScope", {
    description: "Whether mail restoration processes one metadata-selected store or the complete preserved estate."
  })
)

/**
 * Decoded mail restoration scope used by command options and run-bound evidence.
 *
 * @see {@link MailRestorationScope} for the runtime schema and literal helpers.
 * @category models
 */
export type MailRestorationScope = typeof MailRestorationScope.Type

const TransformationFamily = LiteralKit(["legacy-word", "mail", "recycle"]).pipe(
  $I.annoteSchema("TransformationFamily", {
    description: "Mutation-bearing restoration family represented in the transformation ledger."
  })
)

const TransformationEvidenceIdentity = S.Struct({
  preservationRunId: RunId,
  preservationSealSha256: Sha256Hex,
  recordedAt: RecordedAt,
  runLabel: RunLabel,
  schemaVersion: SchemaVersion,
  transformationRunId: RunId
})

/**
 * Pins an allowed PST occurrence to its preserved bytes and bounded input size.
 *
 * **Example** (Decode an occurrence member)
 *
 * ```ts
 * import { MailOccurrenceMember } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 * import * as Str from "effect/String"
 *
 * const member = S.decodeEffect(MailOccurrenceMember)({
 *   objectId: Str.repeat(64)("a"), sha256: Str.repeat(64)("b"), sizeBytes: 1048576,
 * })
 * console.log(member)
 * ```
 *
 * @category schemas
 */
export class MailOccurrenceMember extends S.Opaque<MailOccurrenceMember, { readonly brand: unique symbol }>()(
  S.Struct({
    objectId: Sha256Hex,
    sha256: Sha256Hex,
    sizeBytes: PosInt.check(S.isGreaterThanOrEqualTo(1048576), S.isLessThanOrEqualTo(536870912))
  }).pipe(
    $I.annoteSchema("MailOccurrenceMember", {
      description: "One non-stub PST occurrence whose ratio-four allowance fits the retained two-GiB family cap."
    })
  )
) {}

/**
 * Decodes a bounded wave's explicit occurrence allowlist and archive identity.
 *
 * **Example** (Decode a one-member wave)
 *
 * ```ts
 * import { MailOccurrenceMembership } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 * import * as Str from "effect/String"
 *
 * const membership = S.decodeEffect(MailOccurrenceMembership)({
 *   schema: "mail-occurrence-membership/v1", preservationLabel: "synthetic",
 *   maxInputBytes: 536870912,
 *   members: [{ objectId: Str.repeat(64)("a"), sha256: Str.repeat(64)("b"), sizeBytes: 1048576 }],
 * })
 * console.log(membership)
 * ```
 *
 * @category schemas
 */
export class MailOccurrenceMembership extends S.Opaque<MailOccurrenceMembership, { readonly brand: unique symbol }>()(
  S.Struct({
    schema: S.tag("mail-occurrence-membership/v1"),
    preservationLabel: RunLabel,
    maxInputBytes: S.tag(536870912),
    members: S.Array(MailOccurrenceMember).check(
      S.isMinLength(1),
      S.isMaxLength(10),
      S.makeFilter(
        (members) => A.dedupe(A.map(members, (member) => member.objectId)).length === members.length,
        $I.annote("UniqueMailOccurrenceObjectIds", {
          title: "Unique Mail Occurrence Object Ids",
          description: "Every occurrence in a bounded mail plan must have a distinct objectId.",
          message: "Expected unique mail occurrence objectIds."
        })
      )
    )
  }).pipe(
    $I.annoteSchema("MailOccurrenceMembership", {
      description: "At most ten pinned mail occurrences authorized by a committed bounded-wave plan."
    })
  )
) {}

/**
 * Validated inputs for the mail slice or full estate run.
 *
 * **Details**
 *
 * `runLabel` names the transformation output and ledger. An omitted
 * `preservationLabel` selects the archive with that same label; supplying it
 * allows a fresh transformation family to use an existing sealed archive.
 *
 * **Example** (Create mail restoration options)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationMailOptions } from "@beep/corpus-restore"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const options = RestorationMailOptions.make({
 *   corpusRoot: "/data/corpus",
 *   expectedStoreCount: S.Natural.make(1),
 *   maxAmplificationRatio: 4,
 *   maxElapsedMillis: PosInt.make(60000),
 *   maxTotalElapsedMillis: PosInt.make(60000),
 *   maxTotalOutputBytes: PosInt.make(1073741824),
 *   pffexportPath: "pffexport",
 *   scope: "slice",
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * })
 * console.log(options.scope) // "slice"
 * ```
 *
 * @category configuration
 */
export class RestorationMailOptions extends S.Opaque<RestorationMailOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    bwrapPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("bwrap")),
      S.withDecodingDefaultTypeKey(Effect.succeed("bwrap"))
    ),
    corpusRoot: S.NonEmptyString,
    expectedStoreCount: S.Natural,
    maxAmplificationRatio: PositiveFinite,
    maxElapsedMillis: PosInt,
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    pffexportPath: S.NonEmptyString,
    occurrence: Sha256Hex.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    membershipFile: S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    preservationLabel: RunLabel.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
    runLabel: RunLabel.pipe(
      S.withConstructorDefault(Effect.succeed("t7-salvage-2026-08-10")),
      S.withDecodingDefaultTypeKey(Effect.succeed("t7-salvage-2026-08-10"))
    ),
    scope: MailRestorationScope,
    systemdRunPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("systemd-run")),
      S.withDecodingDefaultTypeKey(Effect.succeed("systemd-run"))
    ),
    tikaJarPath: S.NonEmptyString,
    javaPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("java")),
      S.withDecodingDefaultTypeKey(Effect.succeed("java"))
    )
  }).pipe(
    $I.annoteSchema("RestorationMailOptions", {
      description:
        "Frozen engine and sandbox locations, denominator, elapsed-time ceiling, and disk amplification ceiling for one mail restoration scope."
    })
  )
) {}

/**
 * Validated inputs for three-volume recycle reconciliation.
 *
 * **Example** (Create recycle reconciliation options)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationRecycleOptions } from "@beep/corpus-restore"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const options = RestorationRecycleOptions.make({
 *   corpusRoot: "/data/corpus",
 *   expectedMissingContentCount: S.Natural.make(13),
 *   expectedSurfaceCount: S.Natural.make(3),
 *   maxTotalElapsedMillis: PosInt.make(3600000),
 *   maxTotalOutputBytes: PosInt.make(1073741824)
 * })
 * console.log(options.expectedSurfaceCount) // 3
 * ```
 *
 * @category configuration
 */
export class RestorationRecycleOptions extends S.Opaque<RestorationRecycleOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    corpusRoot: S.NonEmptyString,
    expectedMissingContentCount: S.Natural,
    expectedSurfaceCount: S.Natural,
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    runLabel: RunLabel.pipe(
      S.withConstructorDefault(Effect.succeed("t7-salvage-2026-08-10")),
      S.withDecodingDefaultTypeKey(Effect.succeed("t7-salvage-2026-08-10"))
    )
  }).pipe(
    $I.annoteSchema("RestorationRecycleOptions", {
      description: "Expected three-volume and inherited-missing-payload denominators for recycle reconciliation."
    })
  )
) {}

/**
 * Validated inputs for distinct-digest legacy-Word conversion.
 *
 * **Example** (Create legacy-Word conversion options)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationLegacyWordOptions } from "@beep/corpus-restore"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const options = RestorationLegacyWordOptions.make({
 *   converterPath: "soffice",
 *   corpusRoot: "/data/corpus",
 *   expectedConverterVersion: "LibreOffice 26.2.0.0",
 *   expectedOccurrenceCount: S.Natural.make(564),
 *   maxElapsedMillis: PosInt.make(60000),
 *   maxTotalElapsedMillis: PosInt.make(3600000),
 *   maxTotalOutputBytes: PosInt.make(1073741824),
 *   maxVisualRmse: 0,
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * })
 * console.log(options.converterPath) // "soffice"
 * ```
 *
 * @category configuration
 */
export class RestorationLegacyWordOptions extends S.Opaque<
  RestorationLegacyWordOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    bwrapPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("bwrap")),
      S.withDecodingDefaultTypeKey(Effect.succeed("bwrap"))
    ),
    comparePath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("compare")),
      S.withDecodingDefaultTypeKey(Effect.succeed("compare"))
    ),
    converterPath: S.NonEmptyString,
    corpusRoot: S.NonEmptyString,
    expectedConverterVersion: S.NonEmptyString,
    expectedOccurrenceCount: S.Natural,
    javaPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("java")),
      S.withDecodingDefaultTypeKey(Effect.succeed("java"))
    ),
    maxElapsedMillis: PosInt,
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    maxVisualRmse: NonNegativeFinite,
    pdfinfoPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("pdfinfo")),
      S.withDecodingDefaultTypeKey(Effect.succeed("pdfinfo"))
    ),
    pdftoppmPath: S.NonEmptyString.pipe(
      S.withConstructorDefault(Effect.succeed("pdftoppm")),
      S.withDecodingDefaultTypeKey(Effect.succeed("pdftoppm"))
    ),
    runLabel: RunLabel.pipe(
      S.withConstructorDefault(Effect.succeed("t7-salvage-2026-08-10")),
      S.withDecodingDefaultTypeKey(Effect.succeed("t7-salvage-2026-08-10"))
    ),
    tikaJarPath: S.NonEmptyString
  }).pipe(
    $I.annoteSchema("RestorationLegacyWordOptions", {
      description:
        "Pinned converter identity, source denominator, elapsed-time ceiling, and declared visual fidelity threshold for one conversion run."
    })
  )
) {}

/**
 * **Example** (Recognize copied rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { CollectorCopiedManifestRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(CollectorCopiedManifestRecord.fields.status)
 * strictEqual(accepts("copied"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class CollectorCopiedManifestRecord extends S.Opaque<
  CollectorCopiedManifestRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    dst: S.NonEmptyString,
    size: S.Natural,
    src: S.NonEmptyString,
    status: S.tag("copied")
  }).pipe(
    $I.annoteSchema("CollectorCopiedManifestRecord", {
      description: "Inherited collector success row for a newly copied destination."
    })
  )
) {}

/**
 * **Example** (Recognize resumed rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { CollectorResumedManifestRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(CollectorResumedManifestRecord.fields.status)
 * strictEqual(accepts("resumed"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class CollectorResumedManifestRecord extends S.Opaque<
  CollectorResumedManifestRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    dst: S.NonEmptyString,
    size: S.Natural,
    src: S.NonEmptyString,
    status: S.tag("resumed")
  }).pipe(
    $I.annoteSchema("CollectorResumedManifestRecord", {
      description: "Inherited collector success row for a destination resumed from prior work."
    })
  )
) {}

/**
 * **Example** (Recognize error rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { CollectorErrorManifestRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(CollectorErrorManifestRecord.fields.status)
 * strictEqual(accepts("error"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class CollectorErrorManifestRecord extends S.Opaque<
  CollectorErrorManifestRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    reason: S.NonEmptyString,
    src: S.NonEmptyString,
    status: S.tag("error")
  }).pipe(
    $I.annoteSchema("CollectorErrorManifestRecord", {
      description: "Inherited collector failure row that records a source and non-empty reason without a destination."
    })
  )
) {}

/**
 * **Example** (Recognize excluded-secret rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { CollectorExcludedSecretManifestRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(CollectorExcludedSecretManifestRecord.fields.status)
 * strictEqual(accepts("excluded-secret"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class CollectorExcludedSecretManifestRecord extends S.Opaque<
  CollectorExcludedSecretManifestRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    src: S.NonEmptyString,
    status: S.tag("excluded-secret")
  }).pipe(
    $I.annoteSchema("CollectorExcludedSecretManifestRecord", {
      description: "Inherited collector exclusion row whose source was deliberately omitted as secret material."
    })
  )
) {}

/**
 * **Example** (Decode a collector row)
 *
 * ```ts
 * import { CollectorManifestRecord } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * const decoded = S.decodeUnknownOption(CollectorManifestRecord)({
 *   reason: "source unreadable",
 *   src: "C:\\source\\file.bin",
 *   status: "error"
 * })
 * console.log(decoded._tag) // "Some"
 * ```
 *
 * @category models
 */
export const CollectorManifestRecord = S.Union([
  CollectorCopiedManifestRecord,
  CollectorErrorManifestRecord,
  CollectorExcludedSecretManifestRecord,
  CollectorResumedManifestRecord
]).pipe(
  S.toTaggedUnion("status"),
  $I.annoteSchema("CollectorManifestRecord", {
    description: "Status-tagged source, destination, size, and outcome row from the inherited collector ledger."
  })
)

/**
 * One status-specific row from the inherited collector manifest.
 *
 * @category models
 */
export type CollectorManifestRecord = typeof CollectorManifestRecord.Type

/**
 * Decodes one inherited collector JSONL row.
 *
 * **Example** (Decode collector JSON)
 *
 * ```ts
 * import { decodeCollectorManifestRecordJson } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const decoded = decodeCollectorManifestRecordJson('{"reason":"unreadable","src":"C:\\\\source","status":"error"}')
 * console.log(Effect.isEffect(decoded)) // true
 * ```
 *
 * @category codecs
 */
export const decodeCollectorManifestRecordJson = JsonStringCodec(CollectorManifestRecord).decode

/**
 * **Example** (Capture an empty source file)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { SourceStat } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const stat = SourceStat.make({ mtimeMillis: 0, sizeBytes: 0 })
 * strictEqual(stat.sizeBytes, 0)
 * ```
 *
 * @category models
 */
export class SourceStat extends S.Opaque<SourceStat, { readonly brand: unique symbol }>()(
  S.Struct({
    mtimeMillis: S.Natural,
    sizeBytes: S.Natural
  }).pipe(
    $I.annoteSchema("SourceStat", {
      description: "Source size and modification time observed before or after a streaming copy attempt."
    })
  )
) {}

/**
 * **Example** (Recognize archive-preflight rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchivePreflightRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchivePreflightRecord.fields.recordType)
 * strictEqual(accepts("archive-preflight"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchivePreflightRecord extends S.Opaque<ArchivePreflightRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    approved: S.Boolean,
    approvedCeilingBytes: S.Natural,
    availableBytes: S.Natural,
    directoryCount: S.Natural,
    fileCount: S.Natural,
    minimumFreeAfterBytes: S.Natural,
    recordedAt: RecordedAt,
    recordType: S.tag("archive-preflight"),
    requiredBytes: S.Natural,
    runId: RunId,
    schemaVersion: SchemaVersion
  }).pipe(
    $I.annoteSchema("ArchivePreflightRecord", {
      description: "Capacity and object-count preflight that must pass before preservation writes payload bytes."
    })
  )
) {}

/**
 * **Example** (Recognize archive-directory-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveDirectoryPassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveDirectoryPassRecord.fields.recordType)
 * strictEqual(accepts("archive-directory-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveDirectoryPassRecord extends S.Opaque<
  ArchiveDirectoryPassRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    destinationRelativePath: RelativePath,
    objectId: ObjectId,
    objectKind: S.tag("directory"),
    recordedAt: RecordedAt,
    recordType: S.tag("archive-directory-pass"),
    runId: RunId,
    schemaVersion: SchemaVersion,
    sourceLabel: S.NonEmptyString,
    sourceRelativePath: RelativePath
  }).pipe(
    $I.annoteSchema("ArchiveDirectoryPassRecord", {
      description: "Durably synced archive directory occurrence."
    })
  )
) {}

/**
 * **Example** (Recognize archive-file-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveFilePassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveFilePassRecord.fields.recordType)
 * strictEqual(accepts("archive-file-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveFilePassRecord extends S.Opaque<ArchiveFilePassRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    attemptId: AttemptId,
    destinationRelativePath: RelativePath,
    objectId: ObjectId,
    objectKind: ArchiveObjectKind,
    postCopySource: SourceStat,
    preCopySource: SourceStat,
    recordedAt: RecordedAt,
    recordType: S.tag("archive-file-pass"),
    resumedBytes: S.Natural,
    runId: RunId,
    schemaVersion: SchemaVersion,
    sha256: Sha256Hex,
    sizeBytes: S.Natural,
    sourceLabel: S.NonEmptyString,
    sourceRelativePath: RelativePath
  }).pipe(
    $I.annoteSchema("ArchiveFilePassRecord", {
      description:
        "Terminal PASS for one stable source file after payload fsync, atomic promotion, independent destination hashing, and manifest fsync."
    })
  )
) {}

/**
 * **Example** (Recognize archive-changed-during-copy rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveChangedDuringCopyRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveChangedDuringCopyRecord.fields.recordType)
 * strictEqual(accepts("archive-changed-during-copy"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveChangedDuringCopyRecord extends S.Opaque<
  ArchiveChangedDuringCopyRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    attemptId: AttemptId,
    destinationRelativePath: RelativePath,
    objectId: ObjectId,
    postCopySource: SourceStat,
    preCopySource: SourceStat,
    recordedAt: RecordedAt,
    recordType: S.tag("archive-changed-during-copy"),
    runId: RunId,
    schemaVersion: SchemaVersion,
    sourceLabel: S.NonEmptyString,
    sourceRelativePath: RelativePath
  }).pipe(
    $I.annoteSchema("ArchiveChangedDuringCopyRecord", {
      description: "Rejected copy attempt whose source size or modification time changed while bytes were streaming."
    })
  )
) {}

const ArchiveFailureKind = LiteralKit([
  "capacity-denied",
  "hash-mismatch",
  "source-manifest-mismatch",
  "unreadable",
  "unsupported-object"
]).pipe(
  $I.annoteSchema("ArchiveFailureKind", {
    description: "Fail-closed preservation outcome that cannot become PASS without a later successful attempt."
  })
)

/**
 * **Example** (Recognize archive-failure rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveFailureRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveFailureRecord.fields.recordType)
 * strictEqual(accepts("archive-failure"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveFailureRecord extends S.Opaque<ArchiveFailureRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    approved: S.Boolean,
    failureKind: ArchiveFailureKind,
    message: S.NonEmptyString,
    objectId: ObjectId,
    recordedAt: RecordedAt,
    recordType: S.tag("archive-failure"),
    runId: RunId,
    schemaVersion: SchemaVersion,
    sourceLabel: S.NonEmptyString,
    sourceRelativePath: RelativePath
  }).pipe(
    $I.annoteSchema("ArchiveFailureRecord", {
      description: "Terminal preservation failure with explicit approval state."
    })
  )
) {}

const InheritedLossCategory = LiteralKit([
  "collector-error",
  "missing-recycle-payload",
  "mutated-destination",
  "stripped-filesystem-metadata",
  "operator-deleted-noise"
]).pipe(
  $I.annoteSchema("InheritedLossCategory", {
    description: "Ratified opening-loss class carried without a recovery claim."
  })
)

/**
 * **Example** (Recognize inherited-loss rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { InheritedLossRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(InheritedLossRecord.fields.recordType)
 * strictEqual(accepts("inherited-loss"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class InheritedLossRecord extends S.Opaque<InheritedLossRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    approved: S.tag(true),
    category: InheritedLossCategory,
    count: S.Natural,
    recordedAt: RecordedAt,
    recordType: S.tag("inherited-loss"),
    runId: RunId,
    schemaVersion: SchemaVersion
  }).pipe(
    $I.annoteSchema("InheritedLossRecord", {
      description: "Operator-ratified inherited-loss opening balance recorded without claiming byte recovery."
    })
  )
) {}

/**
 * **Example** (Recognize archive-manifest-seal rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveManifestSealRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveManifestSealRecord.fields.recordType)
 * strictEqual(accepts("archive-manifest-seal"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveManifestSealRecord extends S.Opaque<ArchiveManifestSealRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    manifestSha256: Sha256Hex,
    recordCount: S.Natural,
    recordedAt: RecordedAt,
    recordType: S.tag("archive-manifest-seal"),
    runId: RunId,
    schemaVersion: SchemaVersion
  }).pipe(
    $I.annoteSchema("ArchiveManifestSealRecord", {
      description: "Digest and row count covering the exact manifest bytes before this terminal seal row."
    })
  )
) {}

/**
 * Append-only preservation ledger row.
 *
 * **Example** (Inspect preservation record cases)
 *
 * ```ts
 * import { ArchiveLedgerRecord } from "@beep/corpus-restore"
 *
 * console.log(Object.keys(ArchiveLedgerRecord.cases).includes("archive-file-pass")) // true
 * ```
 *
 * @category schemas
 */
export const ArchiveLedgerRecord = S.Union([
  ArchiveChangedDuringCopyRecord,
  ArchiveDirectoryPassRecord,
  ArchiveFailureRecord,
  ArchiveFilePassRecord,
  ArchiveManifestSealRecord,
  ArchivePreflightRecord,
  InheritedLossRecord
]).pipe(
  S.toTaggedUnion("recordType"),
  $I.annoteSchema("ArchiveLedgerRecord", {
    description: "Schema-versioned preflight, attempt, terminal, inherited-loss, and seal rows for preservation."
  })
)

/**
 * Decoded append-only preservation ledger row.
 *
 * @see {@link ArchiveLedgerRecord} for the tagged runtime schema and record cases.
 * @category models
 */
export type ArchiveLedgerRecord = typeof ArchiveLedgerRecord.Type

/**
 * Encodes one preservation row as a JSONL line.
 *
 * **Example** (Reference preservation encoder)
 *
 * ```ts
 * import { encodeArchiveLedgerRecordJson } from "@beep/corpus-restore"
 *
 * console.log(typeof encodeArchiveLedgerRecordJson) // "function"
 * ```
 *
 * @category codecs
 */
export const encodeArchiveLedgerRecordJson = JsonStringCodec(ArchiveLedgerRecord).encode

/**
 * Decodes one preservation JSONL line.
 *
 * **Example** (Reference preservation decoder)
 *
 * ```ts
 * import { decodeArchiveLedgerRecordJson } from "@beep/corpus-restore"
 *
 * console.log(typeof decodeArchiveLedgerRecordJson) // "function"
 * ```
 *
 * @category codecs
 */
export const decodeArchiveLedgerRecordJson = JsonStringCodec(ArchiveLedgerRecord).decode

const VerificationFailureKind = LiteralKit([
  "digest-mismatch",
  "duplicate-object",
  "manifest-corrupt",
  "manifest-unsealed",
  "missing-destination",
  "unapproved-terminal"
]).pipe(
  $I.annoteSchema("VerificationFailureKind", {
    description: "Independent archive verification failure classification."
  })
)

/**
 * **Example** (Recognize verification-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveVerificationPassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveVerificationPassRecord.fields.recordType)
 * strictEqual(accepts("verification-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveVerificationPassRecord extends S.Opaque<
  ArchiveVerificationPassRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    destinationRelativePath: RelativePath,
    objectId: ObjectId,
    recordType: S.tag("verification-pass"),
    sha256: Sha256Hex,
    sizeBytes: S.Natural
  }).pipe(
    $I.annoteSchema("ArchiveVerificationPassRecord", {
      description: "Fresh-process destination byte verification PASS for one terminal archive object."
    })
  )
) {}

/**
 * **Example** (Recognize verification-failure rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { ArchiveVerificationFailureRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(ArchiveVerificationFailureRecord.fields.recordType)
 * strictEqual(accepts("verification-failure"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class ArchiveVerificationFailureRecord extends S.Opaque<
  ArchiveVerificationFailureRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    failureKind: VerificationFailureKind,
    message: S.NonEmptyString,
    objectId: ObjectId,
    recordType: S.tag("verification-failure")
  }).pipe(
    $I.annoteSchema("ArchiveVerificationFailureRecord", {
      description: "Fresh-process archive verification failure for one object or manifest invariant."
    })
  )
) {}

/**
 * **Example** (Inspect verification cases)
 *
 * ```ts
 * import { ArchiveVerificationRecord } from "@beep/corpus-restore"
 *
 * console.log(Object.keys(ArchiveVerificationRecord.cases).length) // 2
 * ```
 *
 * @category schemas
 */
export const ArchiveVerificationRecord = S.Union([
  ArchiveVerificationFailureRecord,
  ArchiveVerificationPassRecord
]).pipe(
  S.toTaggedUnion("recordType"),
  $I.annoteSchema("ArchiveVerificationRecord", {
    description: "PASS or fail-closed row produced by an independent archive verifier."
  })
)

/**
 * Decoded independent verification row for one preserved object.
 *
 * @see {@link ArchiveVerificationRecord} for the tagged runtime schema and record cases.
 * @category models
 */
export type ArchiveVerificationRecord = typeof ArchiveVerificationRecord.Type

/**
 * Encode one independent archive-verification row as JSON.
 *
 * **Example** (Encode a verification failure)
 *
 * ```ts
 * import { ArchiveVerificationRecord, encodeArchiveVerificationRecordJson } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const row = ArchiveVerificationRecord.cases["verification-failure"].make({
 *   failureKind: "manifest-unsealed",
 *   message: "The preservation ledger has no terminal seal.",
 *   objectId: "manifest",
 *   recordType: "verification-failure"
 * })
 * console.log(Effect.isEffect(encodeArchiveVerificationRecordJson(row))) // true
 * ```
 *
 * @category codecs
 */
export const encodeArchiveVerificationRecordJson = JsonStringCodec(ArchiveVerificationRecord).encode

/**
 * Summary returned by preservation, verification, and transformation families.
 *
 * **Example** (Build a passing family summary)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationRunSummary } from "@beep/corpus-restore"
 *
 * const summary = RestorationRunSummary.make({
 *   elapsedMillis: S.Natural.make(10),
 *   exceptionCount: S.Natural.make(0),
 *   family: "preservation",
 *   inputBytes: S.Natural.make(4),
 *   outputBytes: S.Natural.make(4),
 *   passCount: S.Natural.make(1),
 *   sourceCount: S.Natural.make(1),
 *   unapprovedCount: S.Natural.make(0)
 * })
 * console.log(summary.passCount) // 1
 * ```
 *
 * @category models
 */
export class RestorationRunSummary extends S.Opaque<RestorationRunSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    elapsedMillis: S.Natural,
    exceptionCount: S.Natural,
    family: RestorationFamily,
    inputBytes: S.Natural,
    outputBytes: S.Natural,
    passCount: S.Natural,
    sourceCount: S.Natural,
    unapprovedCount: S.Natural
  }).pipe(
    $I.annoteSchema("RestorationRunSummary", {
      description: "Aggregate-only terminal counts and byte/time measurements for one acceptance family."
    })
  )
) {}

/**
 * Immutable reconciled acceptance record for one preservation or transformation family.
 *
 * **Example** (Build a reconciled acceptance record)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationAcceptanceRecord } from "@beep/corpus-restore"
 * import { Sha256Hex } from "@beep/schema"
 *
 * const record = RestorationAcceptanceRecord.make({
 *   evidenceSha256: Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   elapsedMillis: S.Natural.make(1),
 *   exceptionCount: S.Natural.make(0),
 *   expectedTerminalCount: S.Natural.make(1),
 *   family: "preservation",
 *   inputBytes: S.Natural.make(4),
 *   outputTreeSha256: Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   outputBytes: S.Natural.make(4),
 *   passCount: S.Natural.make(1),
 *   preservationRunId: "preservation-1",
 *   preservationSealSha256: Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 *   recordedAt: "2026-08-27T00:00:00.000Z",
 *   runLabel: "restoration-1",
 *   schemaVersion: "oppold-corpus-restoration/v1",
 *   sourceCount: S.Natural.make(1),
 *   status: "pass",
 *   terminalCount: S.Natural.make(1),
 *   unapprovedCount: 0
 * })
 * console.log(record.status) // "pass"
 * ```
 *
 * @category models
 */
export class RestorationAcceptanceRecord extends S.Opaque<
  RestorationAcceptanceRecord,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    evidenceSha256: Sha256Hex,
    elapsedMillis: S.Natural,
    exceptionCount: S.Natural,
    expectedTerminalCount: S.Natural,
    family: RestorationFamily,
    inputBytes: S.Natural,
    mailScope: S.optionalKey(MailRestorationScope),
    outputBytes: S.Natural,
    outputTreeSha256: Sha256Hex,
    passCount: S.Natural,
    preservationRunId: RunId,
    preservationSealSha256: Sha256Hex,
    recordedAt: RecordedAt,
    runLabel: RunLabel,
    schemaVersion: SchemaVersion,
    sourceCount: S.Natural,
    status: S.tag("pass"),
    terminalCount: S.Natural,
    transformationRunId: S.optionalKey(RunId),
    unapprovedCount: S.tag(0)
  }).pipe(
    $I.annoteSchema("RestorationAcceptanceRecord", {
      description: "Separate immutable PASS record emitted only after one family ledger independently reconciles."
    })
  )
) {}

/**
 * Encode one reconciled acceptance record as JSON.
 *
 * **Example** (Encode preservation acceptance)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RestorationAcceptanceRecord, encodeRestorationAcceptanceRecordJson } from "@beep/corpus-restore"
 * import { Sha256Hex } from "@beep/schema"
 * import * as Effect from "effect/Effect";
 * const digest = Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const row = RestorationAcceptanceRecord.make({
 *   evidenceSha256: digest,
 *   elapsedMillis: S.Natural.make(1),
 *   exceptionCount: S.Natural.make(0),
 *   expectedTerminalCount: S.Natural.make(1),
 *   family: "preservation",
 *   inputBytes: S.Natural.make(4),
 *   outputBytes: S.Natural.make(4),
 *   outputTreeSha256: digest,
 *   passCount: S.Natural.make(1),
 *   preservationRunId: "preservation-1",
 *   preservationSealSha256: digest,
 *   recordedAt: "2026-08-27T00:00:00.000Z",
 *   runLabel: "restoration-1",
 *   schemaVersion: "oppold-corpus-restoration/v1",
 *   sourceCount: S.Natural.make(1),
 *   status: "pass",
 *   terminalCount: S.Natural.make(1),
 *   unapprovedCount: 0
 * })
 * console.log(Effect.isEffect(encodeRestorationAcceptanceRecordJson(row))) // true
 * ```
 *
 * @category codecs
 */
export const encodeRestorationAcceptanceRecordJson = JsonStringCodec(RestorationAcceptanceRecord).encode

/**
 * Decode one reconciled acceptance JSON object.
 *
 * **Example** (Decode an invalid acceptance safely)
 *
 * ```ts
 * import { decodeRestorationAcceptanceRecordJson } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const decoded = decodeRestorationAcceptanceRecordJson("{}")
 * console.log(Effect.isEffect(decoded)) // true
 * ```
 *
 * @category codecs
 */
export const decodeRestorationAcceptanceRecordJson = JsonStringCodec(RestorationAcceptanceRecord).decode

const MailExceptionKind = LiteralKit(["codepage", "corrupt", "engine-failure", "password", "unsupported-family"]).pipe(
  $I.annoteSchema("MailExceptionKind", {
    description: "Explicit mail store exception or non-PST family disposition."
  })
)

const MailDisposition = LiteralKit(["defer", "process", "quarantine"]).pipe(
  $I.annoteSchema("MailDisposition", {
    description: "Explicit terminal handling decision for a non-PST mail family."
  })
)

/**
 * **Example** (Recognize family-run-start rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyRunStartRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyRunStartRecord.fields.recordType)
 * strictEqual(accepts("family-run-start"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyRunStartRecord extends S.Class<FamilyRunStartRecord, { readonly brand: unique symbol }>(
  $I`FamilyRunStartRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    expectedCount: S.Natural,
    family: TransformationFamily,
    mailScope: S.optionalKey(MailRestorationScope),
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    policySha256: Sha256Hex,
    recordType: S.tag("family-run-start")
  },
  $I.annote("FamilyRunStartRecord", {
    description:
      "Durable family clock, denominator, and resource contract reused unchanged by every restart of one transformation run."
  })
) {}

/**
 * **Example** (Recognize family-attempt-start rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyAttemptStartRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyAttemptStartRecord.fields.recordType)
 * strictEqual(accepts("family-attempt-start"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyAttemptStartRecord extends S.Class<FamilyAttemptStartRecord, { readonly brand: unique symbol }>(
  $I`FamilyAttemptStartRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    family: TransformationFamily,
    inputBytes: S.Natural,
    mailScope: S.optionalKey(MailRestorationScope),
    recordType: S.tag("family-attempt-start"),
    retryOrdinal: S.Natural,
    sourceId: ObjectId,
    sourceSha256: Sha256Hex
  },
  $I.annote("FamilyAttemptStartRecord", {
    description:
      "Durable source-bound checkpoint written before one transformation candidate may create retained output."
  })
) {}

/**
 * **Example** (Recognize family-attempt-interrupted rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyAttemptInterruptedRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyAttemptInterruptedRecord.fields.recordType)
 * strictEqual(accepts("family-attempt-interrupted"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyAttemptInterruptedRecord extends S.Class<
  FamilyAttemptInterruptedRecord,
  { readonly brand: unique symbol }
>($I`FamilyAttemptInterruptedRecord`)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    disposition: S.tag("retained-for-retry"),
    family: TransformationFamily,
    mailScope: S.optionalKey(MailRestorationScope),
    recordType: S.tag("family-attempt-interrupted"),
    retainedOutputBytes: S.Natural,
    retainedOutputRelativePath: RelativePath,
    retainedOutputSha256: Sha256Hex,
    retryOrdinal: S.Natural,
    sourceId: ObjectId
  },
  $I.annote("FamilyAttemptInterruptedRecord", {
    description:
      "Immutable ownership row for canonical interrupted output retained before the same source is retried under a new attempt generation."
  })
) {}

/**
 * **Example** (Recognize mail-store-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { MailStorePassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(MailStorePassRecord.fields.recordType)
 * strictEqual(accepts("mail-store-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class MailStorePassRecord extends S.Class<MailStorePassRecord, { readonly brand: unique symbol }>(
  $I`MailStorePassRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    accountedChildCount: S.Natural,
    attemptId: AttemptId,
    childCount: S.Natural,
    elapsedMillis: S.Natural,
    family: S.tag("mail"),
    inputBytes: S.Natural,
    mailScope: MailRestorationScope,
    objectId: ObjectId,
    outputBytes: S.Natural,
    postProcessSha256: Sha256Hex,
    recordType: S.tag("mail-store-pass"),
    sha256: Sha256Hex,
    warningCount: S.Natural
  },
  $I.annote("MailStorePassRecord", {
    description: "Terminal mail-store PASS with zero unaccounted children and measured amplification."
  })
) {}

/**
 * Message-free original failure evidence retained by the mail terminal catch.
 *
 * **Details**
 *
 * Only fixed classes, numeric budgets and capture status are retained. Messages,
 * process arguments, output, arbitrary driver details and paths are excluded.
 * Existing exception rows may omit this evidence and remain decodable.
 *
 * **Example** (Record a nonzero second pass)
 *
 * ```ts import.meta.vitest name="Record a nonzero second pass"
 * import { MailFailureCause } from "@beep/corpus-restore"
 *
 * const cause = MailFailureCause.cases.TikaSecondPassFailure.make({
 *   emptyOutput: true, exitCode: 1, truncated: false
 * })
 * cause.exitCode // => 1
 * ```
 *
 * @category diagnostics
 */
export const MailFailureCause = S.TaggedUnion({
  AttachmentRepairElapsedBudget: {
    attemptElapsedMillis: S.Natural,
    familyElapsedMillis: S.Natural,
    maxElapsedMillis: PosInt,
    maxTotalElapsedMillis: PosInt
  },
  TikaSecondPassFailure: {
    emptyOutput: S.Boolean,
    exitCode: S.Finite,
    truncated: S.Boolean
  },
  FileProcessingOperationError: { reason: FileProcessingOperationErrorReason },
  CaptureCommandTimedOutError: {},
  CapturePipeWedgedError: {},
  CorpusCommandError: {},
  Unknown: {}
}).pipe(
  $I.annoteSchema("MailFailureCause", {
    description: "Allowlisted original mail failure classes and stable fields without corpus-bearing messages or paths."
  })
)

/**
 * Decoded diagnostic evidence for {@link MailFailureCause}.
 *
 * @category type-level
 */
export type MailFailureCause = typeof MailFailureCause.Type

/**
 * **Example** (Recognize mail-store-exception rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { MailStoreExceptionRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(MailStoreExceptionRecord.fields.recordType)
 * strictEqual(accepts("mail-store-exception"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class MailStoreExceptionRecord extends S.Class<MailStoreExceptionRecord, { readonly brand: unique symbol }>(
  $I`MailStoreExceptionRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    approved: S.Boolean,
    attemptId: AttemptId,
    disposition: S.optionalKey(MailDisposition),
    exceptionKind: MailExceptionKind,
    failureCause: S.optionalKey(MailFailureCause),
    family: S.tag("mail"),
    mailScope: MailRestorationScope,
    message: S.NonEmptyString,
    objectId: ObjectId,
    recordType: S.tag("mail-store-exception"),
    retainedOutputBytes: S.Natural,
    retainedOutputSha256: Sha256Hex,
    sourceFamily: LiteralKit(["eml", "msg", "ost", "pst", "residue"])
  },
  $I.annote("MailStoreExceptionRecord", {
    description:
      "Terminal mail-store exception with explicit approval state and a digest covering every retained partial and final output byte."
  })
) {}

/**
 * **Example** (Recognize mail-warning rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { MailWarningRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(MailWarningRecord.fields.recordType)
 * strictEqual(accepts("mail-warning"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class MailWarningRecord extends S.Class<MailWarningRecord, { readonly brand: unique symbol }>(
  $I`MailWarningRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    family: S.tag("mail"),
    mailScope: MailRestorationScope,
    message: S.NonEmptyString,
    objectId: ObjectId,
    recordType: S.tag("mail-warning")
  },
  $I.annote("MailWarningRecord", {
    description: "Bounded engine warning persisted for one mail restoration attempt."
  })
) {}

/**
 * **Example** (Recognize mail-child-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { MailChildPassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(MailChildPassRecord.fields.recordType)
 * strictEqual(accepts("mail-child-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class MailChildPassRecord extends S.Class<MailChildPassRecord, { readonly brand: unique symbol }>(
  $I`MailChildPassRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    childRelativePath: RelativePath,
    engineReported: S.Boolean,
    family: S.tag("mail"),
    mailScope: MailRestorationScope,
    recordType: S.tag("mail-child-pass"),
    sha256: Sha256Hex,
    sizeBytes: S.Natural,
    sourceObjectId: ObjectId
  },
  $I.annote("MailChildPassRecord", {
    description: "Per-child digest and size accounting row for one mail export attempt."
  })
) {}

/**
 * **Example** (Recognize attachment-type-repair rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { AttachmentTypeRepairRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(AttachmentTypeRepairRecord.fields.recordType)
 * strictEqual(accepts("attachment-type-repair"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class AttachmentTypeRepairRecord extends S.Class<AttachmentTypeRepairRecord, { readonly brand: unique symbol }>(
  $I`AttachmentTypeRepairRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    detectedExtension: S.NonEmptyString,
    derivedSha256: S.optionalKey(Sha256Hex),
    derivedRelativePath: RelativePath,
    derivedSizeBytes: S.optionalKey(PosInt),
    family: S.tag("mail"),
    mailScope: MailRestorationScope,
    originalRelativePath: RelativePath,
    recordType: S.tag("attachment-type-repair"),
    repairStatus: LiteralKit(["repaired", "unchanged", "unsupported"]),
    sourceObjectId: ObjectId
  },
  $I.annote("AttachmentTypeRepairRecord", {
    description: "Byte-signature attachment disposition and non-destructive derived path for second-pass extraction."
  })
) {}

const RecycleJoinClass = LiteralKit(["duplicate", "missing-content", "orphan-content", "valid-pair"]).pipe(
  $I.annoteSchema("RecycleJoinClass", {
    description: "Four-class recycle metadata/content join outcome."
  })
)

/**
 * **Example** (Recognize recycle-join rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { RecycleJoinRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(RecycleJoinRecord.fields.recordType)
 * strictEqual(accepts("recycle-join"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class RecycleJoinRecord extends S.Class<RecycleJoinRecord, { readonly brand: unique symbol }>(
  $I`RecycleJoinRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    count: S.Natural,
    family: S.tag("recycle"),
    joinClass: RecycleJoinClass,
    recordType: S.tag("recycle-join"),
    sourceObjectIds: S.Array(ObjectId),
    surfaceId: S.NonEmptyString
  },
  $I.annote("RecycleJoinRecord", {
    description: "Aggregate four-class join count for one recycle volume surface."
  })
) {}

/**
 * **Example** (Recognize recycle-mapping rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { RecycleMappingRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(RecycleMappingRecord.fields.recordType)
 * strictEqual(accepts("recycle-mapping"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class RecycleMappingRecord extends S.Class<RecycleMappingRecord, { readonly brand: unique symbol }>(
  $I`RecycleMappingRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    contentObjectId: ObjectId,
    digest: Sha256Hex,
    family: S.tag("recycle"),
    metadataObjectId: ObjectId,
    originalPath: S.NonEmptyString,
    recordType: S.tag("recycle-mapping"),
    restoredRelativePath: RelativePath,
    surfaceId: S.NonEmptyString
  },
  $I.annote("RecycleMappingRecord", {
    description: "Original path, content digest, restored path, occurrence, and volume identity mapping."
  })
) {}

/**
 * **Example** (Recognize legacy-word-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { LegacyWordPassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(LegacyWordPassRecord.fields.recordType)
 * strictEqual(accepts("legacy-word-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class LegacyWordPassRecord extends S.Class<LegacyWordPassRecord, { readonly brand: unique symbol }>(
  $I`LegacyWordPassRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    attemptId: AttemptId,
    convertedSha256: Sha256Hex,
    engineVersion: S.NonEmptyString,
    family: S.tag("legacy-word"),
    normalizedTextSha256: Sha256Hex,
    originalSha256: Sha256Hex,
    postProcessOriginalSha256: Sha256Hex,
    pageCountDelta: S.Int,
    recordType: S.tag("legacy-word-pass"),
    visualRmse: S.Finite
  },
  $I.annote("LegacyWordPassRecord", {
    description:
      "Distinct-digest legacy-Word conversion PASS with pinned engine and declared text, pagination, and visual measures."
  })
) {}

/**
 * **Example** (Recognize legacy-word-exception rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { LegacyWordExceptionRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(LegacyWordExceptionRecord.fields.recordType)
 * strictEqual(accepts("legacy-word-exception"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class LegacyWordExceptionRecord extends S.Class<LegacyWordExceptionRecord, { readonly brand: unique symbol }>(
  $I`LegacyWordExceptionRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    approved: S.Boolean,
    attemptId: AttemptId,
    exceptionKind: LiteralKit(["conversion-failed", "fidelity-failed", "not-binary-word"]),
    family: S.tag("legacy-word"),
    message: S.NonEmptyString,
    originalSha256: Sha256Hex,
    recordType: S.tag("legacy-word-exception")
  },
  $I.annote("LegacyWordExceptionRecord", {
    description: "Terminal distinct-digest legacy-Word exception with explicit approval state."
  })
) {}

/**
 * **Example** (Recognize family-acceptance-pass rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyAcceptancePassRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyAcceptancePassRecord.fields.recordType)
 * strictEqual(accepts("family-acceptance-pass"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyAcceptancePassRecord extends S.Class<FamilyAcceptancePassRecord, { readonly brand: unique symbol }>(
  $I`FamilyAcceptancePassRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    evidenceSha256: Sha256Hex,
    expectedCount: S.Natural,
    family: TransformationFamily,
    mailScope: S.optionalKey(MailRestorationScope),
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    outputTreeSha256: Sha256Hex,
    recordType: S.tag("family-acceptance-pass"),
    terminalCount: S.Natural,
    unapprovedCount: S.tag(0)
  },
  $I.annote("FamilyAcceptancePassRecord", {
    description: "Reconciled family acceptance record with a complete denominator and zero unapproved rows."
  })
) {}

/**
 * **Example** (Recognize family-acceptance-failure rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyAcceptanceFailureRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyAcceptanceFailureRecord.fields.recordType)
 * strictEqual(accepts("family-acceptance-failure"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyAcceptanceFailureRecord extends S.Class<
  FamilyAcceptanceFailureRecord,
  { readonly brand: unique symbol }
>($I`FamilyAcceptanceFailureRecord`)(
  {
    ...TransformationEvidenceIdentity.fields,
    evidenceSha256: Sha256Hex,
    expectedCount: S.Natural,
    family: TransformationFamily,
    mailScope: S.optionalKey(MailRestorationScope),
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    message: S.NonEmptyString,
    outputTreeSha256: Sha256Hex,
    recordType: S.tag("family-acceptance-failure"),
    terminalCount: S.Natural,
    unapprovedCount: S.Natural
  },
  $I.annote("FamilyAcceptanceFailureRecord", {
    description: "Fail-closed family acceptance record for an incomplete denominator or unapproved terminal row."
  })
) {}

/**
 * **Example** (Recognize family-run-summary rows)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import * as S from "effect/Schema"
 * import { FamilyRunSummaryRecord } from "@beep/corpus-restore/CorpusRestore.schemas"
 *
 * const accepts = S.is(FamilyRunSummaryRecord.fields.recordType)
 * strictEqual(accepts("family-run-summary"), true)
 * strictEqual(accepts("unknown"), false)
 * ```
 *
 * @category models
 */
export class FamilyRunSummaryRecord extends S.Class<FamilyRunSummaryRecord, { readonly brand: unique symbol }>(
  $I`FamilyRunSummaryRecord`
)(
  {
    ...TransformationEvidenceIdentity.fields,
    elapsedMillis: S.Natural,
    exceptionCount: S.Natural,
    family: TransformationFamily,
    inputBytes: S.Natural,
    mailScope: S.optionalKey(MailRestorationScope),
    maxTotalElapsedMillis: PosInt,
    maxTotalOutputBytes: PosInt,
    outputTreeSha256: Sha256Hex,
    outputBytes: S.Natural,
    passCount: S.Natural,
    recordType: S.tag("family-run-summary"),
    sourceCount: S.Natural,
    unapprovedCount: S.Natural
  },
  $I.annote("FamilyRunSummaryRecord", {
    description: "Measured aggregate summary paired with one transformation-family acceptance row."
  })
) {}

/**
 * Append-only checkpoint, terminal, or acceptance row for one transformation family.
 *
 * **Example** (Inspect transformation cases)
 *
 * ```ts
 * import { TransformationLedgerRecord } from "@beep/corpus-restore"
 *
 * console.log(Object.keys(TransformationLedgerRecord.cases).includes("mail-store-pass")) // true
 * ```
 *
 * @category schemas
 */
export const TransformationLedgerRecord = S.Union([
  AttachmentTypeRepairRecord,
  FamilyAcceptanceFailureRecord,
  FamilyAcceptancePassRecord,
  FamilyAttemptInterruptedRecord,
  FamilyAttemptStartRecord,
  FamilyRunStartRecord,
  FamilyRunSummaryRecord,
  LegacyWordExceptionRecord,
  LegacyWordPassRecord,
  MailChildPassRecord,
  MailStoreExceptionRecord,
  MailStorePassRecord,
  MailWarningRecord,
  RecycleJoinRecord,
  RecycleMappingRecord
]).pipe(
  S.toTaggedUnion("recordType"),
  $I.annoteSchema("TransformationLedgerRecord", {
    description: "Schema-versioned start, interruption, terminal, mapping, and acceptance rows for bounded families."
  })
)

/**
 * Decoded run-bound transformation ledger row.
 *
 * @see {@link TransformationLedgerRecord} for the tagged runtime schema and record cases.
 * @category models
 */
export type TransformationLedgerRecord = typeof TransformationLedgerRecord.Type

/**
 * Encodes one transformation ledger row as JSON.
 *
 * **Example** (Reference transformation encoder)
 *
 * ```ts
 * import { encodeTransformationLedgerRecordJson } from "@beep/corpus-restore"
 *
 * console.log(typeof encodeTransformationLedgerRecordJson) // "function"
 * ```
 *
 * @category codecs
 */
export const encodeTransformationLedgerRecordJson = JsonStringCodec(TransformationLedgerRecord).encode

/**
 * Decodes one transformation ledger JSON line.
 *
 * **Example** (Reference transformation decoder)
 *
 * ```ts
 * import { decodeTransformationLedgerRecordJson } from "@beep/corpus-restore"
 *
 * console.log(typeof decodeTransformationLedgerRecordJson) // "function"
 * ```
 *
 * @category codecs
 */
export const decodeTransformationLedgerRecordJson = JsonStringCodec(TransformationLedgerRecord).decode
