import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { createVitest } from "vitest/node";
import { makeTimedSequencer } from "../vitest.sequencer.ts";
import type { TestSpecification } from "vitest/node";

const timings = {
  "own-long.test.ts": 900,
  "own-short.test.ts": 100,
  "shared-deleted.test.ts": 60_000,
  "shared-long.test.ts": 5000,
  "shared-middle.test.ts": 700,
  "shared-short.test.ts": 10,
};
const names = [
  "own-long.test.ts",
  "own-new.test.ts",
  "own-short.test.ts",
  "shared-long.test.ts",
  "shared-middle.test.ts",
  "shared-new.test.ts",
  "shared-short.test.ts",
];

const fixtureRoot = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "timed-sequencer-" });
  const root = yield* fs.realPath(directory);
  yield* Effect.forEach(
    names,
    (name) =>
      fs.writeFileString(path.join(root, name), Str.repeat("x", Str.endsWith("-short.test.ts")(name) ? 500 : 1)),
    { concurrency: 1 }
  );
  return root;
});

const jobOrder = Effect.fnUntraced(function* (options: {
  readonly fileMilliseconds: Readonly<Record<string, number>>;
  readonly root: string;
  readonly shard?: string;
  readonly collected?: (files: ReadonlyArray<TestSpecification>) => ReadonlyArray<TestSpecification>;
}) {
  const path = yield* Path.Path;
  const vitest = yield* Effect.acquireRelease(
    Effect.promise(() =>
      createVitest({
        root: options.root,
        config: false,
        watch: false,
        ...(options.shard === undefined ? {} : { shard: options.shard }),
        projects: [
          { extends: true, test: { name: "isolated", include: ["own-*.test.ts"], isolate: true } },
          { extends: true, test: { name: "shared", include: ["shared-*.test.ts"], isolate: false } },
        ],
      })
    ),
    (context) => Effect.promise(() => context.close())
  );
  const Sequencer = makeTimedSequencer(options.fileMilliseconds);
  const sequencer = new Sequencer(vitest);
  const collected = yield* Effect.promise(() => vitest.globTestSpecifications());
  const specifications = A.copy(options.collected === undefined ? collected : options.collected(collected));
  const own =
    options.shard === undefined ? specifications : yield* Effect.promise(() => sequencer.shard(specifications));
  const sorted = yield* Effect.promise(() => sequencer.sort(own));
  return A.map(sorted, (file) => path.basename(file.moduleId));
});

it.layer(NodeServices.layer, { timeout: "30 seconds" })("timed sequencer", (it) => {
  it.effect.each([
    { title: "saved timings with a new and a deleted file", fileMilliseconds: timings },
    { title: "no saved timings", fileMilliseconds: {} },
  ])("separate shard jobs run every collected file exactly once: $title", ({ fileMilliseconds }) =>
    Effect.gen(function* () {
      const root = yield* fixtureRoot();
      const jobs = yield* Effect.forEach(
        [1, 2, 3],
        (index) =>
          jobOrder({
            fileMilliseconds,
            root,
            shard: `${index}/3`,
            collected: index === 2 ? A.reverse : A.fromIterable,
          }),
        { concurrency: 1 }
      );
      expect(A.every(jobs, A.isReadonlyArrayNonEmpty)).toBe(true);
      expect(A.sort(A.flatten(jobs), Order.String)).toEqual(names);
    })
  );

  it.effect("starts each project's untimed files and then its longest files first in a shard", () =>
    Effect.gen(function* () {
      const root = yield* fixtureRoot();
      const order = yield* jobOrder({ fileMilliseconds: timings, root, shard: "1/1" });
      expect(order).toEqual([
        "own-new.test.ts",
        "own-long.test.ts",
        "own-short.test.ts",
        "shared-new.test.ts",
        "shared-long.test.ts",
        "shared-middle.test.ts",
        "shared-short.test.ts",
      ]);
    })
  );

  it.effect("keeps Vitest's larger-file-first order without a shard", () =>
    Effect.gen(function* () {
      const root = yield* fixtureRoot();
      const order = yield* jobOrder({ fileMilliseconds: timings, root });
      expect(A.sort(order, Order.String)).toEqual(names);
      expect([order[0], order[3]]).toEqual(["own-short.test.ts", "shared-short.test.ts"]);
    })
  );
});
