import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import {
  runTurboConfigProof,
  summarizeTurboDryRunOutput,
  summarizeTurboQueryAffectedOutput,
  TurboConfigProofOptions,
  TurboConfigProofSelectorMode,
} from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeChildProcessSpawner } from "@effect/platform-node";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const FileSystemLayer = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);
// `Git` over the platform spawner: the inventories list the visible tree through the kit (W7b, SPEC D-19).
const PlatformLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    BunCrypto.layer,
    FileSystemLayer,
    NodeChildProcessSpawner.layer.pipe(Layer.provideMerge(FileSystemLayer))
  )
);
const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
it.layer(PlatformLayer, { concurrent: false, timeout: "30 seconds" })("quality artifact generators", (it) => {
  it.effect("summarizes Turbo affected query output with banner text", () =>
    Effect.gen(function* () {
      const summary = yield* summarizeTurboQueryAffectedOutput(`• turbo 2.9.16
{
  "data": {
    "affectedTasks": {
      "items": [
        {
          "name": "lint",
          "package": { "name": "@beep/demo" },
          "reason": { "__typename": "TaskFileChanged" }
        },
        {
          "name": "check",
          "package": { "name": "@beep/demo" },
          "reason": { "__typename": "TaskGlobalDepsChanged" }
        },
        {
          "name": "lint",
          "package": { "name": "@beep/other" },
          "reason": { "__typename": "TaskFileChanged" }
        }
      ]
    }
  }
}
`);

      expect(summary.total).toBe(3);
      expect(summary.packages).toBe(2);
      expect(summary.byTask).toEqual({ check: 1, lint: 2 });
      expect(summary.byReason).toEqual({ TaskFileChanged: 2, TaskGlobalDepsChanged: 1 });
    })
  );

  it.effect("binds the requested source range to the query and every dry run for both selectors", () =>
    Effect.forEach(
      [TurboConfigProofSelectorMode.Enum.affected, TurboConfigProofSelectorMode.Enum["filter-range"]],
      (selector) =>
        Effect.gen(function* () {
          const spawner = ScriptedSpawner.make((_command, args) => ({
            stdout: A.contains(args, "query")
              ? '{"data":{"affectedTasks":{"items":[]}}}'
              : '{"packages":[],"tasks":[]}',
          }));
          const base = "refs/tags/requested-proof-base";
          const head = "refs/heads/requested-proof-head";
          const report = yield* runTurboConfigProof(
            "/repo",
            TurboConfigProofOptions.make({ base, head, selector, tasks: ["lint", "check"] })
          ).pipe(provideSpawner(spawner));

          const requestedRange = expect.objectContaining({
            env: expect.objectContaining({ TURBO_SCM_BASE: base, TURBO_SCM_HEAD: head }),
            extendEnv: true,
          });
          expect(spawner.spawns).toEqual([requestedRange, requestedRange, requestedRange]);
          expect(spawner.spawns[0]?.args).toContain(base);
          expect(spawner.spawns[0]?.args).toContain(head);
          expect(report.base).toBe(base);
          expect(report.head).toBe(head);
          expect(A.map(report.dryRuns, (dryRun) => dryRun.task)).toEqual(["lint", "check"]);
        }),
      { concurrency: 1 }
    )
  );

  it.effect("rejects absent or malformed affected-query task arrays", () =>
    Effect.forEach(
      [
        "",
        "{}",
        '{"data":null}',
        '{"data":{"affectedTasks":{"items":{}}}}',
        '{"data":{"affectedTasks":{"items":[null]}}}',
      ],
      (output) =>
        summarizeTurboQueryAffectedOutput(output).pipe(
          Effect.flip,
          Effect.map((error) => expect(error._tag).toBe("TurboConfigProofError"))
        ),
      { concurrency: 1 }
    )
  );

  it.effect("rejects absent or malformed dry-run task arrays", () =>
    Effect.forEach(
      ["", "{}", '{"tasks":"missing"}', '{"tasks":[null]}', '{"tasks":[],"packages":{}}'],
      (output) =>
        summarizeTurboDryRunOutput(output).pipe(
          Effect.flip,
          Effect.map((error) => expect(error._tag).toBe("TurboConfigProofError"))
        ),
      { concurrency: 1 }
    )
  );

  it.effect("does not retain synthetic native payload values in parser failures", () => {
    const sentinel = "synthetic-native-payload-must-not-be-retained";
    return Effect.forEach(
      [
        summarizeTurboDryRunOutput(`{"${sentinel}":`),
        summarizeTurboDryRunOutput(encodeJson({ tasks: sentinel })),
        summarizeTurboQueryAffectedOutput(encodeJson({ data: { affectedTasks: { items: sentinel } } })),
      ],
      (parse) =>
        parse.pipe(
          Effect.flip,
          Effect.map((error) => expect(encodeJson(error)).not.toContain(sentinel))
        ),
      { concurrency: 1 }
    );
  });

  it.effect("preserves explicitly empty native selections", () =>
    Effect.gen(function* () {
      const query = yield* summarizeTurboQueryAffectedOutput('{"data":{"affectedTasks":{"items":[]}}}');
      const dry = yield* summarizeTurboDryRunOutput('{"tasks":[]}');
      expect(query.total).toBe(0);
      expect(query.packages).toBe(0);
      expect(dry.total).toBe(0);
      expect(dry.packages).toBe(0);
    })
  );

  it.effect("summarizes Turbo dry-run output by task and cache status", () =>
    Effect.gen(function* () {
      const summary = yield* summarizeTurboDryRunOutput(`• turbo 2.9.16
{
  "packages": ["@beep/demo", "@beep/other"],
  "tasks": [
    {
      "task": "lint",
      "package": "@beep/demo",
      "cache": { "status": "HIT" }
    },
    {
      "task": "lint",
      "package": "@beep/other",
      "cache": { "status": "MISS" }
    },
    {
      "taskId": "@beep/demo#check",
      "package": "@beep/demo",
      "cacheStatus": "MISS"
    }
  ]
}
`);

      expect(summary.total).toBe(3);
      expect(summary.packages).toBe(2);
      expect(summary.byTask).toEqual({ check: 1, lint: 2 });
      expect(summary.byStatus).toEqual({ HIT: 1, MISS: 2 });
    })
  );
});
