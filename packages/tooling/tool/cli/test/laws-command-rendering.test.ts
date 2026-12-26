import { lawsCommand } from "@beep/repo-cli/commands/Laws";
import * as Homes from "@beep/repo-cli/commands/Laws/PrivateHomePaths";
import { PrivateHomePathsSummary } from "@beep/repo-cli/commands/Laws/PrivateHomePaths.model";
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
    "keeps a text law's strict failure exit and renders skipped exemptions",
    Effect.fnUntraced(function* () {
      const homes = vi.spyOn(Homes, "runPrivateHomePaths").mockReturnValue(
        Effect.succeed(
          PrivateHomePathsSummary.make({
            scannedFiles: 1,
            skippedBinaryFiles: 0,
            exemptFiles: 0,
            strictFailure: true,
            skippedExemptions: ["goals/absent/SPEC.md"],
          })
        )
      );
      yield* Effect.addFinalizer(() => Effect.sync(() => homes.mockRestore()));
      const result = yield* command(["private-home-paths", "--check"]);
      result.exit.pipe(Exit.isFailure, assertTrue);
      expect(String(result.exit)).toContain("check failed");
      expect(result.lines).toContain(
        "[effect-governance-private-home-paths] skipped goals/absent/SPEC.md: its packet is absent from this checkout"
      );
    })
  );
});
