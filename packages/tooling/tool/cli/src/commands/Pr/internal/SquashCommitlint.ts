/**
 * Lint the exact squash message a merge sends, before it is sent.
 *
 * **Details**
 *
 * `main` is PR-only and every PR is squash-merged, so the commit that reaches
 * `main` is not one a PR-head Commitlint run ever saw. A squash message that
 * fails `commitlint.config.ts` turns the required Commitlint check red on
 * `main` with nothing but the next merge to clear it (episode ep47,
 * 2026-10-19). {@link lintSquashCommitMessage} runs the same `bunx commitlint`
 * the CI lane runs, and the linted header and body go into the merge request.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliId.create("commands/Yeet/internal/SquashCommitlint");

/**
 * The predicted squash commit: its header line and the body below it.
 *
 * **Example** (A one-line squash)
 *
 * ```ts
 * import { SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const message = SquashCommitMessage.make({ header: "fix(x): y (#7)", body: "" })
 * console.log(message.header) // "fix(x): y (#7)"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitMessage extends S.Opaque<SquashCommitMessage, { readonly brand: unique symbol }>()(
  S.Struct({ header: S.NonEmptyString, body: S.String }).pipe(
    $I.annoteSchema("SquashCommitMessage", {
      description: "The squash commit message GitHub is predicted to write: header and body.",
    })
  )
) {}

/**
 * Render the message as the text commitlint reads: header, blank line, body.
 *
 * **Example** (Render a one-line squash)
 *
 * ```ts
 * import { renderSquashCommitMessage, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(renderSquashCommitMessage(SquashCommitMessage.make({ header: "fix(x): y (#7)", body: "" })))
 * // "fix(x): y (#7)"
 * ```
 *
 * @param message - The predicted message.
 * @returns The full commit message text.
 * @category formatting
 * @since 0.0.0
 */
export const renderSquashCommitMessage = (message: SquashCommitMessage): string =>
  Str.isEmpty(message.body) ? message.header : `${message.header}\n\n${message.body}`;

/**
 * The line limit `commitlint.config.ts` enforces on the header, body and footer
 * (`@commitlint/config-conventional` plus the repo's `body-max-line-length`).
 *
 * **Example** (Read the limit)
 *
 * ```ts
 * import { COMMITLINT_MAX_LINE_LENGTH } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(COMMITLINT_MAX_LINE_LENGTH) // 100
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const COMMITLINT_MAX_LINE_LENGTH = 100;

/**
 * The longest commit subject that survives the squash body: a subject becomes a
 * `* <subject>` bullet, two characters longer than itself.
 *
 * **Gotchas**
 *
 * The first commit subject usually also becomes the PR title (`yeet publish`
 * titles the PR from it), and the header is `<PR title> (#n)` against
 * `header-max-length` 100, so that subject has the tighter budget of
 * {@link squashPullRequestTitleMaxLength}: about 92 for a four-digit PR.
 *
 * **Example** (Read the subject budget)
 *
 * ```ts
 * import { SQUASH_COMMIT_SUBJECT_MAX_LENGTH } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(SQUASH_COMMIT_SUBJECT_MAX_LENGTH) // 98
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SQUASH_COMMIT_SUBJECT_MAX_LENGTH = COMMITLINT_MAX_LINE_LENGTH - 2;

/**
 * The longest PR title whose pinned header `<title> (#n)` stays within
 * `header-max-length`: the line limit minus the ` (#n)` suffix.
 *
 * **Example** (A four-digit PR leaves 92 characters)
 *
 * ```ts
 * import { squashPullRequestTitleMaxLength } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(squashPullRequestTitleMaxLength(1915)) // 92
 * ```
 *
 * @param prNumber - The pull request number the header suffix carries.
 * @returns The title budget in characters.
 * @category constants
 * @since 0.0.0
 */
export const squashPullRequestTitleMaxLength = (prNumber: number): number =>
  COMMITLINT_MAX_LINE_LENGTH - Str.length(` (#${prNumber})`);

/**
 * The squash header every Yeet merge pins as `commit_title`: `<PR title> (#n)`.
 *
 * **Gotchas**
 *
 * Without a `commit_title` GitHub composes the header from the repository's
 * `COMMIT_OR_PR_TITLE` default, which for a single-commit pull request is the
 * commit's subject, not the PR title: a title edited after the commit never
 * reaches the squash (#3441, 2026-11-20, a 108-character header on `main`).
 *
 * **Example** (Pin a header)
 *
 * ```ts
 * import { pinnedSquashCommitTitle } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(pinnedSquashCommitTitle("fix(x): y", 7)) // "fix(x): y (#7)"
 * ```
 *
 * @param title - The PR title, as GitHub reports it.
 * @param prNumber - The pull request number the header suffix carries.
 * @returns The header the merge request sends.
 * @category formatting
 * @since 0.0.0
 */
export const pinnedSquashCommitTitle: {
  (title: string, prNumber: number): string;
  (prNumber: number): (title: string) => string;
} = dual(2, (title: string, prNumber: number): string => `${title} (#${prNumber})`);

/**
 * Why a linted squash header no longer matches the PR title read again just
 * before the merge request, if it does not.
 *
 * **Details**
 *
 * The merge sends the linted header; a title edited between the lint and the
 * request would otherwise land unseen as the stale header. A drift refuses the
 * merge so the next run lints the new title.
 *
 * **Example** (A title edited after the lint)
 *
 * ```ts
 * import { SquashCommitMessage, squashTitleDrift } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 * import * as O from "effect/Option"
 *
 * const linted = SquashCommitMessage.make({ header: "fix: old (#7)", body: "" })
 * console.log(O.isSome(squashTitleDrift(linted, 7, "fix: new"))) // true
 * console.log(O.isNone(squashTitleDrift(linted, 7, "fix: old"))) // true
 * ```
 *
 * @param linted - The message whose commitlint verdict admitted the merge.
 * @param prNumber - The pull request about to merge.
 * @param freshTitle - The PR title read immediately before the merge request.
 * @returns The refusal detail, or None when the header still matches.
 * @category workflows
 * @since 0.0.0
 */
export const squashTitleDrift: {
  (linted: SquashCommitMessage, prNumber: number, freshTitle: string): O.Option<string>;
  (prNumber: number, freshTitle: string): (linted: SquashCommitMessage) => O.Option<string>;
} = dual(
  3,
  (linted: SquashCommitMessage, prNumber: number, freshTitle: string): O.Option<string> =>
    O.liftPredicate(pinnedSquashCommitTitle(freshTitle, prNumber), (header) => header !== linted.header).pipe(
      O.map(
        (header) =>
          `the PR title changed after the squash message was linted: linted "${linted.header}", now "${header}"; re-run the merge to lint the new title`
      )
    )
);

/**
 * **Example** (Describe a long bullet)
 *
 * ```ts
 * import { SquashCommitlintOffendingLine } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const line = SquashCommitlintOffendingLine.make({ line: 7, length: 102, text: "* docs(doctrine): ..." })
 * console.log(line.line) // 7
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitlintOffendingLine extends S.Opaque<
  SquashCommitlintOffendingLine,
  { readonly brand: unique symbol }
>()(
  S.Struct({ line: S.Finite, length: S.Finite, text: S.String }).pipe(
    $I.annoteSchema("SquashCommitlintOffendingLine", {
      description: "A predicted squash message line longer than the commitlint limit, 1-based.",
    })
  )
) {}

/**
 * **Example** (A pass)
 *
 * ```ts
 * import { SquashCommitlintPass } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(SquashCommitlintPass.make({})._tag) // "pass"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitlintPass extends S.Opaque<SquashCommitlintPass, { readonly brand: unique symbol }>()(
  S.TaggedStruct("pass", {}).pipe(
    $I.annoteSchema("SquashCommitlintPass", { description: "Commitlint accepted the predicted squash message." })
  )
) {}

/**
 * **Example** (The ep47 failure)
 *
 * ```ts
 * import { SquashCommitlintFail, SquashCommitlintOffendingLine } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const fail = SquashCommitlintFail.make({
 *   rules: ["footer-max-line-length"],
 *   offendingLines: [SquashCommitlintOffendingLine.make({ line: 7, length: 102, text: "* docs(doctrine): ..." })],
 * })
 * console.log(fail.rules[0]) // "footer-max-line-length"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitlintFail extends S.Opaque<SquashCommitlintFail, { readonly brand: unique symbol }>()(
  S.TaggedStruct("fail", {
    rules: S.NonEmptyArray(S.NonEmptyString),
    offendingLines: S.Array(SquashCommitlintOffendingLine),
  }).pipe(
    $I.annoteSchema("SquashCommitlintFail", {
      description: "Commitlint refused the predicted squash message, naming the rules and the lines over the limit.",
    })
  )
) {}

/**
 * Commitlint gave no verdict: it could not be spawned, or it exited without
 * naming a rule. The merge gate treats this as a hold, never as a pass.
 *
 * **Example** (A missing binary)
 *
 * ```ts
 * import { SquashCommitlintUnavailable } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(SquashCommitlintUnavailable.make({ detail: "bunx: command not found" })._tag) // "unavailable"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitlintUnavailable extends S.Opaque<
  SquashCommitlintUnavailable,
  { readonly brand: unique symbol }
>()(
  S.TaggedStruct("unavailable", { detail: S.NonEmptyString }).pipe(
    $I.annoteSchema("SquashCommitlintUnavailable", {
      description: "Commitlint could not run or gave no verdict; an unknown, never a pass.",
    })
  )
) {}

/**
 * What commitlint said about the predicted squash message.
 *
 * **Example** (Check a verdict)
 *
 * ```ts
 * import { SquashCommitlintPass, SquashCommitlintVerdict } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(SquashCommitlintVerdict)(SquashCommitlintPass.make({}))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SquashCommitlintVerdict = S.Union([
  SquashCommitlintPass,
  SquashCommitlintFail,
  SquashCommitlintUnavailable,
]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("SquashCommitlintVerdict", {
    description: "Pass, fail with the named rules, or no verdict.",
  })
);

/**
 * What commitlint said about the predicted squash message.
 *
 * @category models
 * @since 0.0.0
 */
export type SquashCommitlintVerdict = typeof SquashCommitlintVerdict.Type;

/**
 * **Example** (A passing report)
 *
 * ```ts
 * import { SquashCommitlintPass, SquashCommitlintReport, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const report = SquashCommitlintReport.make({
 *   message: SquashCommitMessage.make({ header: "fix(x): y (#7)", body: "" }),
 *   verdict: SquashCommitlintPass.make({}),
 * })
 * console.log(report.verdict._tag) // "pass"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashCommitlintReport extends S.Opaque<SquashCommitlintReport, { readonly brand: unique symbol }>()(
  S.Struct({ message: SquashCommitMessage, verdict: SquashCommitlintVerdict }).pipe(
    $I.annoteSchema("SquashCommitlintReport", {
      description: "The predicted squash message and commitlint's verdict on it.",
    })
  )
) {}

// `✖   footer's lines must not be longer than 100 characters [footer-max-line-length]`
const COMMITLINT_ERROR_RULE = /^\s*✖.*\[([a-z0-9-]+)\]\s*$/u;

// Commitlint colors its report when a TTY or FORCE_COLOR asks; the child runs
// with NO_COLOR, and the codes are stripped anyway before the rule is read.
const ANSI_ESCAPE = /\u001b\[[0-9;]*m/gu;

const namedErrorRules = (output: string): ReadonlyArray<string> =>
  A.filterMap(Str.split("\n")(Str.replace(ANSI_ESCAPE, Str.empty)(output)), (line) =>
    Result.fromNullishOr(COMMITLINT_ERROR_RULE.exec(line)?.[1], () => undefined)
  );

// Body and footer max-line-length rules exempt URL lines; the header never does.
const COMMITLINT_URL_LINE = /\bhttps?:\/\/\S+/u;

/**
 * The lines of the rendered message longer than {@link COMMITLINT_MAX_LINE_LENGTH}, 1-based.
 *
 * **Details**
 *
 * Body and footer lines carrying URLs are exempt under `@commitlint/ensure`.
 * The header has no URL exemption and is reported whenever it exceeds the limit.
 *
 * **Example** (Find the long bullet)
 *
 * ```ts
 * import { squashCommitlintOffendingLines, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const long = squashCommitlintOffendingLines(
 *   SquashCommitMessage.make({ header: "fix(x): y (#7)", body: `* ${"a".repeat(100)}` })
 * )
 * console.log(long.map((line) => [line.line, line.length])) // [[3, 102]]
 * ```
 *
 * @param message - The predicted message.
 * @returns Every line over the limit, in order.
 * @category utilities
 * @since 0.0.0
 */
export const squashCommitlintOffendingLines = (
  message: SquashCommitMessage
): ReadonlyArray<SquashCommitlintOffendingLine> =>
  A.filterMap(Str.split("\n")(renderSquashCommitMessage(message)), (text, index) =>
    Str.length(text) > COMMITLINT_MAX_LINE_LENGTH && (index === 0 || !COMMITLINT_URL_LINE.test(text))
      ? Result.succeed(SquashCommitlintOffendingLine.make({ line: index + 1, length: Str.length(text), text }))
      : Result.failVoid
  );

/**
 * One finished commitlint run over a predicted message: its exit status, the
 * report it printed, and the message it read.
 *
 * **Example** (A passing run)
 *
 * ```ts
 * import { CommitlintRun, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const run = CommitlintRun.make({
 *   exitCode: 0,
 *   output: "✔   found 0 problems, 0 warnings",
 *   message: SquashCommitMessage.make({ header: "fix(x): y (#7)", body: "" }),
 * })
 * console.log(run.exitCode) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CommitlintRun extends S.Opaque<CommitlintRun, { readonly brand: unique symbol }>()(
  S.Struct({ exitCode: S.Finite, output: S.String, message: SquashCommitMessage }).pipe(
    $I.annoteSchema("CommitlintRun", {
      description: "A finished commitlint run: exit status, printed report, and the message it read.",
    })
  )
) {}

/**
 * Classify one commitlint run: exit 0 passes; a non-zero exit that names at
 * least one rule fails on those rules; anything else is no verdict.
 *
 * **Example** (Classify the ep47 run)
 *
 * ```ts
 * import { classifyCommitlintRun, CommitlintRun, SquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * const verdict = classifyCommitlintRun(
 *   CommitlintRun.make({
 *     exitCode: 1,
 *     output: "✖   footer's lines must not be longer than 100 characters [footer-max-line-length]\n✖   found 1 problems",
 *     message: SquashCommitMessage.make({ header: "fix(x): y (#7)", body: `* ${"a".repeat(100)}` }),
 *   })
 * )
 * console.log(verdict._tag) // "fail"
 * ```
 *
 * @param run - The exit status, the printed report and the message commitlint read.
 * @returns The verdict.
 * @category utilities
 * @since 0.0.0
 */
export const classifyCommitlintRun = ({ exitCode, output, message }: CommitlintRun): SquashCommitlintVerdict => {
  if (exitCode === 0) return SquashCommitlintPass.make({});
  const rules = A.dedupe(namedErrorRules(output));
  return A.match(rules, {
    onEmpty: (): SquashCommitlintVerdict =>
      SquashCommitlintUnavailable.make({
        detail: `commitlint exited ${exitCode} without naming a rule: ${Str.trim(output) || "no output"}`,
      }),
    onNonEmpty: (named) =>
      SquashCommitlintFail.make({ rules: named, offendingLines: squashCommitlintOffendingLines(message) }),
  });
};

const encoder = new TextEncoder();

interface SquashLintCheckout {
  readonly repoRoot: string;
}

/**
 * Run the repo's commitlint (`bunx commitlint --verbose`, cwd the repo root,
 * the message on stdin, exactly as the `commitlint` CI lane runs it) on a
 * predicted squash message. Never fails: a spawn failure is an `unavailable`
 * verdict, which the merge gate holds on.
 *
 * **Example** (Build the lint effect)
 *
 * ```ts
 * import { lintSquashCommitMessage } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(typeof lintSquashCommitMessage) // "function"
 * ```
 *
 * @param context - Its `repoRoot` is the cwd, so `commitlint.config.ts` is the config commitlint loads.
 * @param message - The predicted squash message fed to commitlint over stdin.
 * @returns The report.
 * @category workflows
 * @since 0.0.0
 */
export const lintSquashCommitMessage = Effect.fn("Yeet.lintSquashCommitMessage")(function* (
  context: SquashLintCheckout,
  message: SquashCommitMessage
): Effect.fn.Return<SquashCommitlintReport, never, ChildProcessSpawner.ChildProcessSpawner> {
  const verdict = yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make("bunx", ["commitlint", "--verbose"], {
        cwd: context.repoRoot,
        env: { NO_COLOR: "1", FORCE_COLOR: "0" },
        extendEnv: true,
        stdin: Stream.make(encoder.encode(renderSquashCommitMessage(message))),
        stdout: "pipe",
        stderr: "pipe",
      });
      const [code, output] = yield* Effect.all([handle.exitCode, handle.all.pipe(Stream.decodeText, Stream.mkString)], {
        concurrency: "unbounded",
      });
      return classifyCommitlintRun(CommitlintRun.make({ exitCode: code, output, message }));
    })
  ).pipe(
    Effect.catch((cause) =>
      Effect.succeed(SquashCommitlintUnavailable.make({ detail: `bunx commitlint could not run: ${cause.message}` }))
    )
  );
  return SquashCommitlintReport.make({ message, verdict });
});

const renderOffending = (lines: ReadonlyArray<SquashCommitlintOffendingLine>): string =>
  A.join(
    A.map(lines, (line) => `line ${line.line} (${line.length} chars): "${line.text}"`),
    "; "
  );

// Which part of the squash a rule judges: header, type, scope and subject rules
// read the pinned `<PR title> (#n)` line, body and footer rules read the commit
// messages below it. Offending line numbers back the same split (line 1 is the
// header) for a length rule whose family name is not recognised.
const HEADER_RULE = /^(?:header|type|scope|subject)-/u;
const COMMITS_RULE = /^(?:body|footer)-/u;

const remedies = (
  rules: ReadonlyArray<string>,
  offendingLines: ReadonlyArray<SquashCommitlintOffendingLine>
): ReadonlyArray<string> => {
  const header = A.some(rules, (rule) => HEADER_RULE.test(rule)) || A.some(offendingLines, (line) => line.line === 1);
  const commits = A.some(rules, (rule) => COMMITS_RULE.test(rule)) || A.some(offendingLines, (line) => line.line > 1);
  const title = `shorten or reword the PR title: the header is "<title> (#n)", ${COMMITLINT_MAX_LINE_LENGTH} chars or fewer`;
  const subjects = `the squash body bullets every commit subject as "* <subject>", so reword commit subjects to ${SQUASH_COMMIT_SUBJECT_MAX_LENGTH} chars or fewer and keep body lines to ${COMMITLINT_MAX_LINE_LENGTH} or fewer`;
  return header || commits ? [...(header ? [title] : []), ...(commits ? [subjects] : [])] : [title, subjects];
};

/**
 * One line for a verdict: `pass`, the failing rules with the offending lines
 * and the remedy, or why there is no verdict.
 *
 * **Details**
 *
 * The remedy follows the rule family first and the offending lines second:
 * `header-*`, `type-*`, `scope-*` and `subject-*` rules, or line 1, judge the
 * pinned `<PR title> (#n)` header, which only the PR title clears; `body-*`
 * and `footer-*` rules, or any later line, judge the commit messages, which a
 * reworded subject or body clears. A rule outside both families with no line
 * over the limit gets both remedies.
 *
 * **Example** (Render a pass)
 *
 * ```ts
 * import { renderSquashCommitlintVerdict, SquashCommitlintPass } from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint"
 *
 * console.log(renderSquashCommitlintVerdict(SquashCommitlintPass.make({}))) // "pass"
 * ```
 *
 * @param verdict - The verdict to render.
 * @returns One line, starting with the rule names for a failure.
 * @category formatting
 * @since 0.0.0
 */
export const renderSquashCommitlintVerdict = (verdict: SquashCommitlintVerdict): string =>
  SquashCommitlintVerdict.match(verdict, {
    pass: () => "pass",
    fail: ({ rules, offendingLines }) =>
      A.join(
        [
          `${A.join(rules, ", ")}${A.isReadonlyArrayNonEmpty(offendingLines) ? ` at ${renderOffending(offendingLines)}` : ""}`,
          ...remedies(rules, offendingLines),
        ],
        "; "
      ),
    unavailable: ({ detail }) => `commitlint gave no verdict (${detail}); an unknown is never a pass`,
  });
