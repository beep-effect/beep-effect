import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { MapperFailed, Page } from "@/core/locator";
import { Limits, ledger } from "@/core/runs";
import { Standing } from "@/core/standing";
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
