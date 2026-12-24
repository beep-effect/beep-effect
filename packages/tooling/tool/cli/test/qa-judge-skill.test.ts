import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { QaJudgeContract, QaJudgeSkillOptions, runQaJudgeSkill } from "@beep/repo-cli/commands/Qa";
import { renderSkillMarkdown } from "@beep/skill-contract";
import { it } from "@beep/test-runner";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeStdio from "@effect/platform-node/NodeStdio";
import { expect, vi } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as Str from "effect/String";

const PlatformLayer = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer, NodeStdio.layer);
const expectedMarkdown = Result.getOrThrow(renderSkillMarkdown(QaJudgeContract));

it.layer(PlatformLayer, { timeout: "30 seconds" })("commands/Qa judge-skill", (it) => {
  it.effect("writes the rendered artifact bytes to the requested path, creating parent directories", () =>
    Effect.acquireUseRelease(
      Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectory({ prefix: "beep-qa-judge-skill-" })),
      Effect.fnUntraced(function* (dir) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const target = path.join(dir, "nested", "SKILL.md");

        yield* runQaJudgeSkill(QaJudgeSkillOptions.make({ write: O.some(target) }));

        const readFileString1 = yield* fs.readFileString(target);
        expect(readFileString1).toBe(expectedMarkdown);
      }),
      (dir) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(dir, { recursive: true }).pipe(Effect.orDie))
    )
  );

  it.effect("prints the exact renderer bytes to stdout without a trailing newline", () =>
    Effect.gen(function* () {
      const chunks: Array<string> = [];
      const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk, encodingOrWritten, written) => {
        chunks.push(String(chunk));
        const reportWritten = P.isString(encodingOrWritten) ? written : (encodingOrWritten ?? written);
        reportWritten?.();
        return true;
      });

      yield* runQaJudgeSkill(QaJudgeSkillOptions.make({ write: O.none() })).pipe(
        Effect.ensuring(Effect.sync(() => write.mockRestore()))
      );

      expect(A.join(chunks, "")).toBe(expectedMarkdown);
      expect(Str.endsWith("\n")(expectedMarkdown)).toBe(false);
    })
  );
});
