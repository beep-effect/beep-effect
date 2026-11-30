/**
 * The mapped listings a user keeps: start a run, watch it, stop it, and read
 * what it stored.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { Inventory } from "./inventory.ts";
import { CollectionLocatorFromUrl, Locator, MapperFailed } from "./locator.ts";
import { pages } from "./mapper.ts";
import { Limits, ledger } from "./runs.ts";
import { Inventories, StoreFailed } from "./store.ts";
import type * as B from "effect/Brand";
import type { SavedFile } from "./inventory.ts";
import type { CollectionLocator, MapFailure, PostLocator } from "./locator.ts";
import type { Mappers } from "./mapper.ts";
import type { MapMode } from "./runs.ts";

export { Limits, MapMode } from "./runs.ts";

const $I = $SocialMapperId.create("core/library");

/**
 * **Example** (Wait for a run that is in the way)
 *
 * ```ts import.meta.vitest name="Wait for a run that is in the way"
 * import { Busy } from "@/core/library"
 * import { CollectionLocator, Locator, RedGifsTarget } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const source = CollectionLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
 * )
 * const outcome = Effect.fail(Busy.make({ source })).pipe(
 *   Effect.catchTag("Busy", ({ source }) => Effect.succeed(source.platform))
 * )
 * Effect.runSync(outcome) // => "redgifs"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class Busy extends S.TaggedError<Busy, B.Brand<"Busy">>($I`Busy`)(
  "Busy",
  { source: CollectionLocatorFromUrl },
  $I.annoteError<Busy>("Busy", { description: "A run is already reading this listing." })
) {}

const sameSource = S.toEquivalence(Locator);

const isStoreFailed = S.is(StoreFailed);

/**
 * The mapped listings a user keeps, and the runs that fill them.
 *
 * **Details**
 *
 * `map` starts a run and returns at once with the record as the run begins;
 * `watch` follows it page by page and ends when the run does. A run belongs
 * to the library and not to its caller, so it survives the caller going
 * away and `stop` can end it from anywhere. One run reads a listing at a
 * time, and one run reads a platform at a time, so a second listing of the
 * same site waits its turn. Every way a run can end is stored as the
 * record's {@link Standing}: nothing is reported only in a log.
 *
 * **Gotchas**
 *
 * A record found in the `mapping` state when it is first loaded belonged to a
 * process that died. It reads as `partial`, stopped, and is not rewritten
 * until something changes it.
 *
 * **Example** (Map a listing and wait for the run)
 *
 * ```ts import.meta.vitest name="Map a listing and wait for the run"
 * import { Library } from "@/core/library"
 * import { CollectionLocator, Locator, RedGifsTarget } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 * import * as Stream from "effect/Stream"
 *
 * const source = CollectionLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
 * )
 * const mapped = Effect.gen(function* () {
 *   const library = yield* Library
 *   yield* library.map(source, "fresh")
 *   return yield* Stream.runLast(library.watch(source))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Library extends Context.Service<
  Library,
  {
    readonly get: (source: CollectionLocator) => Effect.Effect<Inventory, StoreFailed>;
    readonly list: Effect.Effect<ReadonlyArray<Inventory>, StoreFailed>;
    readonly map: (source: CollectionLocator, mode: MapMode) => Effect.Effect<Inventory, Busy | StoreFailed>;
    readonly watch: (source: CollectionLocator) => Stream.Stream<Inventory, StoreFailed>;
    readonly stop: (source: CollectionLocator) => Effect.Effect<Inventory, StoreFailed>;
    readonly forget: (source: CollectionLocator) => Effect.Effect<void, Busy | StoreFailed>;
    readonly record: (
      source: CollectionLocator,
      post: PostLocator,
      file: SavedFile
    ) => Effect.Effect<Inventory, StoreFailed>;
  }
>()($I`Library`) {
  static readonly layer = (limits: Limits = Limits.make({})): Layer.Layer<Library, never, Inventories | Mappers> =>
    Layer.effect(
      Library,
      Effect.gen(function* () {
        const store = yield* Inventories;
        const mappers = yield* Effect.context<Mappers>();
        const runs = yield* ledger(
          {
            name: "Library",
            same: sameSource,
            keyOf: ({ source }: Inventory) => source,
            platform: ({ platform }: CollectionLocator) => platform,
            empty: Inventory.empty,
            standing: ({ standing }) => standing,
            cursor: ({ cursor }) => cursor,
            begin: (inventory, startedAt, resumed) => Inventory.begin(inventory, startedAt, resumed),
            settle: (inventory, standing) => Inventory.settle(inventory, standing),
            fold: (inventory, page) => Inventory.absorb(inventory, page),
            fetch: store.get,
            put: store.put,
            known: flow(Inventory.known, Effect.succeed),
            prepare: () => Effect.void,
            classify: (source, error: MapFailure | StoreFailed): MapFailure =>
              isStoreFailed(error) ? MapperFailed.make({ platform: source.platform, detail: error.detail }) : error,
            busy: (source) => Busy.make({ source }),
          },
          limits
        );

        return {
          get: runs.get,
          list: store.list.pipe(
            Effect.flatMap(Effect.forEach(({ source }) => runs.get(source), { concurrency: 1 })),
            Effect.withSpan("Library.list")
          ),
          map: Effect.fn("Library.map")((source: CollectionLocator, mode: MapMode) =>
            runs.map(source, mode, (from) => Stream.provideContext(pages(source, from), mappers))
          ),
          watch: runs.watch,
          stop: runs.stop,
          forget: Effect.fn("Library.forget")(function* (source: CollectionLocator) {
            const current = yield* runs.load(source);
            if (Inventory.mapping(current)) {
              return yield* Busy.make({ source });
            }
            yield* runs.idle(source);
            yield* store.remove(source);
            yield* runs.evict(source);
          }, runs.exclusive),
          record: Effect.fn("Library.record")((source: CollectionLocator, post: PostLocator, file: SavedFile) =>
            runs.amend(source, Inventory.record(post, file))
          ),
        };
      })
    );
}
