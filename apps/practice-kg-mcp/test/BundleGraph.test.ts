import * as NodeURL from "node:url";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import { assertBundleGraph, forbiddenBundleInputs } from "../src/BundleGraph.ts";
import { PackageFailure } from "../src/PracticeKgMcp.errors.ts";
import { reachable } from "./support/observability-server-entry.ts";

const hasBunBuild = P.isFunction(Reflect.get(globalThis.Bun, "build"));

describe("bundle graph", () => {
  it("flags OpenTelemetry SDK and observability server inputs", () => {
    expect(
      forbiddenBundleInputs([
        "apps/practice-kg-mcp/src/bin.ts",
        "node_modules/@effect/opentelemetry/dist/NodeSdk.js",
        "packages/foundation/capability/observability/src/server/index.ts",
        "packages/foundation/capability/observability/src/experimental/server/OtlpPacketLab.ts",
        "node_modules/@beep/observability/experimental/server",
        "packages/foundation/capability/observability/src/catalog/index.ts",
      ])
    ).toEqual([
      "node_modules/@beep/observability/experimental/server",
      "node_modules/@effect/opentelemetry/dist/NodeSdk.js",
      "packages/foundation/capability/observability/src/experimental/server/OtlpPacketLab.ts",
      "packages/foundation/capability/observability/src/server/index.ts",
    ]);
  });

  it.effect.runIf(hasBunBuild)(
    "proves the host entrypoint cannot reach the OpenTelemetry SDK or the observability server",
    () =>
      Effect.gen(function* () {
        const inputs = yield* assertBundleGraph(NodeURL.fileURLToPath(new URL("../src/bin.ts", import.meta.url)));
        expect(inputs).toBeGreaterThan(100);
        expect(reachable).toBeDefined();
        const refused = yield* Effect.flip(
          assertBundleGraph(NodeURL.fileURLToPath(new URL("./support/observability-server-entry.ts", import.meta.url)))
        );
        expect(refused).toBeInstanceOf(PackageFailure);
        expect(Str.includes("observability/src/server/")(refused.message)).toBe(true);
      }),
    { timeout: 120_000 }
  );
});
