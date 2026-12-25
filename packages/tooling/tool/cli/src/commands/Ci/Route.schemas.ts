/**
 * Schemas for the verification route: the change taxonomy, the per-lane
 * footprint with its refinements, the per-lane route decision and the task
 * outcomes of a hosted job.
 *
 * **Details**
 *
 * `classify` is total: every hunk becomes a {@link ChangeAtom}, and a hunk the
 * taxonomy cannot place is `unknown`, never an error. A {@link CheckFootprint}
 * names the atom kinds that can change one lane's verdict; `unknown` is on
 * every footprint, so at the all-`unknown` record the route equals "run every
 * lane". The route selects lanes and never reorders them.
 *
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { OpaqueDefect } from "@beep/repo-cli-kit/schema/OpaqueDefect";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CiLaneId } from "./CiLaneId.ts";

const $I = $RepoCliId.create("commands/Ci/Route");

const OptionalText = S.String.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone));

/**
 * Literal values of {@link ChangeAtomKind}, in domain order.
 *
 * **Example** (The domain ends with the catch-all)
 *
 * ```ts import.meta.vitest name="The domain ends with the catch-all"
 * import { CHANGE_ATOM_KIND_VALUES } from "@beep/repo-cli/commands/Ci"
 * import * as A from "effect/Array"
 *
 * A.contains(CHANGE_ATOM_KIND_VALUES, "unknown") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const CHANGE_ATOM_KIND_VALUES = [
  "src:module",
  "src:test",
  "src:story",
  "src:generated",
  "pkg:dep-version",
  "pkg:dep-added",
  "pkg:dep-removed",
  "pkg:script",
  "pkg:exports",
  "pkg:catalog",
  "pkg:manifest-other",
  "cfg:turbo",
  "cfg:tsconfig",
  "cfg:biome",
  "cfg:lint-rules",
  "cfg:vitest",
  "cfg:workflow",
  "cfg:baseline",
  "docs:markdown",
  "packet",
  "packet:data",
  "lockfile",
  "toolchain-pin",
  "env",
  "asset",
  "commits",
  "unknown",
] as const;

/**
 * **Details**
 *
 * Semantic kinds (`pkg:*`) come from field-level diffs of structured files;
 * path kinds come from the owning path family. `unknown` is the total
 * catch-all and maps to every lane (exploration ruling "atom grain").
 *
 * **Example** (Guard an atom kind)
 *
 * ```ts import.meta.vitest name="Guard an atom kind"
 * import { ChangeAtomKind } from "@beep/repo-cli/commands/Ci"
 *
 * ChangeAtomKind.is.unknown("unknown") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ChangeAtomKind = LiteralKit(CHANGE_ATOM_KIND_VALUES).pipe(
  $I.annoteSchema("ChangeAtomKind", {
    description: "The kind of one classified unit of a diff; unknown is the total catch-all.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type ChangeAtomKind = typeof ChangeAtomKind.Type;

/**
 * One classified unit of a diff: its kind, the path it came from, the owning
 * workspace package when the path has one, a human-readable detail, and a
 * digest over the content that produced it.
 *
 * **Example** (Construct an atom)
 *
 * ```ts import.meta.vitest name="Construct an atom"
 * import { ChangeAtom } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const atom = ChangeAtom.make({
 *   kind: "pkg:catalog",
 *   path: "package.json",
 *   detail: O.some("catalog @biomejs/biome 2.5.6 -> 9.9.9"),
 *   digest: "0f0f",
 * })
 * O.isNone(atom.pkg) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ChangeAtom extends S.Opaque<ChangeAtom, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: ChangeAtomKind,
    path: S.NonEmptyString,
    pkg: OptionalText,
    detail: OptionalText,
    digest: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("ChangeAtom", {
      description: "One classified unit of a diff with its kind, path, owning package, detail and digest.",
    })
  )
) {}

/**
 * **Example** (An empty change set)
 *
 * ```ts import.meta.vitest name="An empty change set"
 * import { ChangeSet } from "@beep/repo-cli/commands/Ci"
 *
 * const empty = ChangeSet.make({ base: "aaaa", head: "bbbb", changedPaths: [], atoms: [] })
 * empty.atoms.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ChangeSet extends S.Opaque<ChangeSet, { readonly brand: unique symbol }>()(
  S.Struct({
    base: S.NonEmptyString,
    head: S.NonEmptyString,
    changedPaths: S.Array(S.String),
    atoms: S.Array(ChangeAtom),
  }).pipe(
    $I.annoteSchema("ChangeSet", {
      description: "The classified diff of one head against its merge base: changed paths and atoms.",
    })
  )
) {}

/**
 * How an atom in one package reaches a lane's verdict on other packages
 * (exploration ruling "propagation grain").
 *
 * **Example** (Guard a propagation class)
 *
 * ```ts import.meta.vitest name="Guard a propagation class"
 * import { FootprintPropagation } from "@beep/repo-cli/commands/Ci"
 *
 * FootprintPropagation.is["reverse-deps"]("reverse-deps") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const FootprintPropagation = LiteralKit(["none", "reverse-deps", "covered-pkgs"]).pipe(
  $I.annoteSchema("FootprintPropagation", {
    description:
      "none: the owning package only; reverse-deps: transitive dependents; covered-pkgs: packages whose coverage baseline the change can move.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type FootprintPropagation = typeof FootprintPropagation.Type;

/**
 * The footprint of one lane: every atom kind that can change its verdict, how
 * the change propagates over the package graph, whether the lane writes the
 * tree, and the fixtures that prove each claimed absence.
 *
 * **Details**
 *
 * `kinds` must contain `unknown` (soundness: the catch-all reaches every lane)
 * and is checked at decode. A lane whose `kinds` is exactly the whole domain
 * is unrefined and selects on every change. `external` marks a lane whose
 * verdict reads inputs outside the head (an advisory feed, the clock, the
 * network); the route selects an external lane for every change, whatever
 * its atoms, because its verdict can flip with no change at all.
 *
 * **Example** (The unrefined footprint of a lane)
 *
 * ```ts import.meta.vitest name="The unrefined footprint of a lane"
 * import { CHANGE_ATOM_KIND_VALUES, CheckFootprint } from "@beep/repo-cli/commands/Ci"
 *
 * const lint = CheckFootprint.make({
 *   lane: "lint",
 *   kinds: CHANGE_ATOM_KIND_VALUES,
 *   propagation: "none",
 *   transformer: false,
 *   external: false,
 *   fixtures: [],
 *   basis: "unrefined",
 * })
 * lint.kinds.length === CHANGE_ATOM_KIND_VALUES.length // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CheckFootprint extends S.Opaque<CheckFootprint, { readonly brand: unique symbol }>()(
  S.Struct({
    lane: CiLaneId,
    kinds: S.Array(ChangeAtomKind).check(
      S.makeFilter(
        (kinds) => A.contains(kinds, "unknown"),
        $I.annote("FootprintKinds", {
          title: "Footprint kinds",
          description: "The atom kinds that can change the lane's verdict; always includes unknown.",
          message: "A footprint must include the unknown kind.",
        })
      )
    ),
    propagation: FootprintPropagation,
    transformer: S.Boolean,
    external: S.Boolean,
    fixtures: S.Array(S.NonEmptyString),
    basis: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("CheckFootprint", {
      description:
        "Atom kinds that can change one lane's verdict, its propagation class, transformer and external-input flags, and fixture refs.",
    })
  )
) {}

/**
 * Whether the route may act on a refinement: `shadow` refinements are
 * measured and reported but every lane they remove still runs; `enforced`
 * refinements skip the lane.
 *
 * **Example** (Guard a refinement mode)
 *
 * ```ts import.meta.vitest name="Guard a refinement mode"
 * import { RouteRefinementMode } from "@beep/repo-cli/commands/Ci"
 *
 * RouteRefinementMode.is.enforced("enforced") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RouteRefinementMode = LiteralKit(["shadow", "enforced"]).pipe(
  $I.annoteSchema("RouteRefinementMode", {
    description: "shadow: measured and reported, the lane still runs; enforced: the route skips the lane.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type RouteRefinementMode = typeof RouteRefinementMode.Type;

/**
 * One admitted footprint refinement: the atom kinds removed from a set of
 * lanes, the mutation fixtures that prove each absence, the evidence that
 * admitted it, and whether the route may act on it.
 *
 * **Details**
 *
 * `removedKinds` can never contain `unknown`, so a refined footprint still
 * reaches every lane through the catch-all (exploration ruling "admission
 * rule").
 *
 * **Example** (A shadow refinement)
 *
 * ```ts import.meta.vitest name="A shadow refinement"
 * import { RouteRefinement } from "@beep/repo-cli/commands/Ci"
 *
 * const refinement = RouteRefinement.make({
 *   id: "packet-out-of-build",
 *   lanes: ["build"],
 *   removedKinds: ["packet"],
 *   mode: "shadow",
 *   fixtures: ["a packet markdown edit skips build"],
 *   evidence: "replay recall 100%",
 * })
 * refinement.mode // => "shadow"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RouteRefinement extends S.Opaque<RouteRefinement, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.NonEmptyString,
    lanes: S.NonEmptyArray(CiLaneId),
    removedKinds: S.NonEmptyArray(ChangeAtomKind).check(
      S.makeFilter(
        (kinds) => !A.contains(kinds, "unknown"),
        $I.annote("RefinementRemovedKinds", {
          title: "Refinement removed kinds",
          description: "The atom kinds a refinement removes from its lanes; never the unknown catch-all.",
          message: "A refinement cannot remove the unknown kind.",
        })
      )
    ),
    mode: RouteRefinementMode,
    fixtures: S.NonEmptyArray(S.NonEmptyString),
    evidence: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("RouteRefinement", {
      description: "Atom kinds removed from lanes, with mutation fixtures, replay evidence and an enforcement mode.",
    })
  )
) {}

/**
 * What the route does with one lane for one change: run it, skip it under
 * enforced refinements, or run it while recording that a shadow refinement
 * would have skipped it.
 *
 * **Example** (Guard a route decision)
 *
 * ```ts import.meta.vitest name="Guard a route decision"
 * import { RouteDecision } from "@beep/repo-cli/commands/Ci"
 *
 * RouteDecision.is["shadow-skipped"]("shadow-skipped") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RouteDecision = LiteralKit(["selected", "skipped", "shadow-skipped"]).pipe(
  $I.annoteSchema("RouteDecision", {
    description:
      "selected: the lane runs; skipped: enforced refinements remove it; shadow-skipped: a shadow or revoked refinement would remove it, so it still runs.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type RouteDecision = typeof RouteDecision.Type;

/**
 * **Example** (A selected lane)
 *
 * ```ts import.meta.vitest name="A selected lane"
 * import { RouteLaneDecision } from "@beep/repo-cli/commands/Ci"
 *
 * const row = RouteLaneDecision.make({ lane: "check", decision: "selected", refinements: [] })
 * row.decision // => "selected"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RouteLaneDecision extends S.Opaque<RouteLaneDecision, { readonly brand: unique symbol }>()(
  S.Struct({
    lane: CiLaneId,
    decision: RouteDecision,
    refinements: S.Array(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("RouteLaneDecision", {
      description: "One lane's route decision with the refinement ids responsible for a skip.",
    })
  )
) {}

/**
 * The revocation sentinel: refinements an operator or a shadow miss revoked.
 * A revoked refinement behaves as `shadow` everywhere, whatever its declared
 * mode; revoking is a one-line commit to the tracked sentinel file.
 *
 * **Example** (An empty sentinel)
 *
 * ```ts import.meta.vitest name="An empty sentinel"
 * import { RouteSentinel } from "@beep/repo-cli/commands/Ci"
 *
 * RouteSentinel.make({ revoked: [] }).revoked.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RouteSentinel extends S.Opaque<RouteSentinel, { readonly brand: unique symbol }>()(
  S.Struct({
    revoked: S.Array(
      S.Struct({
        id: S.NonEmptyString,
        reason: S.NonEmptyString,
      })
    ),
  }).pipe(
    $I.annoteSchema("RouteSentinel", {
      description: "Refinement ids revoked with a reason; a revoked refinement is treated as shadow.",
    })
  )
) {}

/**
 * How one Turbo task of a hosted job ended.
 *
 * **Details**
 *
 * `pass`: the task ran, or replayed from the cache, and exited 0. `fail`: it
 * exited non-zero. `not-run`: it was planned and never ran (a failed
 * dependency, a cancel). `unknown`: the record cannot tell.
 *
 * **Example** (Guard a task outcome)
 *
 * ```ts import.meta.vitest name="Guard a task outcome"
 * import { RouteTaskOutcome } from "@beep/repo-cli/commands/Ci"
 *
 * RouteTaskOutcome.is["not-run"]("not-run") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RouteTaskOutcome = LiteralKit(["pass", "fail", "not-run", "unknown"]).pipe(
  $I.annoteSchema("RouteTaskOutcome", {
    description:
      "pass: ran or replayed and exited 0; fail: exited non-zero; not-run: planned, never ran; unknown: not recorded.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type RouteTaskOutcome = typeof RouteTaskOutcome.Type;

/**
 * The outcome of one Turbo task a hosted job ran, keyed by its task id
 * (`<package>#<task>`).
 *
 * **Example** (A failed task)
 *
 * ```ts import.meta.vitest name="A failed task"
 * import { HostedTaskOutcome } from "@beep/repo-cli/commands/Ci"
 *
 * const task = HostedTaskOutcome.make({ task: "@beep/repo-cli#test", outcome: "fail" })
 * task.outcome // => "fail"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HostedTaskOutcome extends S.Opaque<HostedTaskOutcome, { readonly brand: unique symbol }>()(
  S.Struct({
    task: S.NonEmptyString,
    outcome: RouteTaskOutcome,
  }).pipe(
    $I.annoteSchema("HostedTaskOutcome", {
      description: "One Turbo task of a hosted job, by task id, with the outcome it ended in.",
    })
  )
) {}

/**
 * **Example** (Guard an error reason)
 *
 * ```ts import.meta.vitest name="Guard an error reason"
 * import { RouteErrorReason } from "@beep/repo-cli/commands/Ci"
 *
 * RouteErrorReason.is.footprint("footprint") // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const RouteErrorReason = LiteralKit(["git", "classify", "footprint"]).pipe(
  $I.annoteSchema("RouteErrorReason", {
    description: "The route operation that failed.",
  })
);

/**
 * @category schemas
 * @since 0.0.0
 */
export type RouteErrorReason = typeof RouteErrorReason.Type;

/**
 * **Example** (Construct a route error)
 *
 * ```ts import.meta.vitest name="Construct a route error"
 * import { RouteError } from "@beep/repo-cli/commands/Ci"
 *
 * const error = RouteError.new("git", "git diff failed")
 * error.reason // => "git"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class RouteError extends S.TaggedError<RouteError, { readonly brand: unique symbol }>($I`RouteError`)(
  "RouteError",
  {
    reason: RouteErrorReason,
    message: S.String,
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<RouteError>("RouteError", {
    description: "Failure raised by the verification route (git, classify or footprint).",
  })
) {
  static readonly new: {
    (reason: RouteErrorReason, message: string): RouteError;
    (reason: RouteErrorReason, message: string, cause: unknown): RouteError;
  } = (reason: RouteErrorReason, message: string, cause?: unknown): RouteError =>
    cause === undefined ? RouteError.make({ reason, message }) : RouteError.make({ reason, message, cause });

  static readonly mapError: (reason: RouteErrorReason, message: string) => (cause: unknown) => RouteError =
    (reason, message) => (cause) =>
      RouteError.new(reason, message, cause);
}
