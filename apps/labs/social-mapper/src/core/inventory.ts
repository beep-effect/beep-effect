/**
 * The stored record of a listing: which posts a traversal found, how far it
 * got, why it stopped and which of their files are on disk.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { CollectionLocatorFromUrl, Cursor, flag, MapFailure, MappedItem } from "./locator.ts";
import type * as DateTime from "effect/DateTime";
import type { CollectionLocator, Page, PostLocator } from "./locator.ts";

const $I = $SocialMapperId.create("core/inventory");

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
 * **Details**
 *
 * `ordinal` is the position of the media in its post, counted from zero in
 * the order the site shows the gallery, so a post of three pictures is fully
 * saved once ordinals 0, 1 and 2 are recorded.
 *
 * **Example** (Record a saved picture)
 *
 * ```ts import.meta.vitest name="Record a saved picture"
 * import { SavedFile } from "@/core/inventory"
 * import * as DateTime from "effect/DateTime"
 *
 * const file = SavedFile.make({
 *   ordinal: 0,
 *   path: "/media/redgifs/example/calmclip_0.mp4",
 *   bytes: 2048,
 *   savedAt: DateTime.makeUnsafe(0),
 * })
 * file.bytes // => 2048
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SavedFile extends S.Opaque<SavedFile, { readonly brand: unique symbol }>()(
  S.Struct({
    ordinal: Count.pipe(S.annotateKey({ description: "Position of the media in its post, from zero." })),
    path: S.NonEmptyString.pipe(S.annotateKey({ description: "Where the file was written." })),
    bytes: Count.pipe(S.annotateKey({ description: "Size of the file as written." })),
    savedAt: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the file was complete." })),
  }).pipe($I.annoteSchema("SavedFile", { description: "One media file of a post that is on disk." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SavedFile {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly bytes: Count.Encoded;
    readonly ordinal: Count.Encoded;
    readonly path: string;
    readonly savedAt: number;
  }
}

/**
 * **Example** (Count what is left to fetch)
 *
 * ```ts import.meta.vitest name="Count what is left to fetch"
 * import { Entry } from "@/core/inventory"
 * import { Locator, MappedItem, PostLocator, RedGifsTarget } from "@/core/locator"
 *
 * const source = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const entry = Entry.make({ item: MappedItem.make({ source, images: 3, locked: 1 }) })
 * Entry.pending(entry) // => 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Entry extends S.Opaque<Entry, { readonly brand: unique symbol }>()(
  S.Struct({
    item: MappedItem,
    files: S.Array(SavedFile).pipe(
      S.annotateKey({ description: "Files of the post that are on disk." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("Entry", { description: "One mapped post and the files saved from it." }))
) {
  static readonly pending = ({ item, files }: Entry): number =>
    Num.max(0, MappedItem.fetchable(item) - A.length(files));
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Entry {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly files?: ReadonlyArray<SavedFile.Encoded>;
    readonly item: MappedItem.Encoded;
  }
}

/**
 * **Example** (Name why a run stopped early)
 *
 * ```ts import.meta.vitest name="Name why a run stopped early"
 * import { Halt } from "@/core/inventory"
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
 * import { Standing, Unmapped } from "@/core/inventory"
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
 * import { Mapping } from "@/core/inventory"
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
 * import { Complete, Standing } from "@/core/inventory"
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
 * import { Partial, Standing } from "@/core/inventory"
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
 * import { Failed } from "@/core/inventory"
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
 * import { Standing } from "@/core/inventory"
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

const unmapped = Effect.sync(() => Standing.cases.unmapped.make({}));

const indexed = (entries: ReadonlyArray<Entry>): HashMap.HashMap<PostLocator, Entry> =>
  HashMap.fromIterable(A.map(entries, (entry) => Tuple.make(entry.item.source, entry)));

const holds =
  <V>(index: HashMap.HashMap<PostLocator, V>) =>
  ({ item }: Entry): boolean =>
    HashMap.has(index, item.source);

const refreshed =
  (incoming: HashMap.HashMap<PostLocator, MappedItem>) =>
  (entry: Entry): Entry =>
    pipe(
      HashMap.get(incoming, entry.item.source),
      O.map((item) => Entry.make({ item, files: entry.files })),
      O.getOrElse(() => entry)
    );

const placing = (entries: ReadonlyArray<Entry>, page: Page, run: Mapping): readonly [ReadonlyArray<Entry>, number] => {
  const incoming = HashMap.fromIterable(A.map(page.items, (item) => Tuple.make(item.source, item)));
  const order = A.dedupe(A.map(page.items, ({ source }) => source));
  const [head, rest] = A.splitAt(entries, run.placed);
  const before = indexed(rest);
  const settled = indexed(head);
  const fresh = A.getSomes(
    A.map(order, (source) =>
      HashMap.has(settled, source)
        ? O.none()
        : O.map(HashMap.get(incoming, source), (item) =>
            Entry.make({
              item,
              files: pipe(
                HashMap.get(before, source),
                O.map(({ files }) => files),
                O.getOrElse(A.empty<SavedFile>)
              ),
            })
          )
    )
  );
  const kept = A.map(head, refreshed(incoming));
  return run.resumed
    ? [
        A.appendAll(
          A.appendAll(kept, A.map(rest, refreshed(incoming))),
          A.filter(fresh, (entry) => !holds(before)(entry))
        ),
        run.placed,
      ]
    : [
        A.appendAll(
          A.appendAll(kept, fresh),
          A.filter(rest, (entry) => !holds(incoming)(entry))
        ),
        run.placed + A.length(fresh),
      ];
};

/**
 * **Details**
 *
 * The record is the only thing a run writes, once per page, and it never
 * holds a media URL. Order is the listing's: a run from the top puts what it
 * sees first and leaves older posts behind it, a resumed run appends. A post
 * the site no longer lists stays, with its saved files, because a listing
 * that shrinks is not a reason to forget what was fetched.
 *
 * **Example** (Store a page of a run)
 *
 * ```ts import.meta.vitest name="Store a page of a run"
 * import { Inventory } from "@/core/inventory"
 * import {
 *   CollectionLocator, Locator, MappedItem, Page, PostLocator, RedGifsTarget
 * } from "@/core/locator"
 * import * as A from "effect/Array"
 * import * as DateTime from "effect/DateTime"
 * import { pipe } from "effect/Function"
 *
 * const source = CollectionLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
 * )
 * const clip = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const stored = pipe(
 *   Inventory.empty(source),
 *   Inventory.begin(DateTime.makeUnsafe(0), false),
 *   Inventory.absorb(Page.of(MappedItem.make({ source: clip, videos: 1 })))
 * )
 * A.length(stored.entries) // => 1
 * stored.pages // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Inventory extends S.Opaque<Inventory, { readonly brand: unique symbol }>()(
  S.Struct({
    source: CollectionLocatorFromUrl,
    standing: Standing.pipe(
      S.annotateKey({ description: "Where the record stands and how its last run ended." }),
      S.withDecodingDefaultTypeKey(unmapped),
      S.withConstructorDefault(unmapped)
    ),
    entries: S.Array(Entry).pipe(
      S.annotateKey({ description: "Mapped posts in the order the site lists them." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
    cursor: Cursor.pipe(
      S.annotateKey({ description: "Where the next run resumes, when the site handed out a token." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    pages: counted("Pages the runs of this record have stored."),
  }).pipe($I.annoteSchema("Inventory", { description: "What is known of one listing and of the files saved from it." }))
) {
  static readonly empty = (source: CollectionLocator): Inventory => Inventory.make({ source });

  static readonly known = ({ entries }: Inventory): HashSet.HashSet<PostLocator> =>
    HashSet.fromIterable(A.map(entries, ({ item }) => item.source));

  static readonly pending = ({ entries }: Inventory): ReadonlyArray<Entry> =>
    A.filter(entries, (entry) => Entry.pending(entry) > 0);

  static readonly mapping = ({ standing }: Inventory): boolean => Standing.guards.mapping(standing);

  static readonly begin: {
    (startedAt: DateTime.Utc, resumed: boolean): (self: Inventory) => Inventory;
    (self: Inventory, startedAt: DateTime.Utc, resumed: boolean): Inventory;
  } = dual(
    3,
    (self: Inventory, startedAt: DateTime.Utc, resumed: boolean): Inventory =>
      Inventory.make({
        source: self.source,
        standing: Standing.cases.mapping.make({ startedAt, resumed }),
        entries: self.entries,
        cursor: resumed ? self.cursor : O.none(),
        pages: resumed ? self.pages : 0,
      })
  );

  static readonly absorb: {
    (page: Page): (self: Inventory) => Inventory;
    (self: Inventory, page: Page): Inventory;
  } = dual(
    2,
    (self: Inventory, page: Page): Inventory =>
      pipe(
        O.liftPredicate(self.standing, Standing.guards.mapping),
        O.map((run) => {
          const [entries, placed] = placing(self.entries, page, run);
          return Inventory.make({
            source: self.source,
            standing: Standing.cases.mapping.make({ startedAt: run.startedAt, resumed: run.resumed, placed }),
            entries,
            cursor: page.aside ? self.cursor : page.next,
            pages: self.pages + 1,
          });
        }),
        O.getOrElse(() => self)
      )
  );

  static readonly settle: {
    (standing: Standing): (self: Inventory) => Inventory;
    (self: Inventory, standing: Standing): Inventory;
  } = dual(
    2,
    (self: Inventory, standing: Standing): Inventory =>
      Inventory.make({
        source: self.source,
        standing,
        entries: self.entries,
        cursor: Standing.guards.complete(standing) ? O.none() : self.cursor,
        pages: self.pages,
      })
  );

  static readonly record: {
    (post: PostLocator, file: SavedFile): (self: Inventory) => Inventory;
    (self: Inventory, post: PostLocator, file: SavedFile): Inventory;
  } = dual(
    3,
    (self: Inventory, post: PostLocator, file: SavedFile): Inventory =>
      Inventory.make({
        source: self.source,
        standing: self.standing,
        entries: A.map(self.entries, (entry) =>
          sameSource(entry.item.source, post)
            ? Entry.make({
                item: entry.item,
                files: A.append(
                  A.filter(entry.files, ({ ordinal }) => ordinal !== file.ordinal),
                  file
                ),
              })
            : entry
        ),
        cursor: self.cursor,
        pages: self.pages,
      })
  );
}

const sameSource = S.toEquivalence(MappedItem.fields.source);

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Inventory {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly cursor?: Cursor.Encoded;
    readonly entries?: ReadonlyArray<Entry.Encoded>;
    readonly pages?: Count.Encoded;
    readonly source: CollectionLocatorFromUrl.Encoded;
    readonly standing?: Standing.Encoded;
  }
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
 * import { knownRun } from "@/core/inventory"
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
