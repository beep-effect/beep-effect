/**
 * The causes a failing job's log names: what each failing Turbo task, repo CLI
 * step and ratchet printed about its own red.
 *
 * **Details**
 *
 * A lane that keeps going after its first red interleaves the failing task's
 * findings with the output of every green one, so neither the first error
 * lines nor the last lines of the region name the cause. The log itself says
 * which part failed in three shapes, read here in order: Turbo's `Failed:`
 * list over task-prefixed lines, the repo CLI's `[beep-cli] <step>: failed in`
 * line closing a streamed step, and a `[tag] <heading>:` line over `  - `
 * findings.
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

const $I = $RepoCliId.create("commands/Ci/CiFailureCause");

/**
 * **Example** (One failing task)
 *
 * ```ts
 * import { CiFailureCause } from "@beep/repo-cli/commands/Ci"
 *
 * const cause = CiFailureCause.make({ source: "//#lint:oxlint", lines: ["Found 1 error."], findings: [] })
 * console.log(cause.source) // "//#lint:oxlint"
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
  }).pipe(
    $I.annoteSchema("CiFailureCause", {
      description:
        "The failing task, step or ratchet a job log names, the lines it printed, those of them that name an error or a source position, and how many of its lines are already left out.",
    })
  )
) {}

const TURBO_FAILED_PATTERN = /^\s*Failed:\s+(\S.*)$/u;
const TURBO_TASK_PATTERN = /^(.+)#([^#]+)$/u;
const STEP_FAILED_PATTERN = /^\[beep-cli\] (\S+): failed in [\d.]+ms$/u;
const FINDINGS_HEADING_PATTERN = /^\[([\w:-]+)\] .*:$/u;
const ADVISORY_HEADING_PATTERN = /non-blocking|warning only/u;
const VITEST_FAIL_PATTERN = /^\s*FAIL\s+\S/u;
const FINDING_PATTERN =
  /\berror TS\d+\b|\bERROR\b|\b[A-Za-z]*(?:Error|error): |::error\b|^\s*(?:[✗×]|FAIL\b)|[\w@-]\.[a-z]+:\d+|^\s+- |^- \S+\//u;
const NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /^\s*$/u,
  /^\$ /u,
  /^cache (?:miss|hit|bypass)\b/u,
  /^error: script "[^"]+" exited with code \d+$/u,
  /^\[[\w:-]+\](?: [\w.]+=\S*)+$/u,
  /^\{"schemaVersion":/u,
  /node_modules\//u,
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
      onSome: (index) => A.drop(lines, index),
    }
  );

const causeOf = (source: string, printed: ReadonlyArray<string>): O.Option<CiFailureCause> =>
  pipe(
    fromFirstTestFailure(A.filter(printed, (line) => !isNoise(line))),
    A.map(readableAnnotation),
    A.match({
      onEmpty: O.none<CiFailureCause>,
      onNonEmpty: (lines) =>
        CiFailureCause.makeOption({ source, lines, findings: A.filter(lines, (line) => FINDING_PATTERN.test(line)) }),
    })
  );

const captured = (pattern: RegExp) => (line: string) =>
  O.flatMap(Str.match(pattern)(line), (match) => O.fromNullishOr(match[1]));

const turboFailedTasks: (lines: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.map(flow(captured(TURBO_FAILED_PATTERN), O.map(Str.split(/,\s*/u)))),
  A.getSomes,
  A.flatten,
  A.dedupe
);

const turboPrefix = (task: string): string => `${Str.replace(TURBO_TASK_PATTERN, "$1:$2")(task)}: `;

const turboCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(turboFailedTasks(lines), (task) => {
      const prefix = turboPrefix(task);
      return causeOf(task, A.map(A.filter(lines, Str.startsWith(prefix)), Str.slice(prefix.length)));
    })
  );

const stepCause =
  (lines: ReadonlyArray<string>) =>
  (failedLine: string, index: number): O.Option<CiFailureCause> =>
    pipe(
      captured(STEP_FAILED_PATTERN)(failedLine),
      O.flatMap((step) => {
        const before = A.take(lines, index);
        const printed = O.match(A.findLastIndex(before, Str.startsWith(`[beep-cli] ${step}: `)), {
          onNone: A.empty<string>,
          onSome: (start) => A.drop(before, start + 1),
        });
        return A.some(printed, (line) => STEP_FAILED_PATTERN.test(line) || TURBO_FAILED_PATTERN.test(line))
          ? O.none()
          : causeOf(step, printed);
      })
    );

const stepCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(A.map(lines, stepCause(lines)));

const isListedFinding = Str.startsWith("  - ");
const isListedDetail = Str.startsWith("    ");

const listedCauses = (lines: ReadonlyArray<string>): ReadonlyArray<CiFailureCause> =>
  A.getSomes(
    A.map(lines, (line, index) =>
      pipe(
        captured(FINDINGS_HEADING_PATTERN)(line),
        O.filter(() => !ADVISORY_HEADING_PATTERN.test(line)),
        O.flatMap((source) => {
          const findings = A.takeWhile(
            A.drop(lines, index + 1),
            (listed) => isListedFinding(listed) || isListedDetail(listed)
          );
          return A.isReadonlyArrayNonEmpty(findings) ? causeOf(source, [line, ...findings]) : O.none();
        })
      )
    )
  );

/**
 * Read the causes a failing region names, the failing tasks first.
 *
 * **Details**
 *
 * A step whose output holds another failed step or a Turbo `Failed:` list is
 * left out, because the inner one names the cause. A finding list a step
 * already printed is not repeated.
 *
 * **Example** (A failing Turbo task among green ones)
 *
 * ```ts
 * import { ciFailureCauses } from "@beep/repo-cli/commands/Ci"
 *
 * const causes = ciFailureCauses(
 *   ["//:lint:typos: ok", "//:lint:oxlint: src/a.ts:3:1 no-inline", " Failed:    //#lint:oxlint"].join("\n")
 * )
 * console.log(causes.map((cause) => cause.lines)) // [["src/a.ts:3:1 no-inline"]]
 * ```
 *
 * @param region - The failing lines isolated from a job log, oldest first.
 * @returns One cause for each failing task, step or finding list; empty when the log has none of the shapes.
 * @category utilities
 * @since 0.0.0
 */
export const ciFailureCauses = (region: string): ReadonlyArray<CiFailureCause> => {
  const lines = A.map(Str.split(stripGithubLogEscapes(region), /\r?\n/u), Str.trimEnd);
  const running = [...turboCauses(lines), ...stepCauses(lines)];
  const printed = HashSet.fromIterable(A.flatMap(running, (cause) => cause.lines));
  return [
    ...running,
    ...A.filter(listedCauses(lines), (cause) => !A.every(cause.lines, (line) => HashSet.has(printed, line))),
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
 * failure, which makes the last one started the likely one.
 *
 * **Example** (A container action's exit)
 *
 * ```ts
 * import { ciLastStepOutput } from "@beep/repo-cli/commands/Ci"
 * import * as O from "effect/Option"
 *
 * const log = ["##[group]Run scan", "1 vulnerability", "Exit code: 1", "Post job cleanup."].join("\n")
 * console.log(O.getOrNull(ciLastStepOutput(log))) // "Run scan\n1 vulnerability\nExit code: 1"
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
