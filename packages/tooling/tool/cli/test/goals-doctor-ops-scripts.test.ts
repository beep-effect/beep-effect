import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  GoalExplorationPathState,
  goalPacketFindings,
  makeGoalPacketFilesystemReader,
} from "@beep/repo-cli/commands/Goals/Doctor";
import { GoalPacketRecord } from "@beep/repo-cli/commands/Goals/Inventory";
import { makeKnowledgeDoctorMemoryTree, makeKnowledgeGoalPacketReader } from "@beep/repo-cli/commands/Knowledge";
import { it } from "@beep/test-runner";
import * as NodePath from "@effect/platform-node/NodePath";
import { assert, describe } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import type { GoalPacketReader } from "@beep/repo-cli/commands/Goals/Doctor";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const memoryLayer = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer);

const COMPLETION_GATE = {
  operator: "yeet",
  requiresPullRequest: true,
  requiresMergeable: true,
  statement: "Ship via yeet.",
  grandfathered: false,
};

const manifestText = (extra: Readonly<Record<string, unknown>>): string =>
  encodeJson({
    schemaVersion: "initiative-manifest/v2",
    initiative: { id: "demo", status: "active" },
    lifecycle: "active",
    completionGate: COMPLETION_GATE,
    ...extra,
  });

const record = (text: string): GoalPacketRecord =>
  GoalPacketRecord.make({
    slug: "demo",
    packetPath: "goals/demo",
    manifestPath: "goals/demo/ops/manifest.json",
    readmePath: "goals/demo/README.md",
    manifestText: text,
  });

const stubReader = (files: {
  readonly ops?: ReadonlyArray<string>;
  readonly research?: ReadonlyArray<string>;
}): GoalPacketReader<never, never> => ({
  decisionFiles: () => Effect.succeed(A.empty<string>()),
  readDecision: () => Effect.succeed(""),
  readDocument: () => Effect.succeedNone,
  explorationPath: () => Effect.succeed(GoalExplorationPathState.Enum.present),
  opsFiles: () => Effect.succeed(files.ops ?? A.empty<string>()),
  researchFiles: () => Effect.succeed(files.research ?? A.empty<string>()),
  readReflection: () => Effect.succeed(""),
  reflectionFiles: () => Effect.succeed(A.empty<string>()),
});

describe("goal packet code files", () => {
  it.effect("blocks on every TypeScript or JavaScript file under ops/ and research/", () =>
    Effect.gen(function* () {
      const reader = stubReader({
        ops: ["ops/.scratch/probe.ts", "ops/bench.mjs", "ops/manifest.json", "ops/nested/view.tsx"],
        research: ["research/SOURCES.md", "research/evidence/replay.cts", "research/evidence/run.json"],
      });
      const { findings } = yield* goalPacketFindings(
        record(
          manifestText({
            researchReports: ["research/SOURCES.md", "research/evidence/replay.cts", "research/evidence/run.json"],
          })
        ),
        reader
      );
      assert.deepStrictEqual(
        A.map(
          A.filter(findings, ({ kind }) => kind === "code-in-packet"),
          ({ key, severity }) => ({ key, severity })
        ),
        [
          { key: "demo code-in-packet ops/.scratch/probe.ts", severity: "blocking" },
          { key: "demo code-in-packet ops/bench.mjs", severity: "blocking" },
          { key: "demo code-in-packet ops/nested/view.tsx", severity: "blocking" },
          { key: "demo code-in-packet research/evidence/replay.cts", severity: "blocking" },
        ]
      );
    })
  );

  it.effect("checks a packet whose manifest does not parse", () =>
    Effect.gen(function* () {
      const { findings } = yield* goalPacketFindings(record("{"), stubReader({ ops: ["ops/bench.ts"] }));
      assert.deepStrictEqual(
        A.map(findings, (finding) => finding.key),
        ["demo code-in-packet ops/bench.ts", "demo manifest-invalid"]
      );
    })
  );

  it.effect("the tree reader lists every tracked file under one packet's ops/", () =>
    Effect.gen(function* () {
      const tree = makeKnowledgeDoctorMemoryTree({
        files: {
          "goals/demo/ops/manifest.json": "{}",
          "goals/demo/ops/nested/b.ts": "",
          "goals/demo/ops/a.ts": "",
          "goals/demo/SPEC.md": "",
          "goals/demo-two/ops/c.ts": "",
        },
      });
      const reader = makeKnowledgeGoalPacketReader(tree);
      const opsFiles1 = yield* reader.opsFiles("goals/demo");
      assert.deepStrictEqual(opsFiles1, ["ops/a.ts", "ops/manifest.json", "ops/nested/b.ts"]);
      const opsFiles2 = yield* reader.opsFiles("goals/demo-two");
      assert.deepStrictEqual(opsFiles2, ["ops/c.ts"]);
      const opsFiles3 = yield* reader.opsFiles("goals/absent");
      assert.deepStrictEqual(opsFiles3, []);
    })
  );

  it.effect("the tree reader lists every tracked file under one packet's research/", () =>
    Effect.gen(function* () {
      const tree = makeKnowledgeDoctorMemoryTree({
        files: {
          "goals/demo/research/SOURCES.md": "",
          "goals/demo/research/evidence/run.json": "",
          "goals/demo/research/.gitkeep": "",
          "goals/demo/ops/manifest.json": "{}",
          "goals/demo-two/research/notes.md": "",
        },
      });
      const reader = makeKnowledgeGoalPacketReader(tree);
      const researchFiles1 = yield* reader.researchFiles("goals/demo");
      assert.deepStrictEqual(researchFiles1, [
        "research/.gitkeep",
        "research/SOURCES.md",
        "research/evidence/run.json",
      ]);
      const researchFiles2 = yield* reader.researchFiles("goals/demo-two");
      assert.deepStrictEqual(researchFiles2, ["research/notes.md"]);
      const researchFiles3 = yield* reader.researchFiles("goals/absent");
      assert.deepStrictEqual(researchFiles3, []);
    })
  );

  it.layer(memoryLayer, { timeout: "30 seconds" })((it) => {
    it.effect("the filesystem reader lists files, not directories, at any depth", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const packet = "/repo/goals/demo";
        yield* fs.makeDirectory(path.join(packet, "ops", "nested", "empty"), { recursive: true });
        yield* fs.writeFileString(path.join(packet, "ops", "a.ts"), "");
        yield* fs.writeFileString(path.join(packet, "ops", "nested", "b.ts"), "");
        const reader = makeGoalPacketFilesystemReader();
        const opsFiles4 = yield* reader.opsFiles(packet);
        assert.deepStrictEqual(opsFiles4, ["ops/a.ts", "ops/nested/b.ts"]);
        const opsFiles5 = yield* reader.opsFiles(path.join(packet, "absent"));
        assert.deepStrictEqual(opsFiles5, []);
        yield* fs.makeDirectory(path.join(packet, "research", "evidence"), { recursive: true });
        yield* fs.writeFileString(path.join(packet, "research", "SOURCES.md"), "");
        yield* fs.writeFileString(path.join(packet, "research", "evidence", "run.json"), "");
        const researchFiles4 = yield* reader.researchFiles(packet);
        assert.deepStrictEqual(researchFiles4, ["research/SOURCES.md", "research/evidence/run.json"]);
        const researchFiles5 = yield* reader.researchFiles(path.join(packet, "absent"));
        assert.deepStrictEqual(researchFiles5, []);
      })
    );
  });
});
