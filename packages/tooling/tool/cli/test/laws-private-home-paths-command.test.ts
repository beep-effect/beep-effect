import { PrivateHomePathsSummary } from "@beep/repo-cli/commands/Laws/PrivateHomePaths.model";
import { CommandJsonOutput } from "@beep/repo-cli/test/Cli";
import { lawsCommand, privateHomePathExemptions } from "@beep/repo-cli/test/Laws";
import { productLeaves } from "@beep/repo-cli-kit/ProductLeaves";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue, strictEqual } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { gitFixture, NodeTestLayer, temporaryWorkingDirectory, writeProjectFile } from "./support/CommandTest.ts";

const PREFIX = "[effect-governance-private-home-paths]";
const CHECK_FAILED = "effect-governance-private-home-paths: check failed.";
const LEAKED_HOME = A.join(["", "home", A.join(["j", "doe"], "")], "/");
const CLEAN_GUIDE = "cwd /home/ada/x\n";
const LEAKING_GUIDE = `cwd ${LEAKED_HOME}/x\n`;

const inProductLeafPacket = (file: string): boolean =>
  A.some(productLeaves.packets, (packet) => Str.startsWith(`${packet}/`)(file));
const absentRows = A.filter(privateHomePathExemptions, (row) => inProductLeafPacket(row.file));
const sealedRows = A.filter(privateHomePathExemptions, (row) => !inProductLeafPacket(row.file));
const absentFiles = A.map(absentRows, (row) => row.file);
const UNSEALED_FILES = ["bun.lock", "docs/guide.md"];
const SCANNED_FILES = A.length([...UNSEALED_FILES, ...sealedRows]);

const run = Command.runWith(lawsCommand, { version: "0.0.0" });
const decodeSummary = S.decodeEffect(S.fromJsonString(PrivateHomePathsSummary));
const failureText = <A, E>(exit: Exit.Exit<A, E>): string => (Exit.isFailure(exit) ? String(exit.cause) : "");

const command = Effect.fn("PrivateHomePathsCommandTest.command")(
  function* (args: ReadonlyArray<string>) {
    const output = yield* Ref.make("");
    const exit = yield* run(["private-home-paths", ...args]).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
      Effect.provideService(CommandJsonOutput, (text) => Ref.update(output, (written) => `${written}${text}`)),
      Effect.exit
    );
    const lines = yield* TestConsole.logLines;
    const json = yield* Ref.get(output);
    return { exit, json, lines };
  },
  Effect.provideServiceEffect(Console.Console, TestConsole.make)
);

const enterCheckout = Effect.fn("PrivateHomePathsCommandTest.enterCheckout")(function* (guide: string) {
  const root = yield* temporaryWorkingDirectory;
  yield* writeProjectFile("bun.lock", "");
  yield* writeProjectFile("docs/guide.md", guide);
  for (const row of sealedRows) yield* writeProjectFile(row.file, Str.repeat(row.count)(`${LEAKED_HOME}/x\n`));
  yield* gitFixture(root);
});

const counters = (mode: "check" | "report", findings: number): ReadonlyArray<string> => [
  `${PREFIX} mode=${mode}`,
  `${PREFIX} scanned_files=${SCANNED_FILES}`,
  `${PREFIX} skipped_binary_files=0`,
  `${PREFIX} exempt_files=${A.length(sealedRows)}`,
  `${PREFIX} skipped_exemptions=${A.length(absentRows)}`,
  `${PREFIX} findings=${findings}`,
];
const skippedLines = A.map(absentFiles, (file) => `${PREFIX} skipped ${file}: its packet is absent from this checkout`);

it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  describe("private-home-paths command", { concurrent: false }, () => {
    it.effect(
      "passes a clean checkout from its working directory as strict text, report text, strict JSON and report JSON",
      Effect.fnUntraced(function* () {
        yield* enterCheckout(CLEAN_GUIDE);

        const check = yield* command(["--check"]);
        assertTrue(Exit.isSuccess(check.exit), failureText(check.exit));
        expect(check.lines).toEqual([...counters("check", 0), ...skippedLines]);
        expect(check.json).toBe("");

        const report = yield* command([]);
        assertTrue(Exit.isSuccess(report.exit), failureText(report.exit));
        expect(report.lines).toEqual([...counters("report", 0), ...skippedLines]);

        for (const args of [["--json"], ["--check", "--json"]]) {
          const result = yield* command(args);
          assertTrue(Exit.isSuccess(result.exit), failureText(result.exit));
          expect(result.lines).toEqual([]);
          const summary = yield* decodeSummary(result.json);
          expect(summary).toEqual({
            scannedFiles: SCANNED_FILES,
            skippedBinaryFiles: 0,
            exemptFiles: A.length(sealedRows),
            strictFailure: false,
            findings: [],
            skippedExemptions: absentFiles,
          });
        }
      })
    );

    it.effect(
      "fails a leaking checkout only when strict, naming the leak in text and in JSON",
      Effect.fnUntraced(function* () {
        yield* enterCheckout(LEAKING_GUIDE);
        const located = expect.stringMatching(
          new RegExp(`^docs/guide\\.md:1:5  ${LEAKED_HOME}  →  record the path`, "u")
        );

        const check = yield* command(["--check"]);
        assertTrue(Exit.isFailure(check.exit));
        expect(failureText(check.exit)).toContain(CHECK_FAILED);
        expect(check.lines).toEqual([...counters("check", 1), located, ...skippedLines]);

        const report = yield* command([]);
        assertTrue(Exit.isSuccess(report.exit), failureText(report.exit));
        expect(report.lines).toEqual([...counters("report", 1), located, ...skippedLines]);

        for (const strict of [false, true]) {
          const result = yield* command(strict ? ["--check", "--json"] : ["--json"]);
          strictEqual(Exit.isFailure(result.exit), strict, failureText(result.exit));
          expect(Str.includes(CHECK_FAILED)(failureText(result.exit))).toBe(strict);
          expect(result.lines).toEqual([]);
          const summary = yield* decodeSummary(result.json);
          expect(summary.strictFailure).toBe(strict);
          expect(
            A.map(summary.findings, (finding) => [finding.file, finding.line, finding.column, finding.match])
          ).toEqual([["docs/guide.md", 1, 5, LEAKED_HOME]]);
        }
      })
    );
  });
});
