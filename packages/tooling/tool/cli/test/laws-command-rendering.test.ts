import { lawsCommand } from "@beep/repo-cli/commands/Laws";
import * as Comments from "@beep/repo-cli/commands/Laws/CommentLaw";
import { CommentLawFinding, CommentLawSummary } from "@beep/repo-cli/commands/Laws/CommentLaw.model";
import { it } from "@beep/test-runner";
import { expect, vi } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";

const run = Command.runWith(lawsCommand, { version: "0.0.0" });
const command = Effect.fn("LawsRenderingTest.command")(
  function* (args: ReadonlyArray<string>) {
    const exit = yield* run(args).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
      Effect.exit
    );
    const lines = yield* TestConsole.logLines;
    return { exit, lines };
  },
  Effect.provideServiceEffect(Console.Console, TestConsole.make)
);

it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
  it.effect(
    "renders a located finding without a comment kind using its rule name",
    Effect.fnUntraced(function* () {
      const spy = vi.spyOn(Comments, "runCommentLaw").mockReturnValue(
        Effect.succeed(
          CommentLawSummary.make({
            enforcement: "advisory",
            base: "base",
            changedFiles: 1,
            introduced: 0,
            removed: 0,
            failed: false,
            findings: [
              CommentLawFinding.make({
                rule: "dangling-decision-pointer",
                file: "a.ts",
                line: 1,
                excerpt: "missing decision",
              }),
            ],
            advisories: [],
          })
        )
      );
      yield* Effect.addFinalizer(() => Effect.sync(() => spy.mockRestore()));
      const result = yield* command(["comments"]);
      result.exit.pipe(Exit.isSuccess, assertTrue);
      expect(result.lines).toContain('  - a.ts:1  dangling-decision-pointer  "missing decision"');
    })
  );
});
