/**
 * Effect governance command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithPrintedExit, failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as F from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { CommentLawOptions } from "./CommentLaw.model.ts";
import { runCommentCensus, runCommentLaw, runCommentLawWrite, runCommentList } from "./CommentLaw.ts";
import { CommentApplyOptions } from "./CommentStrip.model.ts";
import { runCommentApply, runCommentLedger } from "./CommentStrip.ts";
import { PrivateHomePathsOptions } from "./PrivateHomePaths.model.ts";
import { formatPrivateHomePathFinding, runPrivateHomePaths } from "./PrivateHomePaths.ts";
import type { CommentLawFinding, CommentLawSummary } from "./CommentLaw.model.ts";
import type { CommentApplySummary } from "./CommentStrip.model.ts";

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

const commentLawBaseOf = (flag: string): O.Option<string> =>
  F.pipe(
    [flag, Bun.env.BEEP_PROOF_BASE, Bun.env.BEEP_YEET_PROOF_BASE],
    A.map((value) => O.filter(O.map(O.fromUndefinedOr(value), Str.trim), Str.isNonEmpty)),
    A.getSomes,
    A.head
  );

const commentFindingLine = (finding: CommentLawFinding): string =>
  finding.line > 0
    ? `  - ${finding.file}:${finding.line}  ${finding.kind ?? finding.rule}  "${finding.excerpt}"`
    : `  - ${finding.rule}  ${finding.file}  ${finding.excerpt}`;

const escapeAnnotationData = (value: string): string =>
  Str.replaceAll("\n", "%0A")(Str.replaceAll("\r", "%0D")(Str.replaceAll("%", "%25")(value)));

const escapeAnnotationProperty = (value: string): string =>
  Str.replaceAll(",", "%2C")(Str.replaceAll(":", "%3A")(escapeAnnotationData(value)));

const commentAnnotation = (level: "error" | "warning", finding: CommentLawFinding): string =>
  `::${level} file=${escapeAnnotationProperty(finding.file)}${finding.line > 0 ? `,line=${finding.line}` : ""},title=${escapeAnnotationProperty(`comment-law ${finding.rule}`)}::${escapeAnnotationData(finding.excerpt)}`;

const reportCommentLaw = Effect.fn("reportCommentLaw")(function* (summary: CommentLawSummary) {
  const prefix = "[comment-law]";
  const level = summary.enforcement === "blocking" ? "error" : "warning";
  yield* Console.log(
    `${prefix} enforcement=${summary.enforcement} base=${Str.slice(0, 12)(summary.base)} changed_files=${summary.changedFiles} introduced=${summary.introduced} removed=${summary.removed} findings=${A.length(summary.findings)}`
  );
  const introduced = A.filter(summary.findings, (finding) => finding.rule === "introduced-comment");
  const scoped = A.filter(summary.findings, (finding) => finding.rule !== "introduced-comment");
  if (A.isReadonlyArrayNonEmpty(introduced)) {
    yield* Console.log(`${prefix} ${A.length(introduced)} comment(s) introduced since the merge base:`);
    yield* Effect.forEach(introduced, (finding) => Console.log(commentFindingLine(finding)), {
      concurrency: 1,
      discard: true,
    });
    yield* printLines([
      `${prefix} editing a comment counts as writing a new one; moving it unchanged does not.`,
      `${prefix} instead: delete it if the code already says it; put the reason in a name, type, schema`,
      `${prefix}   annotation, test title or assertion; record a real decision under <package>/decisions/`,
      `${prefix}   (run /delete-comment). There is no baseline to regenerate and no allowlist.`,
    ]);
  }
  if (A.isReadonlyArrayNonEmpty(scoped)) {
    yield* Console.log(`${prefix} pending-scope lock:`);
    yield* Effect.forEach(scoped, (finding) => Console.log(commentFindingLine(finding)), {
      concurrency: 1,
      discard: true,
    });
  }
  yield* Effect.forEach(
    summary.advisories,
    (finding) => Console.log(`${prefix} advisory: ${commentFindingLine(finding)}`),
    {
      concurrency: 1,
      discard: true,
    }
  );
  if (Bun.env.GITHUB_ACTIONS === "true")
    yield* Effect.forEach(summary.findings, (finding) => Console.log(commentAnnotation(level, finding)), {
      concurrency: 1,
      discard: true,
    });
  if (summary.enforcement === "advisory" && A.isReadonlyArrayNonEmpty(summary.findings))
    yield* Console.log(`${prefix} advisory: these findings do not fail the check until the law turns blocking.`);
});

const printCommentCensus = Effect.fn("printCommentCensus")(function* (cwd: string, json: boolean) {
  const rows = yield* runCommentCensus(cwd);
  if (json) return yield* printCommandJson(rows);
  return yield* Effect.forEach(rows, (row) => Console.log(`${row.root}\t${row.kind}\t${row.count}`), {
    concurrency: 1,
    discard: true,
  });
});

const printCommentList = Effect.fn("printCommentList")(function* (cwd: string, list: string, json: boolean) {
  const findings = yield* runCommentList(cwd, list);
  if (json) return yield* printCommandJson(findings);
  return yield* Effect.forEach(findings, (finding) => Console.log(commentFindingLine(finding)), {
    concurrency: 1,
    discard: true,
  });
});

const writeCommentShards = Effect.fn("writeCommentShards")(function* (cwd: string, json: boolean) {
  const shards = yield* runCommentLawWrite(cwd);
  if (json) return yield* printCommandJson(shards);
  return yield* Console.log(`[comment-law] pending shards=${A.length(shards)}`);
});

const writeCommentLedger = Effect.fn("writeCommentLedger")(function* (cwd: string, path: string, json: boolean) {
  const summary = yield* runCommentLedger(cwd, path);
  if (json) return yield* printCommandJson(summary);
  return yield* Console.log(`[comment-law] ledger=${summary.path} rows=${summary.rows} protected=${summary.protected}`);
});

const refusalCounts = (summary: CommentApplySummary): ReadonlyArray<string> =>
  F.pipe(
    R.toEntries(A.groupBy(summary.refusals, (refusal): string => refusal.reason)),
    A.map(([reason, refusals]) => `${reason}=${A.length(refusals)}`)
  );

const reportCommentApply = Effect.fn("reportCommentApply")(function* (summary: CommentApplySummary) {
  yield* Console.log(
    `[comment-law] deleted=${summary.deleted} refused=${A.length(summary.refusals)} files_touched=${A.length(summary.filesTouched)}`
  );
  yield* Console.log(`[comment-law] refused by reason: ${A.join(refusalCounts(summary), " ") || "none"}`);
  yield* Effect.forEach(
    A.filter(summary.refusals, (refusal) => refusal.reason !== "protected"),
    (refusal) =>
      Console.log(`  - ${refusal.file}:${refusal.line}  ${refusal.cid}  ${refusal.reason}  ${refusal.detail}`),
    { concurrency: 1, discard: true }
  );
  if (A.isReadonlyArrayEmpty(summary.filesTouched)) return;
  yield* Effect.forEach(summary.filesTouched, (file) => Console.log(`  touched: ${file}`), {
    concurrency: 1,
    discard: true,
  });
  yield* Console.log("[comment-law] next: biome format --write on the touched files, then bun run beep laws comments.");
});

const applyCommentVotes = Effect.fn("applyCommentVotes")(function* (
  cwd: string,
  ledger: string,
  votes: ReadonlyArray<string>,
  json: boolean
) {
  const summary = yield* runCommentApply(
    CommentApplyOptions.make({ cwd, ledger, votes: A.filter(votes, Str.isNonEmpty) })
  );
  if (json) yield* printCommandJson(summary);
  else yield* reportCommentApply(summary);
  if (A.some(summary.refusals, (refusal) => refusal.reason === "proof-failed" || refusal.reason === "parse-error"))
    return yield* failWithReportedExit("[comment-law] the AST-identity proof refused a file; it was left unchanged.");
});

const checkCommentLaw = Effect.fn("checkCommentLaw")(function* (
  cwd: string,
  base: string,
  staged: boolean,
  push: boolean,
  json: boolean
) {
  if (staged && push) return yield* failWithPrintedExit("[comment-law] --staged and --push cannot be combined.");
  const summary = yield* runCommentLaw(
    CommentLawOptions.make({
      cwd,
      staged,
      push,
      ...O.match(commentLawBaseOf(base), { onNone: () => ({}), onSome: (value) => ({ base: value }) }),
    })
  );
  if (json) yield* printCommandJson(summary);
  else yield* reportCommentLaw(summary);
  if (summary.failed) return yield* failWithReportedExit("[comment-law] check failed.");
});

const lawsCommentsCommand = Command.make(
  "comments",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Run the growth check against the merge base and the pending-scope lock (the default mode)")
    ),
    base: Flag.String("base").pipe(
      Flag.withDefault(""),
      Flag.withDescription("Ref to diff against; falls back to BEEP_PROOF_BASE, BEEP_YEET_PROOF_BASE, then origin/main")
    ),
    staged: Flag.Boolean("staged").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Compare the index with HEAD and skip the lock (pre-commit)")
    ),
    push: Flag.Boolean("push").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Use HEAD as base and judge the whole-tree lock when unchanged (CI push runs only)")
    ),
    census: Flag.Boolean("census").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Count every comment by package root and kind")
    ),
    list: Flag.String("list").pipe(
      Flag.withDefault(""),
      Flag.withDescription("List the banned comments under a repository-relative path")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Seed the pending shards when none exist, otherwise prune swept scopes")
    ),
    ledger: Flag.String("ledger").pipe(
      Flag.withDefault(""),
      Flag.withDescription("Write .beep/comment-law/ledger/<path-slug>.jsonl for the banned comments under a path")
    ),
    apply: Flag.String("apply").pipe(
      Flag.withDefault(""),
      Flag.withDescription("Delete the ledger rows two --votes files agree on, behind an AST-identity proof")
    ),
    votes: Flag.String("votes").pipe(
      Flag.atLeast(0),
      Flag.withDescription("A cid<TAB>code<TAB>ref vote file for --apply; pass it at least twice")
    ),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Emit schema-shaped JSON")),
  },
  Effect.fn(function* ({ base, staged, push, census, list, ledger, apply, votes, write, json }) {
    const cwd = process.cwd();
    const modes = A.filter(
      [census, Str.isNonEmpty(list), Str.isNonEmpty(ledger), Str.isNonEmpty(apply), write],
      F.identity
    );
    if (A.length(modes) > 1)
      return yield* failWithPrintedExit("[comment-law] choose one of --census, --list, --ledger, --apply and --write.");
    if (A.isReadonlyArrayNonEmpty(votes) && Str.isEmpty(apply))
      return yield* failWithPrintedExit("[comment-law] --votes is read only with --apply.");
    if (census) return yield* printCommentCensus(cwd, json);
    if (Str.isNonEmpty(list)) return yield* printCommentList(cwd, list, json);
    if (Str.isNonEmpty(ledger)) return yield* writeCommentLedger(cwd, ledger, json);
    if (Str.isNonEmpty(apply)) return yield* applyCommentVotes(cwd, apply, votes, json);
    if (write) return yield* writeCommentShards(cwd, json);
    return yield* checkCommentLaw(cwd, base, staged, push, json);
  })
).pipe(
  Command.withDescription("Ban new prose comments and local JSDoc: merge-base growth check and pending-scope lock")
);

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
  printLines([
    "Effect governance commands:",
    "- bun run beep laws private-home-paths --check",
    "- bun run beep laws comments --check [--base <ref>]",
    "- bun run beep laws comments --census",
    "- bun run beep laws comments --ledger <path>",
    "- bun run beep laws comments --apply <ledger.jsonl> --votes <a.tsv> --votes <b.tsv>",
  ])
).pipe(
  Command.withDescription("Effect governance validation and migration commands"),
  Command.withSubcommands([lawsPrivateHomePathsCommand, lawsCommentsCommand])
) as Command.Command<"laws", {}, {}, never, never>;
