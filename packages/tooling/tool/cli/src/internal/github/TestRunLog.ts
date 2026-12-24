/**
 * Vitest runs inside a hosted job log.
 *
 * **Details**
 *
 * A test may print any failure shape and still pass: a Turbo `Failed:` line, a
 * TypeScript error, a timeout. Whoever reads a job log for its cause must
 * therefore read a run by what Vitest reports about it, not by its output.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $RepoCliId.create("internal/github/TestRunLog");

/**
 * **Example** (A green run)
 *
 * ```ts import.meta.vitest name="A green run"
 * import { TestRunLog } from "@beep/repo-cli/test/SharedInternals"
 *
 * const run = TestRunLog.make({ finished: true, printed: [" RUN  v5.1.0 /repo", "   Duration  2s"], failures: [] })
 * run.failures.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TestRunLog extends S.Opaque<TestRunLog, { readonly brand: unique symbol }>()(
  S.Struct({
    finished: S.Boolean,
    printed: S.Array(S.String),
    failures: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("TestRunLog", {
      description:
        "One Vitest run of a job log: whether it reached its summary, every line it printed, and the lines Vitest itself reports as failed. A run cut short has its failed tests and the output after its last finished test file instead.",
    })
  )
) {}

const RUN_START_PATTERN = /^\s*RUN\s+v\d/u;
const TASK_RUN_START_PATTERN = /^(\S+:\S+: )\s*RUN\s+v\d/u;
const RUN_END_PATTERN = /^\s*Duration\s+\d/u;
const RUN_FAILURES_PATTERN = /^\s*⎯+ (?:Failed (?:Suites|Tests) \d+|Unhandled [A-Za-z ]+) ⎯+$/u;
const TEST_FILE_PATTERN = /^\s[✓❯×↓]\s+(?:\S+\s+)?\S+ \(\d+ tests?\b/u;
const TEST_CONSOLE_PATTERN = /^(?:stdout|stderr) \| /u;
const FAILED_TEST_PATTERN = /^\s*×\s|^\s❯\s.*\| \d+ failed\b/u;
const STEP_NAMED_PATTERN = /^\[beep-cli\] (\S+): /u;
const STEP_CLOSED_PATTERN = /^\[beep-cli\] (\S+)(?:: (?:ok|failed|done) in [\d.]+ms| output:|: failed \d+ step\(s\))$/u;
const SETUP_ERROR_PATTERN = /\berror TS\d+\b|^\s*(?:[A-Za-z]*Error|error): /u;

const matches =
  (pattern: RegExp) =>
  (line: string): boolean =>
    pattern.test(line);

const firstGroup =
  (pattern: RegExp) =>
  (line: string): O.Option<string> =>
    O.flatMap(Str.match(pattern)(line), (match) => O.fromNullishOr(match[1]));

type TestRun = { readonly start: number; readonly end: number; readonly finished: boolean };

const endsWithOwnSummary = (printed: ReadonlyArray<string>): boolean =>
  O.exists(
    O.all([A.findLastIndex(printed, matches(TEST_FILE_PATTERN)), A.findLastIndex(printed, matches(RUN_END_PATTERN))]),
    ([file, end]) => file < end && !A.some(A.take(A.drop(printed, file), end - file), matches(TEST_CONSOLE_PATTERN))
  );

const testRunFrom = (lines: ReadonlyArray<string>, start: number): TestRun => {
  const steps = A.getSomes(A.map(A.take(lines, start), firstGroup(STEP_NAMED_PATTERN)));
  const printed = A.drop(lines, start + 1);
  const stepClosed = O.getOrElse(
    A.findFirstIndex(printed, (line) =>
      O.exists(firstGroup(STEP_CLOSED_PATTERN)(line), (step) => A.contains(steps, step))
    ),
    () => printed.length
  );
  const closed = O.getOrElse(
    A.findFirstIndex(
      A.take(printed, stepClosed),
      (line, index) => RUN_START_PATTERN.test(line) && endsWithOwnSummary(A.take(printed, index))
    ),
    () => stepClosed
  );
  const outlivesSibling = () =>
    pipe(
      A.drop(printed, closed),
      A.takeWhile((line) => !RUN_START_PATTERN.test(line)),
      A.findFirstIndex(matches(RUN_END_PATTERN)),
      O.map((end) => closed + end)
    );
  const summary = O.orElse(A.findLastIndex(A.take(printed, closed), matches(RUN_END_PATTERN)), outlivesSibling);
  return {
    start,
    end: start + 1 + O.match(summary, { onNone: () => closed, onSome: (end) => end + 1 }),
    finished: O.isSome(summary),
  };
};

const testRuns = (lines: ReadonlyArray<string>): ReadonlyArray<TestRun> =>
  A.unfold(0, (from) =>
    O.map(A.findFirstIndex(A.drop(lines, from), matches(RUN_START_PATTERN)), (index) => {
      const run = testRunFrom(lines, from + index);
      return [run, run.end] as const;
    })
  );

const afterLastTestFile = (printed: ReadonlyArray<string>): number =>
  O.match(A.findLastIndex(printed, matches(TEST_FILE_PATTERN)), { onNone: () => 1, onSome: (last) => last + 1 });

const failuresOf = (printed: ReadonlyArray<string>): ReadonlyArray<string> => {
  const reported = afterLastTestFile(printed);
  return pipe(
    A.findFirstIndex(A.drop(printed, reported), matches(RUN_FAILURES_PATTERN)),
    O.match({
      onNone: A.empty<string>,
      onSome: (start) => [
        ...pipe(
          printed,
          A.takeWhile((line) => !TEST_FILE_PATTERN.test(line) && !TEST_CONSOLE_PATTERN.test(line)),
          A.filter(matches(SETUP_ERROR_PATTERN))
        ),
        ...A.drop(printed, reported + start),
      ],
    })
  );
};

const lastSignsOf = (printed: ReadonlyArray<string>): ReadonlyArray<string> => {
  const reported = afterLastTestFile(printed);
  return [...A.filter(A.take(printed, reported), matches(FAILED_TEST_PATTERN)), ...A.drop(printed, reported)];
};

/**
 * Replace each Vitest run of a log with the lines a reader wants of it.
 *
 * **Details**
 *
 * A run ends at its last `Duration` line before the step around it closes, so
 * a run or a step a test printed does not end it. It also ends before a second
 * run of the same step, told from a printed one by the first run's summary:
 * Vitest prints that after its last test file, with no console output between.
 * The lines of a Turbo task are read without their `<package>:<task>: ` prefix,
 * whatever other tasks print between them, and their replacement carries it.
 *
 * **Example** (Drop a passing test's output)
 *
 * ```ts import.meta.vitest name="Drop a passing test's output"
 * import { replaceTestRuns } from "@beep/repo-cli/test/SharedInternals"
 *
 * const log = [" RUN  v5.1.0 /repo", "error TS2589: a fixture", "   Duration  2s", "the real red"]
 * replaceTestRuns(log, (run) => run.failures) // => ["the real red"]
 * ```
 *
 * @param lines - A log's lines without terminal escapes, oldest first.
 * @param replacement - The lines that stand for a run.
 * @returns The log's other lines around the replacements.
 * @category utilities
 * @since 0.0.0
 */
export const replaceTestRuns: {
  (replacement: (run: TestRunLog) => ReadonlyArray<string>): (lines: ReadonlyArray<string>) => ReadonlyArray<string>;
  (lines: ReadonlyArray<string>, replacement: (run: TestRunLog) => ReadonlyArray<string>): ReadonlyArray<string>;
} = dual(
  2,
  (lines: ReadonlyArray<string>, replacement: (run: TestRunLog) => ReadonlyArray<string>): ReadonlyArray<string> => {
    const unprefixed = replaceRunsOf(lines, "", replacement);
    const tasks = A.dedupe(A.getSomes(A.map(unprefixed, firstGroup(TASK_RUN_START_PATTERN))));
    return A.reduce(tasks, unprefixed, (left, prefix) => replaceRunsOf(left, prefix, replacement));
  }
);

const replaceRunsOf = (
  lines: ReadonlyArray<string>,
  prefix: string,
  replacement: (run: TestRunLog) => ReadonlyArray<string>
): ReadonlyArray<string> => {
  const blank = Str.trimEnd(prefix);
  const positions = A.getSomes(
    A.map(lines, (line, index) => (Str.startsWith(prefix)(line) || line === blank ? O.some(index) : O.none()))
  );
  const own = A.map(A.getSomes(A.map(positions, (position) => A.get(lines, position))), Str.slice(prefix.length));
  const replaced = HashMap.fromIterable(
    A.flatMap(testRuns(own), ({ start, end, finished }) => {
      const printed = A.take(A.drop(own, start), end - start);
      const failures = finished ? failuresOf(printed) : lastSignsOf(printed);
      const shown = A.map(replacement(TestRunLog.make({ finished, printed, failures })), (line) => `${prefix}${line}`);
      return A.map(
        A.take(A.drop(positions, start), end - start),
        (position, offset) => [position, offset === 0 ? shown : A.empty<string>()] as const
      );
    })
  );
  return A.flatMap(lines, (line, index) => O.getOrElse(HashMap.get(replaced, index), () => [line]));
};
