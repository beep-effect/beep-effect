/**
 * Effect governance command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { PrivateHomePathsOptions } from "./PrivateHomePaths.model.ts";
import { formatPrivateHomePathFinding, runPrivateHomePaths } from "./PrivateHomePaths.ts";

const lawCheckFlags = (checkDescription: string) => ({
  check: Flag.Boolean("check").pipe(Flag.withDefault(false), Flag.withDescription(checkDescription)),
  json: Flag.Boolean("json").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Emit the complete law summary as schema-shaped JSON")
  ),
});

const reportLawSummary = Effect.fn("reportLawSummary")(function* (options: {
  readonly prefix: string;
  readonly check: boolean;
  readonly json: boolean;
  readonly summary: unknown;
  readonly counters: ReadonlyArray<readonly [name: string, value: number]>;
  readonly findings: ReadonlyArray<string>;
}) {
  if (options.json) {
    return yield* printCommandJson(options.summary);
  }
  yield* Console.log(`[${options.prefix}] mode=${options.check ? "check" : "report"}`);
  yield* Effect.forEach(options.counters, ([name, value]) => Console.log(`[${options.prefix}] ${name}=${value}`), {
    concurrency: 1,
    discard: true,
  });
  yield* Console.log(`[${options.prefix}] findings=${options.findings.length}`);
  // Not a bare `Console.log`: `Effect.forEach` passes the index too, which it would print.
  yield* Effect.forEach(options.findings, (line) => Console.log(line), { concurrency: 1, discard: true });
});

const lawsPrivateHomePathsCommand = Command.make(
  "private-home-paths",
  lawCheckFlags("Fail when any git-tracked text file records an absolute home path of a non-placeholder user"),
  Effect.fn(function* ({ check, json }) {
    const summary = yield* runPrivateHomePaths(
      PrivateHomePathsOptions.make({ cwd: process.cwd(), strictCheck: check })
    );

    yield* reportLawSummary({
      prefix: "effect-governance-private-home-paths",
      check,
      json,
      summary,
      counters: [
        ["scanned_files", summary.scannedFiles],
        ["skipped_binary_files", summary.skippedBinaryFiles],
        ["exempt_files", summary.exemptFiles],
        ["skipped_exemptions", A.length(summary.skippedExemptions)],
      ],
      findings: A.map(summary.findings, formatPrivateHomePathFinding),
    });
    if (!json) {
      yield* Effect.forEach(
        summary.skippedExemptions,
        (file) =>
          Console.log(
            `[effect-governance-private-home-paths] skipped ${file}: its packet is absent from this checkout`
          ),
        { concurrency: 1, discard: true }
      );
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-private-home-paths: check failed.");
    }
  })
).pipe(Command.withDescription("Check git-tracked text files for absolute home paths; record them relative to ~"));

/**
 * Laws command group.
 *
 * **Example** (Reference the laws command group)
 *
 * ```ts
 * console.log("lawsCommand")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const lawsCommand = Command.make("laws", {}, () =>
  printLines(["Effect governance commands:", "- bun run beep laws private-home-paths --check"])
).pipe(
  Command.withDescription("Effect governance validation and migration commands"),
  Command.withSubcommands([lawsPrivateHomePathsCommand])
) as Command.Command<"laws", {}, {}, never, never>;
