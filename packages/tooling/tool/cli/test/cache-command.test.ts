import { buildCacheDashboard } from "@beep/repo-cli/commands/Cache";
import { runCacheProbeLaneForTesting } from "@beep/repo-cli/test/Cache";
import { it } from "@beep/test-runner";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { NodeTestLayer } from "./support/CommandTest.ts";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
it.layer(NodeTestLayer, { timeout: "5 seconds" })("cache command", (it) => {
  it.effect("reports a non-zero inherited restoration-probe lane exit", () =>
    Effect.gen(function* () {
      const error = yield* runCacheProbeLaneForTesting(process.cwd())(["bun", "-e", "process.exit(7)"]).pipe(
        Effect.flip
      );
      const lane = yield* runCacheProbeLaneForTesting(["bun", "-e", "process.exit(0)"], process.cwd());
      expect(error.message).toContain("exited 7");
      expect(lane.exitCode).toBe(0);
    })
  );
  it.effect(
    "counts only the first remote-eligible touch and keeps correctness tripwires",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-cache-dashboard-" });
        const runs = path.join(root, "runs");
        yield* fs.makeDirectory(runs);
        const remoteEnvironment = {
          environmentVariables: {
            passthrough: ["TURBO_TOKEN=redacted-hash", "TURBO_TEAM=redacted-hash"],
          },
        };
        const task = (taskId: string, hash: string, source: string, directory: string) => ({
          taskId,
          hash,
          directory,
          cache: { status: source === "MISS" ? "MISS" : "HIT", source },
          execution: { startTime: 0, endTime: 0 },
        });
        const uncachedTask = (taskId: string, hash: string, directory: string) => ({
          taskId,
          hash,
          directory,
          execution: { startTime: 0, endTime: 0 },
        });
        const run = (
          command: string,
          startTime: number,
          endTime: number,
          tasks: ReadonlyArray<ReturnType<typeof task> | ReturnType<typeof uncachedTask>>
        ) => ({
          execution: { command, startTime, endTime },
          scm: { sha: "abc123" },
          globalCacheInputs: remoteEnvironment,
          tasks,
        });
        yield* fs.writeFileString(
          path.join(runs, "01.json"),
          encodeJson(
            run("turbo run lint", 100, 200, [
              task("@beep/foo#lint", "hash-a", "REMOTE", "packages/foo"),
              task("@beep/bar#lint", "hash-b", "MISS", "packages/bar"),
            ])
          )
        );
        yield* fs.writeFileString(
          path.join(runs, "02.json"),
          encodeJson(
            run("turbo run lint", 300, 500, [
              task("@beep/foo#lint", "hash-a", "LOCAL", "packages/foo"),
              task("@beep/bar#lint", "hash-b", "LOCAL", "packages/bar"),
            ])
          )
        );
        yield* fs.writeFileString(
          path.join(runs, "03.json"),
          encodeJson(
            run("turbo run lint --force", 600, 650, [task("@beep/baz#lint", "hash-c", "MISS", "packages/baz")])
          )
        );
        yield* fs.writeFileString(
          path.join(runs, "04.json"),
          encodeJson(
            run("turbo run lint --cache=local:w,remote:w", 700, 760, [
              task("@beep/qux#lint", "hash-d", "MISS", "packages/qux"),
            ])
          )
        );
        yield* fs.writeFileString(
          path.join(runs, "05.json"),
          encodeJson(
            run("turbo run lint --cache=local:,remote:", 800, 830, [
              uncachedTask("@beep/quux#lint", "hash-e", "packages/quux"),
            ])
          )
        );
        const logs = path.join(root, "lambda.ndjson");
        yield* fs.writeFileString(logs, '{"method":"GET","result":"HIT"}\n{"method":"PUT"}\n');
        const report = yield* buildCacheDashboard(runs, O.some(logs), ["packages/foo/src/index.ts"]);
        expect(report.runFiles).toBe(5);
        expect(report.eligibleFirstTouches).toBe(2);
        expect(report.remoteHits).toBe(1);
        expect(report.eligibleRemoteHitRate).toBe(0.5);
        expect(report.excludedForcedOrDisabled).toBe(3);
        expect(report.correctnessViolations).toEqual(["@beep/foo#lint"]);
        expect(report.lambda).toEqual({ rows: 2, reads: 1, hits: 1, puts: 1 });
        const wallTimes = A.sort(
          A.map(report.wallTimes, ({ mode, p50Ms, p95Ms, runs }) => ({ mode, p50Ms, p95Ms, runs })),
          Order.mapInput(Order.String, (row: { readonly mode: string }) => row.mode)
        );
        expect(wallTimes).toEqual([
          { mode: "disabled", runs: 1, p50Ms: 30, p95Ms: 30 },
          { mode: "forced", runs: 2, p50Ms: 50, p95Ms: 60 },
          { mode: "remote-eligible", runs: 2, p50Ms: 100, p95Ms: 200 },
        ]);
      }),
    15000
  );
});
