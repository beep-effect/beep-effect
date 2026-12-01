/**
 * Where the crawl of a listing stands: never read, being read, read to its
 * end, stopped early, or failed, and the count a run that wants only new
 * posts stops by.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { flag, MapFailure } from "./locator.ts";
import type { Page, PostLocator } from "./locator.ts";

const $I = $SocialMapperId.create("core/standing");

const Count = S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
  $I.annoteSchema("Count", { description: "A whole number that is never negative." })
);

declare namespace Count {
  export type Encoded = number;
}

const counted = (description: string) =>
  Count.pipe(
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed(0)),
    S.withConstructorDefault(Effect.succeed(0))
  );

/**
 * **Example** (Name why a run stopped early)
 *
 * ```ts import.meta.vitest name="Name why a run stopped early"
 * import { Halt } from "@/core/standing"
 *
 * Halt.is.idle("idle") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Halt = LiteralKit(["stopped", "idle", "deadline"]).pipe(
  $I.annoteSchema("Halt", {
    description:
      "Why a run ended while the site still had more: someone stopped it, the site went quiet, or the run used up its time.",
  })
);

type Halt = typeof Halt.Type;

declare namespace Halt {
  export type Encoded = typeof Halt.Encoded;
}

const StandingState = LiteralKit(["unmapped", "mapping", "complete", "partial", "failed"]).pipe(
  $I.annoteSchema("StandingState", { description: "Where a listing's record stands." })
);

/**
 * **Example** (Encode a listing no run has read)
 *
 * ```ts import.meta.vitest name="Encode a listing no run has read"
 * import { Standing, Unmapped } from "@/core/standing"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const standing = Unmapped.make({})
 * S.encodeOption(Standing)(standing) // => O.some({ state: "unmapped" })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Unmapped extends S.Opaque<Unmapped, { readonly brand: unique symbol }>()(
  S.Struct({ state: S.tag("unmapped") }).pipe(
    $I.annoteSchema("Unmapped", { description: "No run has read the listing." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Unmapped {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly state: "unmapped";
  }
}

/**
 * **Example** (Start a fresh run with nothing placed)
 *
 * ```ts import.meta.vitest name="Start a fresh run with nothing placed"
 * import { Mapping } from "@/core/standing"
 * import * as DateTime from "effect/DateTime"
 *
 * const run = Mapping.make({ startedAt: DateTime.makeUnsafe(0) })
 * run.placed // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Mapping extends S.Opaque<Mapping, { readonly brand: unique symbol }>()(
  S.Struct({
    state: S.tag("mapping"),
    startedAt: S.DateTimeUtcFromMillis,
    resumed: flag("Whether the run continues an earlier one from its cursor."),
    placed: counted("Entries at the front of the record this run has put in listing order."),
  }).pipe($I.annoteSchema("Mapping", { description: "A run is reading the listing now." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Mapping {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly placed?: Count.Encoded;
    readonly resumed?: boolean;
    readonly startedAt: number;
    readonly state: "mapping";
  }
}

/**
 * **Example** (Encode a run that caught up on known posts)
 *
 * ```ts import.meta.vitest name="Encode a run that caught up on known posts"
 * import { Complete, Standing } from "@/core/standing"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const done = Complete.make({ finishedAt: DateTime.makeUnsafe(1000), caughtUp: true })
 * S.encodeOption(Standing)(done) // => O.some({ state: "complete", finishedAt: 1000, caughtUp: true })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Complete extends S.Opaque<Complete, { readonly brand: unique symbol }>()(
  S.Struct({
    state: S.tag("complete"),
    finishedAt: S.DateTimeUtcFromMillis,
    caughtUp: flag("Whether the run ended on posts it already knew and not on the end of the listing."),
  }).pipe($I.annoteSchema("Complete", { description: "The record holds every post the listing shows." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Complete {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly caughtUp?: boolean;
    readonly finishedAt: number;
    readonly state: "complete";
  }
}

/**
 * **Example** (Accept a deadline stop as a partial standing)
 *
 * ```ts import.meta.vitest name="Accept a deadline stop as a partial standing"
 * import { Partial, Standing } from "@/core/standing"
 * import * as DateTime from "effect/DateTime"
 *
 * const run = Partial.make({ finishedAt: DateTime.makeUnsafe(0), halt: "deadline" })
 * Standing.guards.partial(run) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Partial extends S.Opaque<Partial, { readonly brand: unique symbol }>()(
  S.Struct({ state: S.tag("partial"), finishedAt: S.DateTimeUtcFromMillis, halt: Halt }).pipe(
    $I.annoteSchema("Partial", { description: "A run ended while the site still had more to list." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Partial {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly finishedAt: number;
    readonly halt: Halt.Encoded;
    readonly state: "partial";
  }
}

/**
 * **Example** (Keep a closed account as a failed run)
 *
 * ```ts import.meta.vitest name="Keep a closed account as a failed run"
 * import { Failed } from "@/core/standing"
 * import { MapFailure, Unavailable } from "@/core/locator"
 * import * as DateTime from "effect/DateTime"
 *
 * const run = Failed.make({
 *   finishedAt: DateTime.makeUnsafe(0),
 *   failure: Unavailable.make({ platform: "vsco", reason: "private" }),
 * })
 * MapFailure.guards.Unavailable(run.failure) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Failed extends S.Opaque<Failed, { readonly brand: unique symbol }>()(
  S.Struct({ state: S.tag("failed"), finishedAt: S.DateTimeUtcFromMillis, failure: MapFailure }).pipe(
    $I.annoteSchema("Failed", { description: "The site or the mapper ended the run, and `failure` says how." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Failed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly failure: MapFailure.Encoded;
    readonly finishedAt: number;
    readonly state: "failed";
  }
}

/**
 * **Details**
 *
 * A run that fails keeps its failure as a value, so a reader branches on
 * `failure._tag` where it would otherwise have parsed a message. What the run
 * had stored before it failed stays in the record.
 *
 * **Example** (Branch on where a record stands)
 *
 * ```ts import.meta.vitest name="Branch on where a record stands"
 * import { Standing } from "@/core/standing"
 * import { AuthRequired } from "@/core/locator"
 * import * as DateTime from "effect/DateTime"
 *
 * const standing = Standing.cases.failed.make({
 *   finishedAt: DateTime.makeUnsafe(0),
 *   failure: AuthRequired.make({ platform: "onlyfans" }),
 * })
 * const next = Standing.matchOrElse(standing, {
 *   failed: ({ failure }) => failure._tag,
 * }, () => "nothing to do")
 * next // => "AuthRequired"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Standing = StandingState.mapMembers(() => Tuple.make(Unmapped, Mapping, Complete, Partial, Failed)).pipe(
  S.toTaggedUnion("state"),
  $I.annoteSchema("Standing", {
    description: "Where a listing's record stands and how its last run ended, discriminated by `state`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Standing = typeof Standing.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Standing {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Unmapped.Encoded | Mapping.Encoded | Complete.Encoded | Partial.Encoded | Failed.Encoded;
}

/**
 * Advances the count of already-known posts a run has met in a row.
 *
 * **Details**
 *
 * A run that only wants what is new stops once this count reaches its
 * threshold. A pinned post and a side-list page leave the count as it was:
 * they are shown out of order, so meeting a known one says nothing about how
 * far down the timeline the run is. A post the record does not hold resets
 * the count.
 *
 * **Example** (Count a run of known posts)
 *
 * ```ts import.meta.vitest name="Count a run of known posts"
 * import { knownRun } from "@/core/standing"
 * import { Locator, MappedItem, Page, PostLocator, RedGifsTarget } from "@/core/locator"
 * import * as HashSet from "effect/HashSet"
 *
 * const post = (id: string) =>
 *   PostLocator.make(Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id }) }))
 * const page = Page.make({
 *   items: [MappedItem.make({ source: post("newclip") }), MappedItem.make({ source: post("calmclip") })],
 * })
 * knownRun(HashSet.make(post("calmclip")))(4, page) // => 1
 * ```
 *
 * @category sequencing
 * @since 0.0.0
 */
export const knownRun =
  (known: HashSet.HashSet<PostLocator>) =>
  (run: number, page: Page): number =>
    page.aside
      ? run
      : A.reduce(page.items, run, (count, { pinned, source }) =>
          pinned ? count : HashSet.has(known, source) ? count + 1 : 0
        );
