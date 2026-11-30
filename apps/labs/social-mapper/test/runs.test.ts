import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { Standing } from "@/core/inventory";
import { Library } from "@/core/library";
import { CollectionLocator, Locator, MapperFailed, Page, RedGifsTarget } from "@/core/locator";
import {
  DzenMapper,
  FacebookMapper,
  FanslyMapper,
  InstagramMapper,
  OnlyFansMapper,
  PinterestMapper,
  RedditMapper,
  RedGifsMapper,
  SnapchatMapper,
  ThreadsMapper,
  TikTokMapper,
  VscoMapper,
  XMapper,
  YouTubeMapper,
} from "@/core/mapper";
import { Limits, ledger } from "@/core/runs";
import { Inventories } from "@/core/store";
import type { MapFailure } from "@/core/locator";

const counter = (key: string, standing: Standing, pages: number) => ({ key, standing, pages });

type Counter = ReturnType<typeof counter>;

const counters = Effect.fn("counters")(function* (
  fetched: Ref.Ref<number>,
  put: (run: Counter) => Effect.Effect<void, MapFailure> = () => Effect.void
) {
  return yield* ledger(
    {
      name: "Counters",
      same: Str.Equivalence,
      keyOf: ({ key }: Counter) => key,
      platform: () => "redgifs",
      empty: (key) => counter(key, Standing.cases.unmapped.make({}), 0),
      standing: ({ standing }) => standing,
      cursor: () => O.none(),
      begin: ({ key, pages }, startedAt, resumed) =>
        counter(key, Standing.cases.mapping.make({ startedAt, resumed }), pages),
      settle: ({ key, pages }, standing) => counter(key, standing, pages),
      fold: ({ key, standing, pages }) => counter(key, standing, pages + 1),
      fetch: () =>
        Effect.as(
          Ref.update(fetched, (count) => count + 1),
          O.none()
        ),
      put,
      known: () => Effect.succeed(HashSet.empty()),
      prepare: () => Effect.void,
      classify: (_, error: MapFailure) => error,
      busy: (key) => MapperFailed.make({ platform: "redgifs", detail: `${key} is busy` }),
    },
    Limits.make({})
  );
});

describe("run ledger", () => {
  it.effect("reads a record again from its store once it is evicted", () =>
    Effect.gen(function* () {
      const fetched = yield* Ref.make(0);
      const runs = yield* counters(fetched);
      yield* runs.map("example", "fresh", () => Stream.make(Page.make({}), Page.make({})));
      const ended = yield* Stream.runLast(runs.watch("example"));
      yield* runs.evict("example");
      const reloaded = yield* runs.get("example");
      const reads = yield* Ref.get(fetched);
      assertSome(
        O.map(ended, ({ pages }) => pages),
        2
      );
      expect(Standing.guards.unmapped(reloaded.standing)).toBe(true);
      expect(reads).toBe(2);
    })
  );

  it.effect("ends a run in memory when storing how it ended fails, so it can be mapped again", () =>
    Effect.gen(function* () {
      const fetched = yield* Ref.make(0);
      const runs = yield* counters(fetched, ({ standing }) =>
        Standing.guards.mapping(standing)
          ? Effect.void
          : Effect.fail(MapperFailed.make({ platform: "redgifs", detail: "database is locked" }))
      );
      yield* runs.map("example", "fresh", () => Stream.make(Page.make({})));
      const ended = yield* Stream.runLast(runs.watch("example"));
      const current = yield* runs.get("example");
      assertSome(
        O.map(ended, ({ standing }) => Standing.guards.complete(standing)),
        true
      );
      expect(Standing.guards.complete(current.standing)).toBe(true);
      const again = yield* runs.map("example", "fresh", () => Stream.make(Page.make({})));
      expect(Standing.guards.mapping(again.standing)).toBe(true);
    })
  );
});

const source = CollectionLocator.make(
  Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
);

const Shelved = Library.layer().pipe(
  Layer.provideMerge(Inventories.layer),
  Layer.provide(
    Layer.mergeAll(
      KeyValueStore.layerMemory,
      Layer.succeed(RedGifsMapper, { pages: () => Stream.concat(Stream.make(Page.make({})), Stream.never) }),
      Layer.succeed(DzenMapper, { pages: () => Stream.empty }),
      Layer.succeed(FacebookMapper, { pages: () => Stream.empty }),
      Layer.succeed(FanslyMapper, { pages: () => Stream.empty }),
      Layer.succeed(InstagramMapper, { pages: () => Stream.empty }),
      Layer.succeed(OnlyFansMapper, { pages: () => Stream.empty }),
      Layer.succeed(PinterestMapper, { pages: () => Stream.empty }),
      Layer.succeed(RedditMapper, { pages: () => Stream.empty }),
      Layer.succeed(SnapchatMapper, { pages: () => Stream.empty }),
      Layer.succeed(ThreadsMapper, { pages: () => Stream.empty }),
      Layer.succeed(TikTokMapper, { pages: () => Stream.empty }),
      Layer.succeed(VscoMapper, { pages: () => Stream.empty }),
      Layer.succeed(XMapper, { pages: () => Stream.empty }),
      Layer.succeed(YouTubeMapper, { pages: () => Stream.empty })
    )
  )
);

describe("library forget", () => {
  it.layer(Shelved, { timeout: "10 seconds" })((it) => {
    it.effect("refuses to forget a listing a run is reading and forgets it once stopped", () =>
      Effect.gen(function* () {
        const library = yield* Library;
        yield* library.map(source, "fresh");
        const refused = yield* Effect.flip(library.forget(source));
        yield* library.stop(source);
        yield* library.forget(source);
        const listed = yield* library.list;
        expect(refused._tag).toBe("Busy");
        expect(listed).toEqual([]);
      })
    );
  });
});
