/**
 * The run ledger every page-by-page listing shares: one run per key, one run
 * per platform at a time, and every way a run ends kept as its standing.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberMap from "effect/FiberMap";
import { flow } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as PubSub from "effect/PubSub";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Tuple from "effect/Tuple";
import { Halt, knownRun, Standing } from "./inventory.ts";
import { MapperFailed, Platform } from "./locator.ts";
import type * as Equivalence from "effect/Equivalence";
import type { Cursor, MapFailure, Page, PostLocator } from "./locator.ts";

const $I = $SocialMapperId.create("core/runs");

/**
 * **Details**
 *
 * `fresh` reads the listing from the top to its end. `incremental` reads
 * from the top until it meets posts the record already holds, and counts
 * only when the record is complete: anything less has gaps a short run would
 * leave open. `resume` continues a partial record from its cursor, where the
 * site handed one out. A mode whose condition does not hold runs as `fresh`.
 *
 * **Example** (Pick how much of a listing to read)
 *
 * ```ts import.meta.vitest name="Pick how much of a listing to read"
 * import { MapMode } from "@/core/runs"
 *
 * MapMode.is.incremental("incremental") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MapMode = LiteralKit(["fresh", "incremental", "resume"]).pipe(
  $I.annoteSchema("MapMode", { description: "How much of a listing a run reads." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type MapMode = typeof MapMode.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace MapMode {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof MapMode.Encoded;
}

class Halted extends S.TaggedError<Halted, { readonly brand: unique symbol }>($I`Halted`)(
  "Halted",
  { halt: Halt },
  $I.annoteError<Halted>("Halted", { description: "A run gave up before the listing ended." })
) {}

const isHalted = S.is(Halted);

/**
 * **Details**
 *
 * `caughtUpAfter` is the run of already-known posts that ends an incremental
 * run. `idle` is how long a site may stay silent and `deadline` how long a
 * run may take; passing either leaves the record partial, with what was read.
 *
 * **Example** (Keep the defaults and shorten the deadline)
 *
 * ```ts import.meta.vitest name="Keep the defaults and shorten the deadline"
 * import { Limits } from "@/core/runs"
 * import * as Duration from "effect/Duration"
 *
 * const limits = Limits.make({ deadline: Duration.minutes(10) })
 * limits.caughtUpAfter // => 12
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Limits extends S.Opaque<Limits, { readonly brand: unique symbol }>()(
  S.Struct({
    caughtUpAfter: S.Int.check(S.isGreaterThan(0)).pipe(
      S.annotateKey({ description: "Known posts in a row that end an incremental run." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(12)),
      S.withConstructorDefault(Effect.succeed(12))
    ),
    idle: S.DurationFromMillis.pipe(
      S.annotateKey({ description: "Longest silence of a site before a run gives up." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(Duration.minutes(8))),
      S.withConstructorDefault(Effect.succeed(Duration.minutes(8)))
    ),
    deadline: S.DurationFromMillis.pipe(
      S.annotateKey({ description: "Longest a run may take." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(Duration.hours(2))),
      S.withConstructorDefault(Effect.succeed(Duration.hours(2)))
    ),
  }).pipe($I.annoteSchema("Limits", { description: "When a run stops on its own." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Limits {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly caughtUpAfter?: number;
    readonly deadline?: number;
    readonly idle?: number;
  }
}

/**
 * What the run ledger needs to know about one kind of record: how to key,
 * load, store and move it between standings, and how to fold a page into it.
 *
 * **Details**
 *
 * `prepare` does the effectful work of a page before the page is folded into
 * the record under the ledger's lock, and what it returns is handed to `fold`
 * with the page; `skip` holds the posts the record knew
 * when an incremental or resumed run began, and is empty for a fresh run.
 * `classify` turns every failure that is not already a {@link MapFailure}
 * into one, so it can be stored as the record's standing. `busy` is the error
 * a second run of a key that is being read fails with.
 *
 * @typeParam Key - What one record is kept under.
 * @typeParam Run - The record a run reads into.
 * @typeParam LoadE - How reading a record fails.
 * @typeParam PutE - How writing a record fails.
 * @typeParam StepE - How the effectful part of a page fails.
 * @typeParam Busy - The error of a run that is in the way.
 * @typeParam Prepared - What `prepare` hands `fold` about the page it worked on.
 * @category ports
 * @since 0.0.0
 */
export interface RunBook<Key, Run, LoadE, PutE, StepE, Busy, Prepared = void> {
  readonly begin: (run: Run, startedAt: DateTime.Utc, resumed: boolean) => Run;
  readonly busy: (key: Key) => Busy;
  readonly classify: (key: Key, error: MapFailure | LoadE | PutE | StepE) => MapFailure;
  readonly cursor: (run: Run) => O.Option<Cursor>;
  readonly empty: (key: Key) => Run;
  readonly fetch: (key: Key) => Effect.Effect<O.Option<Run>, LoadE>;
  readonly fold: (run: Run, page: Page, prepared: Prepared) => Run;
  readonly keyOf: (run: Run) => Key;
  readonly known: (run: Run) => Effect.Effect<HashSet.HashSet<PostLocator>, LoadE>;
  readonly name: string;
  readonly platform: (key: Key) => Platform;
  readonly prepare: (key: Key, page: Page, skip: HashSet.HashSet<PostLocator>) => Effect.Effect<Prepared, StepE>;
  readonly put: (run: Run) => Effect.Effect<void, PutE>;
  readonly same: Equivalence.Equivalence<Key>;
  readonly settle: (run: Run, standing: Standing) => Run;
  readonly standing: (run: Run) => Standing;
}

/**
 * The runs of one kind of record and the records they fill.
 *
 * **Details**
 *
 * `map` starts a run and returns at once with the record as the run begins;
 * `watch` follows it page by page and ends when the run does. A run belongs
 * to the ledger and not to its caller, so it survives the caller going away
 * and `stop` can end it from anywhere. One run reads a key at a time, and
 * one run reads a platform at a time, so a second key of the same site waits
 * its turn. `load`, `exclusive`, `idle` and `evict` are the pieces a service
 * needs to add operations of its own under the same lock.
 *
 * **Gotchas**
 *
 * A record found in the `mapping` state when it is first loaded belonged to a
 * process that died. It reads as `partial`, stopped, and is not rewritten
 * until something changes it.
 *
 * @typeParam Key - What one record is kept under.
 * @typeParam Run - The record a run reads into.
 * @typeParam LoadE - How reading a record fails.
 * @typeParam PutE - How writing a record fails.
 * @typeParam StepE - How the effectful part of a page fails.
 * @typeParam Busy - The error of a run that is in the way.
 * @category models
 * @since 0.0.0
 */
export interface RunLedger<Key, Run, LoadE, PutE, StepE, Busy> {
  readonly amend: (key: Key, change: (run: Run) => Run) => Effect.Effect<Run, LoadE | PutE>;
  readonly evict: (key: Key) => Effect.Effect<void>;
  readonly exclusive: <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  readonly get: (key: Key) => Effect.Effect<Run, LoadE>;
  readonly idle: (key: Key) => Effect.Effect<void>;
  readonly load: (key: Key) => Effect.Effect<Run, LoadE>;
  readonly map: (
    key: Key,
    mode: MapMode,
    read: (from: O.Option<Cursor>) => Stream.Stream<Page, MapFailure | StepE>
  ) => Effect.Effect<Run, Busy | LoadE | PutE>;
  readonly stop: (key: Key) => Effect.Effect<Run, LoadE>;
  readonly watch: (key: Key) => Stream.Stream<Run, LoadE>;
}

/**
 * Builds the run ledger of one kind of record.
 *
 * **Details**
 *
 * The ledger keeps loaded records in memory, writes each change through
 * `book.put` and publishes it to `watch`. Its locks are its own: two ledgers
 * built from two books never wait for each other, even on one platform. When
 * the write of how a run ended fails, the failure is logged and the ended run
 * is still kept in memory and published, so `watch` ends and the key can be
 * mapped again.
 *
 * **Example** (Keep counters that a run fills page by page)
 *
 * ```ts import.meta.vitest name="Keep counters that a run fills page by page"
 * import { Standing } from "@/core/inventory"
 * import { MapperFailed, Page } from "@/core/locator"
 * import type { MapFailure } from "@/core/locator"
 * import { ledger, Limits } from "@/core/runs"
 * import * as Effect from "effect/Effect"
 * import * as HashSet from "effect/HashSet"
 * import * as O from "effect/Option"
 * import * as Stream from "effect/Stream"
 * import * as Str from "effect/String"
 *
 * const counter = (key: string, standing: Standing, pages: number) => ({ key, standing, pages })
 * type Counter = ReturnType<typeof counter>
 * const busy = (key: string) => MapperFailed.make({ platform: "redgifs", detail: `${key} is busy` })
 *
 * const counted = Effect.scoped(
 *   Effect.gen(function* () {
 *     const runs = yield* ledger(
 *       {
 *         name: "Counters",
 *         same: Str.Equivalence,
 *         keyOf: ({ key }: Counter) => key,
 *         platform: () => "redgifs",
 *         empty: (key) => counter(key, Standing.cases.unmapped.make({}), 0),
 *         standing: ({ standing }) => standing,
 *         cursor: () => O.none(),
 *         begin: ({ key, pages }, startedAt, resumed) =>
 *           counter(key, Standing.cases.mapping.make({ startedAt, resumed }), pages),
 *         settle: ({ key, pages }, standing) => counter(key, standing, pages),
 *         fold: ({ key, standing, pages }) => counter(key, standing, pages + 1),
 *         fetch: () => Effect.succeedNone,
 *         put: () => Effect.void,
 *         known: () => Effect.succeed(HashSet.empty()),
 *         prepare: () => Effect.void,
 *         classify: (_, error: MapFailure) => error,
 *         busy,
 *       },
 *       Limits.make({})
 *     )
 *     yield* runs.map("example", "fresh", () => Stream.make(Page.make({}), Page.make({})))
 *     return yield* Stream.runLast(runs.watch("example"))
 *   })
 * )
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const ledger = Effect.fn("Runs.ledger")(function* <Key, Run, LoadE, PutE, StepE, Busy, Prepared = void>(
  book: RunBook<Key, Run, LoadE, PutE, StepE, Busy, Prepared>,
  limits: Limits
) {
  const runs = yield* FiberMap.make<Key, void>();
  const changes = yield* PubSub.unbounded<Run>();
  const loaded = MutableHashMap.empty<Key, Run>();
  const turn = Semaphore.makeUnsafe(1);
  const gates = R.map(Platform.Enum, () => Semaphore.makeUnsafe(1));
  const mapping = (run: Run) => Standing.guards.mapping(book.standing(run));
  const stopped = (run: Run, finishedAt: DateTime.Utc) =>
    mapping(run) ? book.settle(run, Standing.cases.partial.make({ finishedAt, halt: "stopped" })) : run;

  const load = Effect.fn("Runs.load", { attributes: { "runs.book": book.name } })(function* (key: Key) {
    const held = MutableHashMap.get(loaded, key);
    if (O.isSome(held)) {
      return held.value;
    }
    const now = yield* DateTime.now;
    const stored = yield* book.fetch(key);
    const run = stopped(
      O.getOrElse(stored, () => book.empty(key)),
      now
    );
    MutableHashMap.set(loaded, key, run);
    return run;
  });

  const remember = Effect.fnUntraced(function* (run: Run) {
    MutableHashMap.set(loaded, book.keyOf(run), run);
    yield* PubSub.publish(changes, run);
    return run;
  });

  const commit = Effect.fn("Runs.commit", { attributes: { "runs.book": book.name } })(function* (run: Run) {
    yield* book.put(run);
    return yield* remember(run);
  });

  const exclusive = Semaphore.withPermit(turn);

  const amend = (key: Key, change: (run: Run) => Run) =>
    load(key).pipe(Effect.map(change), Effect.flatMap(commit), exclusive);

  const unstored = (run: Run) => (error: PutE) =>
    Effect.logWarning(`${book.name} could not store how a run ended`, error).pipe(Effect.andThen(remember(run)));

  const finish = (key: Key, change: (run: Run) => Run) =>
    load(key).pipe(
      Effect.map(change),
      Effect.flatMap((run) => commit(run).pipe(Effect.catch(unstored(run)))),
      exclusive,
      Effect.ignore
    );

  const settle = (key: Key, standing: (finishedAt: DateTime.Utc) => Standing) =>
    Effect.flatMap(DateTime.now, (finishedAt) => finish(key, (run) => book.settle(run, standing(finishedAt))));

  const halt = (key: Key) =>
    Effect.flatMap(DateTime.now, (finishedAt) => finish(key, (run) => stopped(run, finishedAt)));

  const idle = Effect.fn("Runs.idle", { attributes: { "runs.book": book.name } })(function* (key: Key) {
    const run = yield* FiberMap.get(runs, key);
    yield* O.match(run, { onNone: () => Effect.void, onSome: Fiber.await });
  });

  const drive = Effect.fn("Runs.drive", { attributes: { "runs.book": book.name } })(function* (
    key: Key,
    read: (from: O.Option<Cursor>) => Stream.Stream<Page, MapFailure | StepE>,
    from: O.Option<Cursor>,
    skip: HashSet.HashSet<PostLocator>,
    known: O.Option<(run: number, page: Page) => number>
  ) {
    const caughtUp = yield* Ref.make(false);
    const platform = book.platform(key);
    const failed = (failure: MapFailure) => (finishedAt: DateTime.Utc) =>
      Standing.cases.failed.make({ finishedAt, failure });
    const broken = (detail: string) => failed(MapperFailed.make({ platform, detail }));
    yield* read(from).pipe(
      Stream.mapAccum(
        () => 0,
        (run, page) => {
          const next = O.match(known, { onNone: () => 0, onSome: (advance) => advance(run, page) });
          return Tuple.make(next, A.of(Tuple.make(page, next >= limits.caughtUpAfter)));
        }
      ),
      Stream.takeUntil(([, done]) => done),
      Stream.timeoutOrElse({
        duration: limits.idle,
        orElse: () => Stream.fail(Halted.make({ halt: "idle" })),
      }),
      Stream.runForEach(([page, done]) =>
        book.prepare(key, page, skip).pipe(
          Effect.flatMap((prepared) => amend(key, (run) => book.fold(run, page, prepared))),
          Effect.andThen(Ref.set(caughtUp, done))
        )
      ),
      Effect.timeoutOrElse({
        duration: limits.deadline,
        orElse: () => Effect.fail(Halted.make({ halt: "deadline" })),
      }),
      Semaphore.withPermit(gates[platform]),
      Effect.andThen(Ref.get(caughtUp)),
      Effect.map(
        (ended) => (finishedAt: DateTime.Utc) => Standing.cases.complete.make({ finishedAt, caughtUp: ended })
      ),
      Effect.catchIf(
        isHalted,
        ({ halt }) => Effect.succeed((finishedAt: DateTime.Utc) => Standing.cases.partial.make({ finishedAt, halt })),
        (error) => book.classify(key, error).pipe(failed, Effect.succeed)
      ),
      Effect.catchCauseIf(P.not(Cause.hasInterruptsOnly), flow(Cause.pretty, broken, Effect.succeed)),
      Effect.flatMap((standing) => settle(key, standing)),
      Effect.onInterrupt(() => halt(key))
    );
  });

  const get = (key: Key) => load(key).pipe(exclusive);

  const ledgerOf: RunLedger<Key, Run, LoadE, PutE, StepE, Busy> = {
    load,
    get,
    amend,
    exclusive,
    idle,
    evict: (key) => Effect.sync(() => MutableHashMap.remove(loaded, key)),
    map: Effect.fnUntraced(function* (
      key: Key,
      mode: MapMode,
      read: (from: O.Option<Cursor>) => Stream.Stream<Page, MapFailure | StepE>
    ) {
      const current = yield* load(key);
      if (mapping(current)) {
        return yield* Effect.fail(book.busy(key));
      }
      yield* idle(key);
      const standing = book.standing(current);
      const cursor = book.cursor(current);
      const resumed = MapMode.is.resume(mode) && Standing.guards.partial(standing) && O.isSome(cursor);
      const incremental = MapMode.is.incremental(mode) && Standing.guards.complete(standing);
      const skip = resumed || incremental ? yield* book.known(current) : HashSet.empty<PostLocator>();
      const known = incremental ? skip.pipe(knownRun, O.some) : O.none();
      const startedAt = yield* DateTime.now;
      const begun = yield* commit(book.begin(current, startedAt, resumed));
      yield* FiberMap.run(runs, key, drive(key, read, resumed ? cursor : O.none(), skip, known));
      return begun;
    }, exclusive),
    watch: (key) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(changes);
          const current = yield* get(key);
          return Stream.make(current).pipe(
            Stream.concat(
              Stream.fromSubscription(subscription).pipe(Stream.filter((run) => book.same(book.keyOf(run), key)))
            ),
            Stream.takeUntil((run) => !mapping(run))
          );
        })
      ),
    stop: Effect.fn("Runs.stop", { attributes: { "runs.book": book.name } })(function* (key: Key) {
      const run = yield* FiberMap.get(runs, key);
      yield* O.match(run, { onNone: () => Effect.void, onSome: Fiber.interrupt });
      return yield* get(key);
    }),
  };
  return ledgerOf;
});
