import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { DRAWING_JUDGE_PROMPT_TEMPLATE, DrawingQaLens } from "@beep/repo-cli/commands/Drawings";
import {
  diffJudgeRubricFamily,
  JudgeRubricDrift,
  JudgeRubricFamilyInput,
  lintJudgeRubricCommand,
} from "@beep/repo-cli/commands/Lint";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeStdio from "@effect/platform-node/NodeStdio";
import * as NodeTerminal from "@effect/platform-node/NodeTerminal";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { expectReportedExit } from "./support/CommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const decodeUnknownJudgeRubricDrift = S.decodeUnknownEffect(JudgeRubricDrift);

const PlatformLayer = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);
const runLintJudgeRubricCommand = Command.runWith(lintJudgeRubricCommand, { version: "0.0.0" });

const diffDrawingPrompt = (prompt: string) =>
  diffJudgeRubricFamily(JudgeRubricFamilyInput.make({ prompt, family: DrawingQaLens.literals }));

const syncedPrompt = A.join(
  [
    "# Judge",
    "",
    "## Lenses",
    "",
    `Use EXACTLY these \`lens\` slugs: ${A.join(
      A.map(DrawingQaLens.literals, (lens) => `\`${lens}\``),
      ", "
    )}.`,
    "",
    "## Output contract",
    "",
    "Emit JSON.",
  ],
  "\n"
);

it.layer(PlatformLayer, { timeout: "5 seconds" })((it) => {
  describe("commands/Lint JudgeRubric lens drift", () => {
    it("reports no drift when the prompt names every schema lens and nothing else", () => {
      const drift = diffDrawingPrompt(syncedPrompt);
      expect(drift.missingFromPrompt).toEqual([]);
      expect(drift.unknownInPrompt).toEqual([]);
    });

    it("reports a schema lens the prompt never names", () => {
      const withoutOrientation = Str.replace("`orientation`, ", "")(syncedPrompt);
      expect(diffDrawingPrompt(withoutOrientation).missingFromPrompt).toEqual(["orientation"]);
    });

    it("reports a prompt token that is not a QaLens literal", () => {
      const withDriftedLens = Str.replace(
        "## Output contract",
        "Also grade `made-up-lens`.\n\n## Output contract"
      )(syncedPrompt);
      expect(diffDrawingPrompt(withDriftedLens).unknownInPrompt).toEqual(["made-up-lens"]);
    });

    it("does not report the literal `lens` field name as drift", () => {
      expect(diffDrawingPrompt(syncedPrompt).unknownInPrompt).toEqual([]);
    });

    it("ignores backticked tokens outside the Lenses section", () => {
      const withOutsideToken = `Preamble about \`not-a-lens\`.\n\n${syncedPrompt}`;
      expect(diffDrawingPrompt(withOutsideToken).unknownInPrompt).toEqual([]);
    });

    it("reports every schema lens missing when the Lenses heading is absent", () => {
      const drift = diffDrawingPrompt("# Judge\n\nNo lens section here.\n");
      expect(drift.missingFromPrompt).toEqual([...DrawingQaLens.literals]);
    });

    it("treats a lens from another rubric family as drift", () => {
      const withBrowserLens = Str.replace(
        "## Output contract",
        "Also grade `drag-ghost`.\n\n## Output contract"
      )(syncedPrompt);
      expect(diffDrawingPrompt(withBrowserLens).unknownInPrompt).toEqual(["drag-ghost"]);
      expect(
        diffJudgeRubricFamily(JudgeRubricFamilyInput.make({ prompt: syncedPrompt, family: ["drag-ghost"] }))
          .missingFromPrompt
      ).toEqual(["drag-ghost"]);
    });

    it.effect("rejects unknown values in the missing-lens domain", () =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(
          decodeUnknownJudgeRubricDrift({ missingFromPrompt: ["made-up-lens"], unknownInPrompt: [] })
        );
        assertTrue(exit._tag === "Failure");
      })
    );

    it.layer(
      Layer.mergeAll(
        NodePath.layer,
        Layer.effect(Console.Console, TestConsole.make),
        NodeTerminal.layer,
        NodeStdio.layer
      ),
      {
        timeout: "5 seconds",
      }
    )((it) => {
      it.effect("reports the filesystem cause and preserves exit code 2", () => {
        const fileSystemError = PlatformError.systemError({
          _tag: "PermissionDenied",
          module: "FileSystem",
          method: "readFileString",
          pathOrDescriptor: DRAWING_JUDGE_PROMPT_TEMPLATE,
          description: "fixture denied",
        });
        const fileSystem = FileSystem.makeNoop({
          exists: () => Effect.succeed(true),
          readFileString: () => Effect.fail(fileSystemError),
        });

        const spawner = ScriptedSpawner.make(() => ({ exit: 1, stderr: "Unexpected judge-rubric child process" }));
        return Effect.gen(function* () {
          const exit = yield* Effect.exit(runLintJudgeRubricCommand([]));
          const errorLines = yield* TestConsole.errorLines;
          const errorText = A.join(A.filter(errorLines, P.isString), "\n");

          expectReportedExit(exit, 2);
          expect(spawner.spawns).toEqual([]);
          expect(errorLines).toHaveLength(1);
          expect(errorText).toContain(`[lint:judge-rubric] failed to read`);
          expect(errorText).toContain("PermissionDenied: FileSystem.readFileString");
          expect(errorText).toContain("fixture denied");
        }).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem), provideSpawner(spawner));
      });

      const runOnPrompt = (prompt: string) => {
        const fileSystem = FileSystem.makeNoop({
          exists: () => Effect.succeed(true),
          readFileString: () => Effect.succeed(prompt),
        });
        const spawner = ScriptedSpawner.make(() => ({ exit: 1, stderr: "Unexpected judge-rubric child process" }));
        return Effect.gen(function* () {
          const exit = yield* Effect.exit(runLintJudgeRubricCommand([]));
          const errorLines = yield* TestConsole.errorLines;
          const logLines = yield* TestConsole.logLines;
          return {
            exit,
            errorText: A.join(A.filter(errorLines, P.isString), "\n"),
            logText: A.join(A.filter(logLines, P.isString), "\n"),
          };
        }).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem), provideSpawner(spawner));
      };

      it.effect("names the missing and the unknown lens and exits 1 when the prompt drifts", () =>
        Effect.gen(function* () {
          const drifted = Str.replace("`orientation`", "`made-up-lens`")(syncedPrompt);
          const { exit, errorText } = yield* runOnPrompt(drifted);
          expectReportedExit(exit, 1);
          expect(errorText).toContain(
            `${DRAWING_JUDGE_PROMPT_TEMPLATE} [missing-from-prompt] QaLens "orientation" is never named`
          );
          expect(errorText).toContain(
            `${DRAWING_JUDGE_PROMPT_TEMPLATE} [unknown-in-prompt] "made-up-lens" is not a lens of this rubric`
          );
          expect(errorText).toContain("[lint:judge-rubric] found 2 lens drift violation(s).");
        })
      );

      it.effect("prints one OK line when the prompt names exactly the drawing lenses", () =>
        Effect.gen(function* () {
          const { exit, logText } = yield* runOnPrompt(syncedPrompt);
          assertTrue(exit._tag === "Success");
          expect(logText).toContain(
            "[lint:judge-rubric] OK: the drawing judge prompt names exactly its QaLens family (6"
          );
        })
      );
    });

    it.effect(
      "the shipped drawing judge prompt and the DrawingQaLens family are in sync",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* findRepoRoot();
        const prompt = yield* fs.readFileString(path.join(root, DRAWING_JUDGE_PROMPT_TEMPLATE));
        const drift = diffDrawingPrompt(prompt);
        expect(drift.missingFromPrompt).toEqual([]);
        expect(drift.unknownInPrompt).toEqual([]);
      })
    );
  });
});
