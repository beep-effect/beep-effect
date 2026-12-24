/**
 * Materialization-plan schemas for `beep goals bootstrap`.
 *
 * **Details**
 *
 * A pure compiler maps a decoded {@link BootstrapInput} to a
 * content-addressed {@link MaterializationPlan} that fully describes the
 * intended change, payload bytes included. These schemas are the shared
 * dry-run contract for bootstrap and graduation.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CapabilitySlug, GoalStatus } from "./Goals.schemas.ts";

const $I = $RepoCliId.create("commands/Goals/Bootstrap.schemas");

/**
 * **Details**
 *
 * Reuses the lowercase-segment grammar ratified for capability-slug segments
 * (decision D1) with the packet-slug length budget: lowercase ASCII segments
 * joined by single hyphens, at most 64 characters. Path separators, traversal
 * (`..`), uppercase, whitespace, and the reserved `_template` slug are all
 * rejected at decode rather than by a downstream guard.
 *
 * **Example** (Accept a packet slug and reject traversal)
 *
 * ```ts
 * import { GoalSlug } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(GoalSlug)("knowledge-surface-automation")) // true
 * console.log(S.is(GoalSlug)("../escape")) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GoalSlug = S.String.check(
  S.isPattern(
    /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
    $I.annote("GoalSlugPatternCheck", {
      title: "Goal Slug Pattern",
      description: "Lowercase ASCII slug segments joined by single hyphens.",
      message: "Expected a lowercase goal slug with internal single hyphens only",
    })
  ),
  S.isMaxLength(
    64,
    $I.annote("GoalSlugLengthCheck", {
      title: "Goal Slug Length",
      description: "A goal slug is at most 64 characters.",
      message: "Expected a goal slug with at most 64 characters",
    })
  )
).pipe(
  $I.annoteSchema("GoalSlug", {
    description: "Constrained lowercase goal-packet slug; traversal and the template slug fail the grammar.",
  })
);

/**
 * **Example** (Annotate a slug value)
 *
 * ```ts
 * import type { GoalSlug } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const slug: GoalSlug = "goals-graph"
 * console.log(slug)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type GoalSlug = typeof GoalSlug.Type;

/**
 * **Example** (Narrow a plan mode)
 *
 * ```ts
 * import { PlanMode } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(PlanMode.is.bootstrap("bootstrap")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PlanMode = LiteralKit(["bootstrap"]).pipe(
  $I.annoteSchema("PlanMode", { description: "Which compiler produced this plan." })
);

/**
 * **Example** (Annotate a mode value)
 *
 * ```ts
 * import type { PlanMode } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const mode: PlanMode = "bootstrap"
 * console.log(mode)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PlanMode = typeof PlanMode.Type;

/**
 * **Details**
 *
 * `generated` bytes derive entirely from machine inputs and may be
 * rematerialized; `generated-seed` bytes are written once and human-owned
 * immediately after.
 *
 * **Example** (Narrow an ownership value)
 *
 * ```ts
 * import { PlanOwnership } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(PlanOwnership.is["generated-seed"]("generated-seed")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PlanOwnership = LiteralKit(["generated", "generated-seed"]).pipe(
  $I.annoteSchema("PlanOwnership", { description: "Who owns a path's bytes after materialization." })
);

/**
 * **Example** (Annotate an ownership value)
 *
 * ```ts
 * import type { PlanOwnership } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const ownership: PlanOwnership = "generated"
 * console.log(ownership)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PlanOwnership = typeof PlanOwnership.Type;

/**
 * **Details**
 *
 * `create` writes new bytes; `report` names a follow-up outside the packet that
 * the plan never performs.
 *
 * **Example** (Narrow an action value)
 *
 * ```ts
 * import { PlanAction } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(PlanAction.is.report("report")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PlanAction = LiteralKit(["create", "report"]).pipe(
  $I.annoteSchema("PlanAction", { description: "What the executor would do to one path." })
);

/**
 * **Example** (Annotate an action value)
 *
 * ```ts
 * import type { PlanAction } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const action: PlanAction = "create"
 * console.log(action)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PlanAction = typeof PlanAction.Type;

/**
 * **Example** (Narrow a validation requirement)
 *
 * ```ts
 * import { ValidationRequirement } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(ValidationRequirement.is["manifest-decodes"]("manifest-decodes")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ValidationRequirement = LiteralKit([
  "manifest-decodes",
  "doctor-clean",
  "index-regenerates",
  "goal-md-within-budget",
  "readme-lifecycle-line",
]).pipe(
  $I.annoteSchema("ValidationRequirement", {
    description: "A check the executor must pass against the prospective overlay before publish.",
  })
);

/**
 * **Example** (Annotate a validation value)
 *
 * ```ts
 * import type { ValidationRequirement } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const validation: ValidationRequirement = "doctor-clean"
 * console.log(validation)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type ValidationRequirement = typeof ValidationRequirement.Type;

/**
 * **Example** (Narrow a conflict reason)
 *
 * ```ts
 * import { PlanConflictReason } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(PlanConflictReason.is["slug-exists"]("slug-exists")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PlanConflictReason = LiteralKit(["slug-exists"]).pipe(
  $I.annoteSchema("PlanConflictReason", {
    description: "Why plan compilation failed closed instead of emitting entries.",
  })
);

/**
 * **Example** (Annotate a conflict reason)
 *
 * ```ts
 * import type { PlanConflictReason } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const reason: PlanConflictReason = "slug-exists"
 * console.log(reason)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PlanConflictReason = typeof PlanConflictReason.Type;

/**
 * Ordered goal-phase archetypes the bootstrap compiler expands.
 *
 * **Details**
 *
 * `standard-delivery` expands to the five `goals/_template` phases (Research,
 * Implement, Verify, Yeet, Close); `report-first` expands to the phase-0
 * report shape the knowledge-surface-automation packet itself uses (read-only
 * report, FP eyeball, gated mutation, Yeet, Close). Archetypes are defaults,
 * not a closed set — explicit phase lists stay expressible in later slices.
 *
 * **Example** (Narrow an archetype)
 *
 * ```ts
 * import { PhaseArchetype } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(PhaseArchetype.is["standard-delivery"]("standard-delivery")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PhaseArchetype = LiteralKit(["standard-delivery", "report-first"]).pipe(
  $I.annoteSchema("PhaseArchetype", {
    description: "Named ordered phase shape a bootstrap plan expands into stable-ID phases.",
  })
);

/**
 * **Example** (Annotate an archetype value)
 *
 * ```ts
 * import type { PhaseArchetype } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const archetype: PhaseArchetype = "report-first"
 * console.log(archetype)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PhaseArchetype = typeof PhaseArchetype.Type;

/**
 * **Details**
 *
 * A packet gains these files stage by stage, so any of them can be absent.
 * The bootstrap compiler cites only the ones its caller found on disk.
 *
 * **Example** (Narrow a packet file name)
 *
 * ```ts
 * import { ExplorationPacketFile } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(ExplorationPacketFile.is["BRIEF.md"]("BRIEF.md")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ExplorationPacketFile = LiteralKit(["RESEARCH.md", "DECISIONS.md", "BRIEF.md", "MAP.md"]).pipe(
  $I.annoteSchema("ExplorationPacketFile", {
    description: "Exploration stage artifact a graduated goal's provenance ledger may link.",
  })
);

/**
 * **Example** (Annotate a packet file name)
 *
 * ```ts
 * import type { ExplorationPacketFile } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const file: ExplorationPacketFile = "MAP.md"
 * console.log(file)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type ExplorationPacketFile = typeof ExplorationPacketFile.Type;

/**
 * Lowercase SHA-256 hex digest carried by plan rows and receipts.
 *
 * **Example** (Validate a digest string)
 *
 * ```ts
 * import { PlanDigest } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PlanDigest)("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PlanDigest = S.String.check(
  S.isPattern(
    /^[0-9a-f]{64}$/,
    $I.annote("PlanDigestPatternCheck", {
      title: "Plan Digest Pattern",
      description: "A lowercase 64-character SHA-256 hex digest.",
      message: "Expected a lowercase 64-character SHA-256 hex digest",
    })
  )
).pipe(
  $I.annoteSchema("PlanDigest", {
    description: "Lowercase SHA-256 hex digest of exact file bytes.",
  })
);

/**
 * **Example** (Annotate a digest value)
 *
 * ```ts
 * import type { PlanDigest } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const digest: PlanDigest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 * console.log(digest.length)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type PlanDigest = typeof PlanDigest.Type;

/**
 * **Details**
 *
 * The digest half is the SHA-256 of the compact canonical JSON encoding of
 * every plan field except `planId` itself, so a reviewed plan is hash-pinned
 * and the executor refuses to apply a plan whose tree moved.
 *
 * **Example** (Validate a plan id)
 *
 * ```ts
 * import { MaterializationPlanId } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 * import * as S from "effect/Schema"
 *
 * console.log(
 *   S.is(MaterializationPlanId)(
 *     "goal-plan/v1:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 *   )
 * ) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MaterializationPlanId = S.String.check(
  S.isPattern(
    /^goal-plan\/v1:[0-9a-f]{64}$/,
    $I.annote("MaterializationPlanIdPatternCheck", {
      title: "Materialization Plan Id Pattern",
      description: "goal-plan/v1: followed by a lowercase SHA-256 hex digest.",
      message: "Expected goal-plan/v1: followed by a lowercase SHA-256 hex digest",
    })
  )
).pipe(
  $I.annoteSchema("MaterializationPlanId", {
    description: "Content address of one compiled plan.",
  })
);

/**
 * **Example** (Annotate a plan id value)
 *
 * ```ts
 * import type { MaterializationPlanId } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const planId: MaterializationPlanId =
 *   "goal-plan/v1:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
 * console.log(planId.length)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type MaterializationPlanId = typeof MaterializationPlanId.Type;

/**
 * **Example** (Construct a slug-exists conflict)
 *
 * ```ts
 * import { PlanConflict } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const conflict = PlanConflict.make({
 *   reason: "slug-exists",
 *   message: 'Packet "goals/x" already exists.',
 * })
 * console.log(conflict.reason)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PlanConflict extends S.Opaque<PlanConflict, { readonly brand: unique symbol }>()(
  S.Struct({
    reason: PlanConflictReason,
    message: S.String,
  }).pipe(
    $I.annoteSchema("PlanConflict", {
      description: "One reason plan compilation failed closed; a conflicted plan emits no entries.",
    })
  )
) {}

/**
 * **Details**
 *
 * `payload` carries the complete bytes a `create` entry would write, which is
 * what makes plans golden-testable and lets the executor replay a reviewed,
 * hash-pinned artifact.
 *
 * **Example** (Construct a report entry)
 *
 * ```ts
 * import { PlanEntry } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const entry = PlanEntry.make({
 *   path: "goals/INDEX.md",
 *   action: "report",
 *   ownership: "generated",
 *   reason: "Regenerate the index after publish.",
 * })
 * console.log(entry.action)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PlanEntry extends S.Opaque<PlanEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    action: PlanAction,
    ownership: PlanOwnership,
    reason: S.String,
    payload: S.optionalKey(S.String),
    payloadDigest: S.optionalKey(PlanDigest),
  }).pipe($I.annoteSchema("PlanEntry", { description: "One path the plan would create or report." }))
) {}

/**
 * **Details**
 *
 * The plan is the complete description of the intended change: every path with
 * its action, ownership, and payload bytes; the validation set the executor
 * must satisfy; and any conflicts that made compilation fail closed (a
 * conflicted plan carries no entries).
 *
 * **Example** (Inspect the schema identifier)
 *
 * ```ts
 * import { MaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(typeof MaterializationPlan.make) // "function"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MaterializationPlan extends S.Opaque<MaterializationPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("goal-materialization-plan/v1"),
    compilerVersion: S.tag("goal-materialization-compiler/v1"),
    planId: MaterializationPlanId,
    mode: PlanMode,
    slug: S.String,
    packetPath: S.String,
    entries: S.Array(PlanEntry),
    validations: S.Array(ValidationRequirement),
    conflicts: S.Array(PlanConflict),
  }).pipe(
    $I.annoteSchema("MaterializationPlan", { description: "Deterministic, content-addressed materialization intent." })
  )
) {}

/**
 * **Details**
 *
 * `today` is an explicit input, not a clock read — a compiler that reads the
 * clock is not a pure function and its golden fixtures rot daily. Defaults
 * mirror the packet standard: `active` status, the `standard-delivery`
 * archetype, execution-capable, reflection-required, and empty capability
 * edges.
 *
 * **Example** (Construct a minimal input)
 *
 * ```ts
 * import { BootstrapInput } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const input = BootstrapInput.make({
 *   slug: "example-goal",
 *   title: "Example Goal",
 *   mission: "Prove the plan compiler.",
 *   today: "2026-08-17",
 * })
 * console.log(input.archetype) // "standard-delivery"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class BootstrapInput extends S.Opaque<BootstrapInput, { readonly brand: unique symbol }>()(
  S.Struct({
    slug: GoalSlug,
    title: S.String,
    mission: S.String,
    status: GoalStatus.pipe(S.withConstructorDefault(Effect.succeed(GoalStatus.Enum.active))),
    archetype: PhaseArchetype.pipe(S.withConstructorDefault(Effect.succeed(PhaseArchetype.Enum["standard-delivery"]))),
    executionCapable: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(true))),
    reflectionRequired: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(true))),
    provides: S.Array(CapabilitySlug).pipe(S.withConstructorDefault(Effect.succeed(A.empty<CapabilitySlug>()))),
    requires: S.Array(CapabilitySlug).pipe(S.withConstructorDefault(Effect.succeed(A.empty<CapabilitySlug>()))),
    provenanceExploration: S.optionalKey(S.String),
    provenanceFiles: S.Array(ExplorationPacketFile).pipe(
      S.withConstructorDefault(Effect.succeed(A.empty<ExplorationPacketFile>()))
    ),
    today: S.String.check(
      S.isPattern(
        /^\d{4}-\d{2}-\d{2}$/,
        $I.annote("BootstrapTodayPatternCheck", {
          title: "Bootstrap Today Pattern",
          description: "An explicit ISO date (YYYY-MM-DD) input.",
          message: "Expected an explicit ISO date (YYYY-MM-DD)",
        })
      )
    ),
  }).pipe(
    $I.annoteSchema("BootstrapInput", {
      description: "Everything the pure bootstrap compiler needs; no ambient state.",
    })
  )
) {}

/**
 * **Example** (Record a written file)
 *
 * ```ts
 * import { MaterializedFile } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const file = MaterializedFile.make({ path: "goals/example/README.md", digest: "0".repeat(64) })
 * console.log(file.path)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MaterializedFile extends S.Opaque<MaterializedFile, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    digest: PlanDigest,
  }).pipe(
    $I.annoteSchema("MaterializedFile", {
      description: "One file a materialization write created, with its byte digest.",
    })
  )
) {}

/**
 * `goal-materialization-receipt/v1`: what a `--write` replay of a reviewed plan did.
 *
 * **Details**
 *
 * Printed after a successful write. `planId` is the reviewed plan that was
 * replayed; `written` lists exactly the files created; `validations` are the
 * requirements checked against the staged tree before publish.
 *
 * **Example** (Construct an empty receipt)
 *
 * ```ts
 * import { MaterializationReceipt } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * console.log(typeof MaterializationReceipt.make) // "function"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MaterializationReceipt extends S.Opaque<MaterializationReceipt, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("goal-materialization-receipt/v1"),
    planId: MaterializationPlanId,
    mode: PlanMode,
    slug: S.String,
    written: S.Array(MaterializedFile),
    validations: S.Array(ValidationRequirement),
  }).pipe(
    $I.annoteSchema("MaterializationReceipt", {
      description: "What a --write replay of a reviewed materialization plan created and validated.",
    })
  )
) {}
