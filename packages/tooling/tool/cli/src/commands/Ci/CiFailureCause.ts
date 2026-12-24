/**
 * The causes a failing job's log names: what each failing Turbo task, repo CLI
 * step and ratchet printed about its own red.
 *
 * **Details**
 *
 * A lane that keeps going after its first red interleaves the failing task's
 * findings with the output of every green one, so neither the first error
 * lines nor the last lines of the region name the cause. The log itself says
 * which part failed in four shapes, read here in order: Turbo's `Failed:`
 * list over task-prefixed lines or a block under the task's own name, the `[beep-cli] <step> output:` block of a
 * step its group's summary lists with a failing exit, the repo CLI's
 * `[beep-cli] <step>: failed in` line closing a streamed step (or one whose
 * group held its output back and printed it under `[beep-cli] <step> output:`),
 * and a `[tag] <heading>:` line over `  - ` findings.
 *
 * A test may print any of those shapes and still pass, so a Vitest run is
 * folded into one line first: only its failed tests, suites and unhandled
 * errors are read, never what its tests printed.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { stripGithubLogEscapes, stripYeetMonitorLogDecoration } from "../../internal/github/FlakeClass.ts";
import { replaceTestRuns } from "../../internal/github/TestRunLog.ts";

const $I = $RepoCliId.create("commands/Ci/CiFailureCause");

/**
 * **Example** (One failing task)
 *
 * ```ts import.meta.vitest name="One failing task"
 * import { CiFailureCause } from "@beep/repo-cli/commands/Ci"
 *
 * const cause = CiFailureCause.make({ source: "//#lint:oxlint", lines: ["Found 1 error."], findings: [] })
 * cause.source // => "//#lint:oxlint"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiFailureCause extends S.Opaque<CiFailureCause, { readonly brand: unique symbol }>()(
  S.Struct({
    source: S.NonEmptyString,
    lines: S.NonEmptyArray(S.String),
    findings: S.Array(S.String),
    omitted: S.Natural.pipe(S.withConstructorDefault(Effect.succeed(0))),
    attributed: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(true))),
  }).pipe(
    $I.annoteSchema("CiFailureCause", {
      description:
        "The failing task, step or ratchet a job log names, the lines it printed, those of them that name an error or a source position, how many of its lines are already left out, and whether the log ties those lines to a failure: a finding list may be a report's, and a silent task has none.",
    })
  )
) {}

const TURBO_FAILED_PATTERN = /^\s*Failed:\s+(\S*#\S.*)$/u;
const TURBO_BLOCK_END_PATTERN = /^(?:##\[error\])?command \(.*\) .* exited \(\d+\)$|^\s*Tasks:\s+\d/u;
const TURBO_TASK_PATTERN = /^(.+)#([^#]+)$/u;
const STEP_FAILED_PATTERN = /^\[beep-cli\] (\S+): failed in [\d.]+ms$/u;
const STEP_FINISHED_PATTERN = /^\[beep-cli\] (\S+): (?:ok|failed) in [\d.]+ms$/u;
const STEP_LAUNCHED_PATTERN = /^\[beep-cli\] (\S+): (?!running \d)/u;
const STEP_DONE_PATTERN = /^\[beep-cli\] (\S+): done in [\d.]+ms$/u;
const STEP_OUTPUT_PATTERN = /^\[beep-cli\] (\S+) output:$/u;
const STEP_EXIT_PATTERN = /^\[beep-cli\] {3}(\S+): exit [1-9]\d*$/u;
const GROUP_FAILED_PATTERN = /^\[beep-cli\] \S+: failed \d+ step\(s\)$/u;
const STEP_GROUP_PATTERN = /^\[beep-cli\] \S+: running (\d+) streaming step\(s\)$/u;
const FINDINGS_HEADING_PATTERN = /^\[([\w:-]+)\] .*:$/u;
const ADVISORY_HEADING_PATTERN = /non-blocking|non-fatal|warning only|advisor(?:y|ies)\b/u;
const VITEST_FAIL_PATTERN = /^\s*FAIL\s+\S/u;
const SETUP_ERROR_PATTERN = /\berror TS\d+\b|^\s*(?:[A-Za-z]*Error|error): /u;
const FINDING_PATTERN =
  /\berror TS\d+\b|\bERROR\b|\b[A-Za-z]*(?:Error|error): |::error\b|^\s*(?:[✗×]|FAIL\b)|[\w@-]\.[a-z]+:\d+|^\s+- |^- \S+\//u;
const RUN_FAILURES_PATTERN = /^\s*⎯+ (?:Failed (?:Suites|Tests) \d+|Unhandled [A-Za-z ]+) ⎯+$/u;
const NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /^\s*$/u,
  /^\$ /u,
  /^cache (?:miss|hit|bypass)\b/u,
  /^error: script "[^"]+" exited with code \d+$/u,
  /^\[[\w:-]+\](?: [\w.]+=\S*)+$/u,
  /^\{"schemaVersion":/u,
  /^\s*(?:❯|at)\s.*node_modules\//u,
];

const TITLED_ANNOTATION_PATTERN = /^::error file=([^,]+),line=(\d+)[^:]*?,title=(.*?)::(.*)$/u;
const ANNOTATION_PATTERN = /^::error file=([^,]+),line=(\d+)[^:]*?::(.*)$/u;
const REPEATED_POSITION_PATTERN = /^((?:\[[^\]]*\] )?)([^:\s]+):\d+: \2:/u;

const readableAnnotation: (line: string) => string = flow(
  Str.replace(TITLED_ANNOTATION_PATTERN, "[$3] $1:$2: $4"),
  Str.replace(ANNOTATION_PATTERN, "$1:$2: $3"),
  Str.replace(REPEATED_POSITION_PATTERN, "$1$2:")
);

const isNoise = (line: string): boolean => A.some(NOISE_PATTERNS, (pattern) => pattern.test(line));

const fromFirstTestFailure = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  O.match(
    A.findFirstIndex(lines, (line) => VITEST_FAIL_PATTERN.test(line)),
    {
      onNone: () => lines,
      onSome: (index) => [
        ...A.drop(lines, index),
        ...A.filter(A.take(lines, index), (line) => SETUP_ERROR_PATTERN.test(line)),
      ],
    }
  );

const FOLDED_RUN_MARK = "\u0000";

const foldTestRuns = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  replaceTestRuns(lines, ({ failures }) =>
    A.isReadonlyArrayNonEmpty(failures) ? [`${FOLDED_RUN_MARK}${A.join(failures, "\n")}`] : A.empty<string>()
  );

const foldedRun = (line: string) =>
  O.map(Str.indexOf(FOLDED_RUN_MARK)(line), (mark) => ({
    task: Str.slice(0, mark)(line),
    failures: Str.split(Str.slice(mark + FOLDED_RUN_MARK.length)(line), "\n"),
  }));

const unfolded = (line: string): ReadonlyArray<string> =>
  O.match(foldedRun(line), { onNone: () => [line], onSome: ({ failures }) => failures });

const testRunCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  pipe(
    A.getSomes(A.map(lines, foldedRun)),
    A.filter(({ failures }) => A.some(failures, (line) => RUN_FAILURES_PATTERN.test(line))),
    A.map(({ task, failures }) => causeOf(Str.isEmpty(task) ? "vitest" : Str.replace(/: $/u, "")(task), failures)),
    A.getSomes
  );

/**
 * A region without what its finished Vitest runs printed.
 *
 * **Details**
 *
 * Each run leaves one line that counts what it printed. A run without a
 * summary was cut short, so its lines stay: they may be all there is to read.
 *
 * **Example** (A green run before a red step)
 *
 * ```ts import.meta.vitest name="A green run before a red step"
 * import { outsideTestRuns } from "@beep/repo-cli/commands/Ci"
 *
 * const log = [" RUN  v5.1.0 /repo", "error TS2589: a fixture", "   Duration  2s", "the real red"].join("\n")
 * outsideTestRuns(log) // => "... 3 lines of a finished test run not shown\nthe real red"
 * ```
 *
 * @param region - The failing lines isolated from a job log, oldest first.
 * @returns The region's other lines, without terminal escapes.
 * @category utilities
 * @since 0.0.0
 */
export const outsideTestRuns = (region: string): string =>
  A.join(
    replaceTestRuns(linesOf(region), ({ finished, printed }) =>
      finished ? [`... ${printed.length} lines of a finished test run not shown`] : printed
    ),
    "\n"
  );

const linesOf = (region: string): ReadonlyArray<string> =>
  A.map(Str.split(stripGithubLogEscapes(region), /\r?\n/u), Str.trimEnd);

const causeOf = (source: string, printed: ReadonlyArray<string>): O.Option<CiFailureCause> =>
  pipe(
    fromFirstTestFailure(A.filter(A.flatMap(printed, unfolded), (line) => !isNoise(line))),
    A.map(readableAnnotation),
    A.match({
      onEmpty: O.none<CiFailureCause>,
      onNonEmpty: (lines) =>
        CiFailureCause.makeOption({ source, lines, findings: A.filter(lines, (line) => FINDING_PATTERN.test(line)) }),
    })
  );

const captured = (pattern: RegExp) => (line: string) =>
  O.flatMap(Str.match(pattern)(line), (match) => O.fromNullishOr(match[1]));

const silentCause = (source: string): O.Option<CiFailureCause> =>
  CiFailureCause.makeOption({
    source,
    lines: ["printed nothing that names its failure"],
    findings: [],
    attributed: false,
  });

const causeOrSilence = (source: string, printed: ReadonlyArray<string>): O.Option<CiFailureCause> =>
  O.orElse(causeOf(source, printed), () => silentCause(source));

const turboFailedTasks: (lines: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.map(flow(captured(TURBO_FAILED_PATTERN), O.map(Str.split(/,\s*/u)))),
  A.getSomes,
  A.flatten,
  A.dedupe
);

const turboLabel: (task: string) => string = Str.replace(TURBO_TASK_PATTERN, "$1:$2");

const turboBlock = (lines: ReadonlyArray<string>, label: string): ReadonlyArray<string> =>
  O.match(
    A.findLastIndex(lines, (line) => line === label),
    {
      onNone: A.empty<string>,
      onSome: (header) => A.takeWhile(A.drop(lines, header + 1), (line) => !TURBO_BLOCK_END_PATTERN.test(line)),
    }
  );

const turboCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(turboFailedTasks(lines), (task) => {
      const label = turboLabel(task);
      const prefix = `${label}: `;
      const streamed = A.map(A.filter(lines, Str.startsWith(prefix)), Str.slice(prefix.length));
      return causeOrSilence(task, [...streamed, ...turboBlock(lines, label)]);
    })
  );

const namesFrom = (pattern: RegExp): ((lines: ReadonlyArray<string>) => ReadonlyArray<string>) =>
  flow(A.map(captured(pattern)), A.getSomes);

const namesOneOf =
  (pattern: RegExp, names: ReadonlyArray<string>) =>
  (line: string): boolean =>
    O.exists(captured(pattern)(line), (name) => A.contains(names, name));

const namesInnerFailure = (groupedSteps: ReadonlyArray<string>) => {
  const isGroupedExit = namesOneOf(STEP_EXIT_PATTERN, groupedSteps);
  return (line: string): boolean =>
    STEP_FAILED_PATTERN.test(line) || TURBO_FAILED_PATTERN.test(line) || isGroupedExit(line);
};

const opensOutputOf =
  (step: string) =>
  (line: string): boolean =>
    line === `[beep-cli] ${step} output:`;

const groupedStepOutput = (before: ReadonlyArray<string>, step: string): ReadonlyArray<string> => {
  const block = pipe(
    A.findLastIndex(before, opensOutputOf(step)),
    O.map((start) => A.drop(before, start + 1)),
    O.getOrElse(A.empty<string>)
  );
  const printed = O.match(
    A.findLastIndex(block, (line) => GROUP_FAILED_PATTERN.test(line)),
    { onNone: () => block, onSome: (summary) => A.take(block, summary) }
  );
  const inner = A.appendAll(namesFrom(STEP_DONE_PATTERN)(printed), namesFrom(STEP_FINISHED_PATTERN)(printed));
  return A.takeWhile(printed, (line) =>
    O.match(captured(STEP_OUTPUT_PATTERN)(line), {
      onNone: () => true,
      onSome: (printing) => A.contains(inner, printing),
    })
  );
};

const groupedStepCauses = (
  lines: ReadonlyArray<string>,
  groupedSteps: ReadonlyArray<string>
): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(A.dedupe(A.filter(namesFrom(STEP_EXIT_PATTERN)(lines), (step) => A.contains(groupedSteps, step))), (step) =>
      O.flatMap(A.findLastIndex(lines, namesOneOf(STEP_EXIT_PATTERN, [step])), (exit) => {
        const printed = groupedStepOutput(A.take(lines, exit), step);
        return A.some(printed, namesInnerFailure(groupedSteps)) ? O.none() : causeOrSilence(step, printed);
      })
    )
  );

const stepsLaunchedAbreast = (lines: ReadonlyArray<string>, launch: number): ReadonlyArray<string> =>
  pipe(
    A.findLastIndex(A.take(lines, launch), (line) => STEP_GROUP_PATTERN.test(line)),
    O.flatMap((group) =>
      pipe(
        A.get(lines, group),
        O.flatMap(captured(STEP_GROUP_PATTERN)),
        O.map((count) => A.take(A.drop(lines, group + 1), Number(count))),
        O.filter((launches) => launch <= group + launches.length)
      )
    ),
    O.map(namesFrom(STEP_LAUNCHED_PATTERN)),
    O.getOrElse(A.empty<string>)
  );

const printedSinceLaunch = (lines: ReadonlyArray<string>, launch: number): ReadonlyArray<string> => {
  const abreast = stepsLaunchedAbreast(lines, launch);
  const printed = A.drop(lines, launch + 1);
  return O.match(A.findLastIndex(printed, namesOneOf(STEP_FINISHED_PATTERN, abreast)), {
    onNone: () => A.dropWhile(printed, namesOneOf(STEP_LAUNCHED_PATTERN, abreast)),
    onSome: (finished) => A.drop(printed, finished + 1),
  });
};

const printedByStep = (lines: ReadonlyArray<string>, launch: number, step: string): ReadonlyArray<string> => {
  const printed = A.drop(lines, launch + 1);
  return O.match(A.findFirstIndex(printed, opensOutputOf(step)), {
    onNone: () => printedSinceLaunch(lines, launch),
    onSome: (heldBack) => A.drop(printed, heldBack + 1),
  });
};

const launchOf = (before: ReadonlyArray<string>, step: string): O.Option<number> => {
  const start = O.match(A.findLastIndex(before, namesOneOf(STEP_FINISHED_PATTERN, [step])), {
    onNone: () => 0,
    onSome: (finished) => finished + 1,
  });
  const attempt = A.drop(before, start);
  return pipe(
    A.findFirstIndex(attempt, namesOneOf(STEP_LAUNCHED_PATTERN, [step])),
    O.orElse(() => A.findFirstIndex(attempt, Str.startsWith(`[beep-cli] ${step}: `))),
    O.map((launch) => start + launch)
  );
};

const stepCauses = (lines: ReadonlyArray<string>, groupedSteps: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(lines, (failedLine, index) =>
      pipe(
        captured(STEP_FAILED_PATTERN)(failedLine),
        O.flatMap((step) => {
          const before = A.take(lines, index);
          return O.flatMap(launchOf(before, step), (launch) => {
            const printed = printedByStep(before, launch, step);
            return A.some(printed, namesInnerFailure(groupedSteps)) ? O.none() : causeOrSilence(step, printed);
          });
        })
      )
    )
  );

const isListed = (line: string): boolean => Str.startsWith("  - ")(line) || Str.startsWith("    ")(line);

const listedAfter = (lines: ReadonlyArray<string>, heading: number): ReadonlyArray<string> =>
  A.unfold(heading + 1, (next) => O.map(O.filter(A.get(lines, next), isListed), (line) => [line, next + 1] as const));

const listedCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(lines, (line, index) =>
      pipe(
        captured(FINDINGS_HEADING_PATTERN)(line),
        O.filter(() => !ADVISORY_HEADING_PATTERN.test(line) && !STEP_OUTPUT_PATTERN.test(line)),
        O.flatMap((source) => {
          const findings = listedAfter(lines, index);
          return A.isReadonlyArrayNonEmpty(findings) ? causeOf(source, [line, ...findings]) : O.none();
        }),
        O.map((cause) => ({ ...cause, attributed: false }))
      )
    )
  );

/**
 * Read the causes a failing region names, the failing tasks first.
 *
 * **Details**
 *
 * A step whose output holds another failed step or a Turbo `Failed:` list is
 * left out, because the inner one names the cause. Steps a group launched
 * together each keep their own output. A failing task or step that printed no
 * line of its own is named as silent. A finding list a step already printed is
 * not repeated, and one its heading calls advisory is not a cause. What the
 * tests of a Vitest run printed is never a cause; a failed run outside every
 * named step or task is one of its own.
 *
 * **Example** (A failing Turbo task among green ones)
 *
 * ```ts import.meta.vitest name="A failing Turbo task among green ones"
 * import { ciFailureCauses } from "@beep/repo-cli/commands/Ci"
 *
 * const causes = ciFailureCauses(
 *   ["//:lint:typos: ok", "//:lint:oxlint: src/a.ts:3:1 no-inline", " Failed:    //#lint:oxlint"].join("\n")
 * )
 * causes.map((cause) => cause.lines) // => [["src/a.ts:3:1 no-inline"]]
 * ```
 *
 * @param region - The failing lines isolated from a job log, oldest first.
 * @returns One cause for each failing task, step or finding list; empty when the log has none of the shapes.
 * @category utilities
 * @since 0.0.0
 */
export const ciFailureCauses = (region: string): ReadonlyArray<CiFailureCause> => {
  const lines = foldTestRuns(linesOf(region));
  const groupedSteps = namesFrom(STEP_DONE_PATTERN)(lines);
  const running = [
    ...turboCauses(lines),
    ...groupedStepCauses(lines, groupedSteps),
    ...stepCauses(lines, groupedSteps),
  ];
  const printed = HashSet.fromIterable(A.flatMap(running, (cause) => cause.lines));
  return [
    ...running,
    ...A.filter(
      [...testRunCauses(lines), ...listedCauses(lines)],
      (cause) => !A.every(cause.lines, (line) => HashSet.has(printed, line))
    ),
  ];
};

const STEP_START = "##[group]Run ";
const CLEANUP_START = "Post job cleanup.";
const TIMESTAMP_PATTERN = /^\uFEFF?\d{4}-\d{2}-\d{2}T[\d:.]+Z /u;

/**
 * The output of the last step a job started before its cleanup.
 *
 * **Details**
 *
 * A container action (OSV-Scanner) fails without writing an error marker, so
 * its failing step cannot be told from the log. GitHub skips the steps after a
 * failure, which makes the last one started the likely one. It is a guess: a
 * step under `if: always()` still starts after the failure.
 *
 * **Example** (A container action's exit)
 *
 * ```ts import.meta.vitest name="A container action's exit"
 * import { ciLastStepOutput } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const log = ["##[group]Run scan", "1 vulnerability", "Exit code: 1", "Post job cleanup."].join("\n")
 * O.getOrNull(ciLastStepOutput(log)) // => "Run scan\n1 vulnerability\nExit code: 1"
 * ```
 *
 * @param raw - A whole job log as the per-job endpoint serves it.
 * @returns The step's lines without GitHub's decoration, or none when the log starts no step.
 * @category utilities
 * @since 0.0.0
 */
export const ciLastStepOutput = (raw: string): O.Option<string> => {
  const lines = A.map(Str.split(raw, /\r?\n/u), Str.replace(TIMESTAMP_PATTERN, ""));
  const job = O.match(A.findFirstIndex(lines, Str.startsWith(CLEANUP_START)), {
    onNone: () => lines,
    onSome: (end) => A.take(lines, end),
  });
  return O.map(A.findLastIndex(job, Str.startsWith(STEP_START)), (start) =>
    stripYeetMonitorLogDecoration(A.join(A.drop(job, start), "\n"))
  );
};
