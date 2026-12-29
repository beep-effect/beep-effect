/**
 * Commands that read, mark and type-check the examples in JSDoc comments.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { jsonFlag } from "@beep/repo-cli-kit/cli/Flags";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot, jsonStringifyPretty } from "@beep/repo-utils";
import { A, Text } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import { DoctestCliConfig, DoctestReport, ExampleTypesReport } from "./Doctest.schemas.ts";
import { DoctestFenceAnalyzer, DoctestFenceRewriter } from "./Doctest.service.ts";
import { DoctestFenceAnalyzerLive, DoctestFenceRewriterLive } from "./internal/Doctest.ts";
import { checkExampleTypes } from "./internal/DoctestTypes.ts";
import type { MarkPlan } from "./Doctest.schemas.ts";

const filterFlag = Flag.String("filter").pipe(
  Flag.withDescription("Read one workspace package, by name"),
  Flag.optional
);
const includeFlag = Flag.String("include").pipe(
  Flag.withDescription("Comma-separated package-relative or srcDir-relative file globs to include"),
  Flag.optional
);
const doctestWriteFlag = Flag.Boolean("write").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Apply the verified marker and assertion rewrite plan")
);
const includePatternsFromFlag: (include: O.Option<string>) => ReadonlyArray<string> = flow(
  O.map(Text.splitCommaSeparatedTrimmed),
  O.getOrElse(A.empty<string>)
);

const doctestRuntimeLayer = Layer.merge(DoctestFenceAnalyzerLive, DoctestFenceRewriterLive);
const encodeDoctestReport = S.encodeUnknownEffect(DoctestReport);
const encodeExampleTypesReport = S.encodeUnknownEffect(ExampleTypesReport);

const doctestPlans = (report: DoctestReport): ReadonlyArray<MarkPlan> =>
  pipe(
    report.findings,
    A.flatMap((finding) => O.match(O.fromUndefinedOr(finding.plan), { onNone: A.empty<MarkPlan>, onSome: A.of })),
    A.dedupeWith(
      (left, right) =>
        left.location.file === right.location.file && left.location.startLine === right.location.startLine
    )
  );

const renderDoctestReport = Effect.fn("Docgen.renderDoctestReport")(function* (report: DoctestReport, json: boolean) {
  if (json) {
    const encoded = yield* encodeDoctestReport(report);
    const jsonStringifyPretty4 = yield* jsonStringifyPretty(encoded);
    yield* Console.log(jsonStringifyPretty4);
    return;
  }
  yield* Console.log(
    `doctest: ${report.counts.files} file(s), ${report.counts.fences} fence(s), ` +
      `${report.counts.pure} pure, ${report.counts.impure} impure, ${report.counts.typeOnly} type-only`
  );
  yield* Console.log(
    `doctest: ${report.counts.plannedMarkers} marker(s) and ` +
      `${report.counts.plannedConsoleRewrites} console rewrite(s) planned`
  );
  for (const finding of report.findings) {
    yield* Console.log(`${finding.location.file}:${finding.location.startLine} ${finding.kind}: ${finding.message}`);
  }
});

const reportDoctestError = (error: { readonly message: string }) =>
  Console.error(`docgen doctest: ${error.message}`).pipe(
    Effect.andThen(failWithReportedExit(`docgen doctest: ${error.message}`))
  );

const doctestConfig = (
  write: boolean,
  filter: O.Option<string>,
  include: O.Option<string>,
  json: boolean
): DoctestCliConfig =>
  DoctestCliConfig.make({
    write,
    include: includePatternsFromFlag(include),
    json,
    ...O.getSomesStruct({ filter }),
  });

const docgenDoctestMarkCommand = Command.make(
  "mark",
  {
    write: doctestWriteFlag,
    filter: filterFlag,
    include: includeFlag,
    json: jsonFlag,
  },
  Effect.fn(
    function* ({ write, filter, include, json }) {
      const analyzer = yield* DoctestFenceAnalyzer;
      const rewriter = yield* DoctestFenceRewriter;
      const config = doctestConfig(write, filter, include, json);
      const report = yield* analyzer.analyze(config);
      const changedFiles = yield* write ? rewriter.write(doctestPlans(report)) : rewriter.preview(doctestPlans(report));
      yield* renderDoctestReport(DoctestReport.make({ ...report, changedFiles }), json);
    },
    Effect.catchTags({
      DoctestAnalysisError: reportDoctestError,
      DoctestRewriteError: reportDoctestError,
    })
  )
).pipe(Command.withDescription("Plan or apply canonical runtime markers and safe console assertion rewrites"));

const docgenDoctestVerifyCommand = Command.make(
  "verify",
  {
    filter: filterFlag,
    include: includeFlag,
    json: jsonFlag,
  },
  Effect.fn(
    function* ({ filter, include, json }) {
      const analyzer = yield* DoctestFenceAnalyzer;
      const report = yield* analyzer.analyze(doctestConfig(false, filter, include, json));
      yield* renderDoctestReport(report, json);
      yield* analyzer.validateMarkedAssertions(report);
    },
    Effect.catchTag("DoctestAnalysisError", reportDoctestError)
  )
).pipe(Command.withDescription("Verify runtime marker metadata, purity, and upstream assertion transforms"));

const docgenDoctestTypesCommand = Command.make(
  "types",
  {
    filter: filterFlag,
    json: jsonFlag,
  },
  Effect.fn(
    function* ({ filter, json }) {
      const repoRoot = yield* findRepoRoot();
      const report = yield* checkExampleTypes(repoRoot, filter);
      if (json) {
        const encoded = yield* encodeExampleTypesReport(report);
        const text = yield* jsonStringifyPretty(encoded);
        yield* Console.log(text);
      } else {
        yield* printLines([
          `doctest types: ${report.examples} example(s) in ${report.packages} package(s), ${report.faults.length} fault(s)`,
          ...A.map(report.faults, (fault) => `${fault.file}:${fault.line} ${fault.code}: ${fault.message}`),
        ]);
      }
      if (A.isReadonlyArrayNonEmpty(report.faults)) {
        return yield* failWithReportedExit("docgen doctest types: an example does not compile.");
      }
    },
    Effect.catchTag("DoctestAnalysisError", reportDoctestError)
  )
).pipe(Command.withDescription("Type-check every TypeScript example in the JSDoc comments of the packages"));

const docgenDoctestCommand = Command.make("doctest", {}).pipe(
  Command.withDescription("Analyze and maintain runnable JSDoc TypeScript fences"),
  Command.withSubcommands([docgenDoctestMarkCommand, docgenDoctestVerifyCommand, docgenDoctestTypesCommand]),
  Command.provide(doctestRuntimeLayer)
);

/**
 * Command group for the examples in JSDoc comments.
 *
 * **Example** (Check the types of the examples)
 *
 * ```ts
 * import { docgenCommand } from "@beep/repo-cli/commands/Docgen"
 * import * as Command from "effect/cli/Command";
 * const runDocgen = Command.runWith(docgenCommand, { version: "0.0.0" })
 * const program = runDocgen(["doctest", "types", "--filter", "@beep/schema"])
 * console.log(program) // example value
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const docgenCommand = Command.make("docgen", {}).pipe(
  Command.withDescription("Read, mark and type-check the examples in JSDoc comments"),
  Command.withSubcommands([docgenDoctestCommand])
);
