import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";

class ProbeSharding extends Context.Service<ProbeSharding, { readonly runner: string }>()("ClusterRoutingProbe") {}

const Sharding = { Sharding: ProbeSharding };
const clusterRoot =
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: standalone canary selector is not run through Turbo
  Bun.env.BEEP_CLUSTER_CANARY_ROOT ??
  dirname(Bun.resolveSync("@alchemy.run/effect-cluster/package.json", import.meta.dir));
const transpiler = new Bun.Transpiler({ loader: "ts" });
const loadRouting = (relative: string, joined: unknown) => {
  const source = readFileSync(join(clusterRoot, relative), "utf8");
  const patchedStart = source.indexOf("const inCluster = makeNamespace(");
  const start = patchedStart >= 0 ? patchedStart : source.indexOf("const self = remote(");
  const end = source.indexOf("return provide(", start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const body = transpiler.transformSync(source.slice(start, end));
  return new Function(
    "makeNamespace",
    "objects",
    "remote",
    "Effect",
    "Sharding",
    "Option",
    "Deferred",
    "joined",
    `${body}\nreturn self;`
  )(
    () => ({
      marker: "preserved",
      getByName: (id: string) => Effect.map(Sharding.Sharding, (sharding) => ({ id, sharding })),
    }),
    {},
    (namespace: unknown) => namespace,
    Effect,
    Sharding,
    Option,
    Deferred,
    joined
  );
};

for (const relative of ["src/ObjectHost.ts", "lib/ObjectHost.js"]) {
  describe(relative, () => {
    test("a background call uses the joined runner's Sharding", async () => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const joined = yield* Deferred.make();
          const runner = { runner: "joined" };
          const namespace = loadRouting(relative, joined);
          expect(namespace.marker).toBe("preserved");
          yield* Deferred.succeed(joined, { sharding: runner });
          expect(yield* namespace.getByName("account/1")).toEqual({ id: "account/1", sharding: runner });
        })
      );
    });

    test("an entity handler keeps its existing Sharding without waiting for join", async () => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const joined = yield* Deferred.make();
          const current = { runner: "current" };
          const namespace = loadRouting(relative, joined);
          const result = yield* Effect.provideService(namespace.getByName("account/2"), Sharding.Sharding, current);
          expect(result).toEqual({ id: "account/2", sharding: current });
        })
      );
    });

    test("a call started before join waits and remains interruptible", async () => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const joined = yield* Deferred.make();
          const namespace = loadRouting(relative, joined);
          const waiting = yield* Effect.forkChild(namespace.getByName("account/3"));
          yield* Effect.yieldNow;
          expect(waiting.pollUnsafe()).toBeUndefined();
          yield* Deferred.succeed(joined, { sharding: { runner: "later" } });
          expect(yield* Fiber.join(waiting)).toEqual({ id: "account/3", sharding: { runner: "later" } });
          const neverJoined = yield* Deferred.make();
          const cancelled = yield* Effect.forkChild(loadRouting(relative, neverJoined).getByName("account/4"));
          yield* Fiber.interrupt(cancelled);
        })
      );
    });
  });
}
