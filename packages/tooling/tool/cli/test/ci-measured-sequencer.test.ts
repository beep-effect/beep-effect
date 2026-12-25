import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { createVitest } from "vitest/node";
import type { BaseSequencer } from "vitest/node";

type SharedConfigModule = { readonly makeMeasuredSequencer: (shardPlan: typeof plan) => typeof BaseSequencer };

const sharedConfig = new URL("../../../../../vitest.shared.ts", import.meta.url).href;

const plan = {
  fileMilliseconds: {
    "own-long.test.ts": 900,
    "own-short.test.ts": 100,
    "shared-long.test.ts": 5000,
    "shared-middle.test.ts": 700,
    "shared-short.test.ts": 10,
  },
  shards: [
    ["own-long.test.ts", "own-short.test.ts", "shared-long.test.ts", "shared-middle.test.ts", "shared-short.test.ts"],
    [],
  ],
};
const names = [...R.keys(plan.fileMilliseconds), "shared-new.test.ts"];

const startOrder = Effect.fnUntraced(function* (shard: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "measured-sequencer-" });
  const root = yield* fs.realPath(directory);
  yield* Effect.forEach(
    names,
    (name) =>
      fs.writeFileString(
        path.join(root, name),
        Str.repeat("x", name === "own-short.test.ts" || name === "shared-short.test.ts" ? 500 : 1)
      ),
    { concurrency: 1 }
  );
  const vitest = yield* Effect.acquireRelease(
    Effect.promise(() =>
      createVitest({
        root,
        config: false,
        watch: false,
        shard,
        projects: [
          { extends: true, test: { name: "isolated", include: ["own-*.test.ts"], isolate: true } },
          { extends: true, test: { name: "shared", include: ["shared-*.test.ts"], isolate: false } },
        ],
      })
    ),
    (context) => Effect.promise(() => context.close())
  );
  const shared: SharedConfigModule = yield* Effect.promise(() => import(/* @vite-ignore */ sharedConfig));
  const Sequencer = shared.makeMeasuredSequencer(plan);
  const specifications = yield* Effect.promise(() => vitest.globTestSpecifications());
  const sorted = yield* Effect.promise(() => new Sequencer(vitest).sort(specifications));
  return A.map(sorted, (file) => path.basename(file.moduleId));
});

it.layer(NodeServices.layer)("measured sequencer", (it) => {
  it.effect("starts each project's unknown files and then its longest files first in a planned shard", () =>
    Effect.gen(function* () {
      const order = yield* startOrder("1/2");
      expect(order).toEqual([
        "own-long.test.ts",
        "own-short.test.ts",
        "shared-new.test.ts",
        "shared-long.test.ts",
        "shared-middle.test.ts",
        "shared-short.test.ts",
      ]);
    })
  );

  it.effect("keeps Vitest's larger-file-first order for a shard count the plan does not hold", () =>
    Effect.gen(function* () {
      const order = yield* startOrder("1/3");
      expect([order[0], order[2]]).toEqual(["own-short.test.ts", "shared-short.test.ts"]);
    })
  );
});
