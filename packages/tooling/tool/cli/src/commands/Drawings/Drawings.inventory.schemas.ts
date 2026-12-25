/**
 * Inventory schemas of a design-figure drawing judge (`qa-inventory/v1`).
 *
 * **Details**
 *
 * The judge answers with JSON only, and `drawings judge-ingest` decodes that
 * JSON here before it writes `inventory.json`. {@link QaInventory} checks that
 * `requiredCount` equals the number of P0 and P1 findings, so a miscounted
 * verdict fails to decode.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit, SchemaUtils } from "@beep/schema";
import { A } from "@beep/utils";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as S from "effect/Schema";
import type * as AST from "effect/SchemaAST";

const $I = $RepoCliId.create("commands/Drawings/Drawings.inventory.schemas");

/**
 * **Example** (Make sequence number)
 *
 * ```ts
 * import { SequenceNumber } from "@beep/repo-cli/commands/Drawings"
 * const seq = SequenceNumber.make(1)
 * console.log(seq)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const SequenceNumber = S.Int.check(
  S.isGreaterThanOrEqualTo(
    0,
    $I.annote("SequenceNumberMinimumCheck", {
      title: "Sequence Number Minimum",
      description: "Witness event sequence numbers are non-negative integers.",
      message: "Expected a non-negative sequence number",
    })
  )
).pipe(
  $I.annoteSchema("SequenceNumber", {
    description: "Monotonically increasing witness event sequence number.",
  })
);

/**
 * **Example** (Type sequence number value)
 *
 * ```ts
 * import { SequenceNumber } from "@beep/repo-cli/commands/Drawings"
 * import type { SequenceNumber as SequenceNumberValue } from "@beep/repo-cli/commands/Drawings"
 * const seq: SequenceNumberValue = SequenceNumber.make(1)
 * console.log(seq)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type SequenceNumber = typeof SequenceNumber.Type;

/**
 * **Example** (Make first round number)
 *
 * ```ts
 * import { RoundNumber } from "@beep/repo-cli/commands/Drawings"
 * const round = RoundNumber.make(1)
 * console.log(round)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RoundNumber = S.Int.check(
  S.isGreaterThanOrEqualTo(
    1,
    $I.annote("RoundNumberMinimumCheck", {
      title: "Round Number Minimum",
      description: "QA round numbers are one-based positive integers.",
      message: "Expected a positive round number",
    })
  )
).pipe(
  $I.annoteSchema("RoundNumber", {
    description: "One-based QA round number.",
  })
);

/**
 * **Example** (Type annotated round number)
 *
 * ```ts
 * import { RoundNumber } from "@beep/repo-cli/commands/Drawings"
 * import type { RoundNumber as RoundNumberValue } from "@beep/repo-cli/commands/Drawings"
 * const round: RoundNumberValue = RoundNumber.make(2)
 * console.log(round)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type RoundNumber = typeof RoundNumber.Type;

/**
 * **Details**
 *
 * `P0` blocks the round, `P1` must be fixed before the review closes, and `P2`
 * is polish that never counts toward the required total.
 *
 * **Example** (Test severity membership)
 *
 * ```ts
 * import { QaSeverity } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(QaSeverity.is.P0("P0")) // true
 * console.log(QaSeverity.literals.length) // 3
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const QaSeverity = LiteralKit(["P0", "P1", "P2"]).pipe(
  $I.annoteSchema("QaSeverity", {
    description: "Severity domain of a vision-judge finding.",
  })
);

/**
 * **Example** (Type a severity value)
 *
 * ```ts
 * import type { QaSeverity } from "@beep/repo-cli/commands/Drawings"
 *
 * const severity: QaSeverity = "P1"
 * console.log(severity)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QaSeverity = typeof QaSeverity.Type;

/**
 * **Details**
 *
 * A drawing review uses only the members of {@link DrawingQaLens}. The other
 * lenses decode too, so `drawings judge-ingest` can name the lens it refuses.
 *
 * **Example** (Check lens membership)
 *
 * ```ts
 * import { QaLens } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(QaLens.is["view-agreement"]("view-agreement")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const QaLens = LiteralKit([
  "affordance",
  "cancel-reset",
  "contrast",
  "cursor-affordance",
  "drag-ghost",
  "drop-preview",
  "extraneous-detail",
  "feature-presence",
  "floating-chrome",
  "focus-ring",
  "frame-discontinuity",
  "hover-latency",
  "legibility",
  "orientation",
  "overflow",
  "proportions",
  "selection-smear",
  "shading-legibility",
  "sheet-compliance",
  "transition-timing",
  "view-agreement",
  "visual-hierarchy",
]).pipe(
  $I.annoteSchema("QaLens", {
    description: "Static and motion review lenses a vision-judge finding can be attributed to.",
  })
);

/**
 * **Example** (Type a lens value)
 *
 * ```ts
 * import type { QaLens } from "@beep/repo-cli/commands/Drawings"
 *
 * const lens: QaLens = "orientation"
 * console.log(lens)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QaLens = typeof QaLens.Type;

/**
 * Repository-relative path of the drawing judge prompt.
 *
 * **Example** (Read the template path)
 *
 * ```ts
 * import { DRAWING_JUDGE_PROMPT_TEMPLATE } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(DRAWING_JUDGE_PROMPT_TEMPLATE)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DRAWING_JUDGE_PROMPT_TEMPLATE = "packages/tooling/tool/cli/src/commands/Drawings/drawing-judge-prompt.md";

/**
 * Lenses of the design-figure drawing rubric, the ones the prompt at
 * {@link DRAWING_JUDGE_PROMPT_TEMPLATE} names.
 *
 * **Example** (Drawing lenses)
 *
 * ```ts
 * import { DrawingQaLens } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(DrawingQaLens.literals.includes("view-agreement")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const DrawingQaLens = QaLens.pick([
  "extraneous-detail",
  "feature-presence",
  "orientation",
  "shading-legibility",
  "sheet-compliance",
  "view-agreement",
]);

/**
 * **Example** (Count evidence kind options)
 *
 * ```ts
 * import { QaEvidenceKind } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(QaEvidenceKind.literals.length) // 5
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const QaEvidenceKind = LiteralKit(["clip", "frame", "screenshot", "sheet", "strip"]).pipe(
  $I.annoteSchema("QaEvidenceKind", {
    description: "Artifact kinds a vision-judge finding can cite as evidence.",
  })
);

/**
 * **Example** (Type an evidence kind)
 *
 * ```ts
 * import type { QaEvidenceKind } from "@beep/repo-cli/commands/Drawings"
 *
 * const kind: QaEvidenceKind = "sheet"
 * console.log(kind)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QaEvidenceKind = typeof QaEvidenceKind.Type;

/**
 * **Example** (Validate zero-padded ordinal)
 *
 * ```ts
 * import { QaFindingOrdinal } from "@beep/repo-cli/commands/Drawings"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(QaFindingOrdinal)("07")) // true
 * console.log(S.is(QaFindingOrdinal)("7")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const QaFindingOrdinal = S.String.check(
  S.isPattern(
    /^[0-9]{2}$/,
    $I.annote("QaFindingOrdinalPatternCheck", {
      title: "Qa Finding Ordinal Pattern",
      description: "Finding ordinals are zero-padded two-digit numbers.",
      message: "Expected a zero-padded two-digit finding ordinal",
    })
  )
).pipe(
  $I.annoteSchema("QaFindingOrdinal", {
    description: "Zero-padded two-digit ordinal inside a finding identifier.",
  })
);

/**
 * **Example** (Validate finding id format)
 *
 * ```ts
 * import { QaFindingId } from "@beep/repo-cli/commands/Drawings"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(QaFindingId)("R3-01")) // true
 * console.log(S.is(QaFindingId)("R3-1")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const QaFindingId = S.TemplateLiteral(["R", RoundNumber, "-", QaFindingOrdinal]).pipe(
  S.brand("QaFindingId"),
  $I.annoteSchema("QaFindingId", {
    description: "Branded R<round>-<nn> identifier of one vision-judge finding.",
  })
);

/**
 * **Example** (Make branded finding id)
 *
 * ```ts
 * import { QaFindingId } from "@beep/repo-cli/commands/Drawings"
 * import type { QaFindingId as QaFindingIdValue } from "@beep/repo-cli/commands/Drawings"
 *
 * const id: QaFindingIdValue = QaFindingId.make("R2-04")
 * console.log(id)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type QaFindingId = typeof QaFindingId.Type;

/**
 * **Details**
 *
 * `path` is relative to the pack folder, so an inventory stays valid when the
 * folder moves.
 *
 * **Example** (Construct evidence reference)
 *
 * ```ts
 * import { QaEvidenceRef } from "@beep/repo-cli/commands/Drawings"
 *
 * const evidence = QaEvidenceRef.make({
 *   eventIds: [],
 *   kind: "sheet",
 *   path: "sheets/fig-1.png"
 * })
 * console.log(evidence.path)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QaEvidenceRef extends S.Opaque<QaEvidenceRef, { readonly brand: unique symbol }>()(
  S.Struct({
    eventIds: S.Array(SequenceNumber).pipe(
      $I.annoteKey("QaEvidenceRef.eventIds", {
        description: "Witness sequence numbers this artifact corresponds to; may be empty.",
      })
    ),
    frameRange: S.OptionFromOptionalKey(S.Tuple([S.Int, S.Int])).pipe(
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("QaEvidenceRef.frameRange", {
        description: "Inclusive first/last frame indexes inside a strip or sheet, when relevant.",
      })
    ),
    kind: QaEvidenceKind.pipe(
      $I.annoteKey("QaEvidenceRef.kind", {
        description: "Artifact kind being cited.",
      })
    ),
    path: S.String.pipe(
      $I.annoteKey("QaEvidenceRef.path", {
        description: "Round-relative path of the cited artifact.",
      })
    ),
  }).pipe(
    $I.annoteSchema("QaEvidenceRef", {
      description: "One artifact a vision-judge finding points at, with correlated witness events.",
    })
  )
) {}

/**
 * **Example** (Construct judge reference)
 *
 * ```ts
 * import { QaJudgeRef } from "@beep/repo-cli/commands/Drawings"
 *
 * const judge = QaJudgeRef.make({ effort: "inherited", model: "vision-judge" })
 * console.log(judge.model)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QaJudgeRef extends S.Opaque<QaJudgeRef, { readonly brand: unique symbol }>()(
  S.Struct({
    effort: S.String.pipe(
      $I.annoteKey("QaJudgeRef.effort", {
        description: "Reasoning effort the judge ran at.",
      })
    ),
    model: S.String.pipe(
      $I.annoteKey("QaJudgeRef.model", {
        description: "Model identifier that judged the round.",
      })
    ),
  }).pipe(
    $I.annoteSchema("QaJudgeRef", {
      description: "The judge run that produced a QA inventory.",
    })
  )
) {}

/**
 * **Example** (Construct a full finding)
 *
 * ```ts
 * import { QaEvidenceRef, QaFinding, QaFindingId } from "@beep/repo-cli/commands/Drawings"
 * import * as O from "effect/Option"
 *
 * const finding = QaFinding.make({
 *   evidence: [
 *     QaEvidenceRef.make({ eventIds: [], frameRange: O.none(), kind: "sheet", path: "sheets/fig-1.png" })
 *   ],
 *   fix: "Flip the tab rotation sign in the spec",
 *   id: QaFindingId.make("R2-01"),
 *   lens: "orientation",
 *   repro: "Compare FIG. 1 and FIG. 5",
 *   resolvedInRound: O.none(),
 *   severity: "P0",
 *   title: "Tab folds up in FIG. 5 but down in FIG. 1"
 * })
 * console.log(finding.severity)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QaFinding extends S.Opaque<QaFinding, { readonly brand: unique symbol }>()(
  S.Struct({
    evidence: S.NonEmptyArray(QaEvidenceRef).pipe(
      $I.annoteKey("QaFinding.evidence", {
        description: "Artifacts backing the finding; a finding without evidence is not a finding.",
      })
    ),
    fix: S.String.pipe(
      $I.annoteKey("QaFinding.fix", {
        description: "Concrete change suggestion.",
      })
    ),
    id: QaFindingId.pipe(
      $I.annoteKey("QaFinding.id", {
        description: "Round-scoped finding identifier.",
      })
    ),
    lens: QaLens.pipe(
      $I.annoteKey("QaFinding.lens", {
        description: "Review lens the finding was seen through.",
      })
    ),
    repro: S.String.pipe(
      $I.annoteKey("QaFinding.repro", {
        description: "Gesture and timing needed to reproduce the defect.",
      })
    ),
    resolvedInRound: S.OptionFromOptionalKey(RoundNumber).pipe(
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("QaFinding.resolvedInRound", {
        description: "Round that closed the finding, when a later round confirmed the fix.",
      })
    ),
    severity: QaSeverity.pipe(
      $I.annoteKey("QaFinding.severity", {
        description: "Finding severity.",
      })
    ),
    title: S.String.pipe(
      $I.annoteKey("QaFinding.title", {
        description: "One-line summary of the defect.",
      })
    ),
  }).pipe(
    $I.annoteSchema("QaFinding", {
      description: "One vision-judge finding with its evidence, reproduction, and fix.",
    })
  )
) {}

/**
 * Whether a finding counts toward the required (blocking) total.
 *
 * **Example** (Classify required severities)
 *
 * ```ts
 * import { isRequiredSeverity } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(isRequiredSeverity("P1")) // true
 * console.log(isRequiredSeverity("P2")) // false
 * ```
 *
 * @param severity - Severity to classify.
 * @returns True for P0 and P1, false for P2.
 * @category predicates
 * @since 0.0.0
 */
export const isRequiredSeverity = (severity: QaSeverity): boolean =>
  QaSeverity.match(severity, {
    P0: () => true,
    P1: () => true,
    P2: () => false,
  });

/**
 * Counts the findings that must be fixed before a drawing review can close.
 *
 * **Example** (Count empty findings list)
 *
 * ```ts
 * import { requiredFindingCount } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(requiredFindingCount([])) // 0
 * ```
 *
 * @param findings - Findings to count, in any order.
 * @returns How many findings carry a required severity.
 * @category utilities
 * @since 0.0.0
 */
export const requiredFindingCount = (findings: ReadonlyArray<{ readonly severity: QaSeverity }>): number =>
  A.length(A.filter(findings, (finding) => isRequiredSeverity(finding.severity)));

const RequiredCountCoherenceCheck = S.makeFilter(
  (inventory: {
    readonly findings: ReadonlyArray<{ readonly severity: QaSeverity }>;
    readonly requiredCount: number;
  }) => inventory.requiredCount === requiredFindingCount(inventory.findings),
  $I.annote("RequiredCountCoherenceCheck", {
    title: "Required Count Coherence",
    description: "requiredCount must equal the number of P0 and P1 findings.",
    message: "requiredCount disagrees with the P0/P1 findings in the inventory",
  })
);

/**
 * **Example** (Construct empty inventory)
 *
 * ```ts
 * import { QaInventory, QaJudgeRef } from "@beep/repo-cli/commands/Drawings"
 *
 * const inventory = QaInventory.make({
 *   findings: [],
 *   judge: QaJudgeRef.make({ effort: "inherited", model: "vision-judge" }),
 *   requiredCount: 0,
 *   round: 2,
 *   schemaVersion: "qa-inventory/v1",
 *   sessionRef: "../../manifest.json"
 * })
 * console.log(inventory.requiredCount) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QaInventory extends S.Opaque<QaInventory, { readonly brand: unique symbol }>()(
  S.Struct({
    findings: S.Array(QaFinding).pipe(
      $I.annoteKey("QaInventory.findings", {
        description: "Findings the judge produced, ordered by severity.",
      })
    ),
    judge: QaJudgeRef.pipe(
      $I.annoteKey("QaInventory.judge", {
        description: "Judge run that produced the inventory.",
      })
    ),
    requiredCount: S.Int.check(
      S.isGreaterThanOrEqualTo(
        0,
        $I.annote("QaInventoryRequiredCountMinimumCheck", {
          title: "Qa Inventory Required Count Minimum",
          description: "Required counts are zero or greater.",
          message: "Expected a non-negative required count",
        })
      )
    ).pipe(
      $I.annoteKey("QaInventory.requiredCount", {
        description: "Number of P0 and P1 findings; checked against the findings array.",
      })
    ),
    round: RoundNumber.pipe(
      $I.annoteKey("QaInventory.round", {
        description: "QA round the inventory judges.",
      })
    ),
    schemaVersion: S.tag("qa-inventory/v1").pipe(
      $I.annoteKey("QaInventory.schemaVersion", {
        description: "Inventory schema version discriminator.",
      })
    ),
    sessionRef: S.String.pipe(
      $I.annoteKey("QaInventory.sessionRef", {
        description: "Round-relative path of the capture session manifest.",
      })
    ),
  })
    .check(RequiredCountCoherenceCheck)
    .pipe(
      $I.annoteSchema("QaInventory", {
        description: "Schema-validated vision-judge inventory for one QA round.",
      })
    )
) {}

/**
 * Decode an unknown value into a {@link QaInventory}.
 *
 * **Example** (Decode unknown as inventory)
 *
 * ```ts
 * import { decodeQaInventory } from "@beep/repo-cli/commands/Drawings"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(decodeQaInventory({}))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const decodeQaInventory: {
  (options?: AST.ParseOptions): (input: unknown) => Effect.Effect<QaInventory, S.SchemaError>;
  (input: unknown, options?: AST.ParseOptions): Effect.Effect<QaInventory, S.SchemaError>;
} = dual(SchemaUtils.isCodecDataFirst, S.decodeUnknownEffect(QaInventory));

/**
 * **Example** (Count evidence classes)
 *
 * ```ts
 * import { JudgeEvidenceKind } from "@beep/repo-cli/commands/Drawings"
 *
 * console.log(JudgeEvidenceKind.literals.length) // 3
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const JudgeEvidenceKind = LiteralKit(["frame", "screenshot", "sheet"]).pipe(
  $I.annoteSchema("JudgeEvidenceKind", {
    description: "Evidence classes a judge bundle can list.",
  })
);

/**
 * **Example** (Type an evidence class)
 *
 * ```ts
 * import type { JudgeEvidenceKind } from "@beep/repo-cli/commands/Drawings"
 *
 * const kind: JudgeEvidenceKind = "sheet"
 * console.log(kind)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type JudgeEvidenceKind = typeof JudgeEvidenceKind.Type;
