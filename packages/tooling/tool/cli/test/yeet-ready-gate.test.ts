import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubError } from "@beep/github/GitHubError";
import { Repo, RepoRef } from "@beep/github/Repo";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { YeetCommandError } from "@beep/repo-cli/commands/Yeet/Yeet.errors";
import { layerGithubRest, layerGraphqlBudget } from "@beep/repo-cli/test/SharedInternals";
import {
  collectYeetStatus,
  decideYeetReadyGate,
  deriveYeetMergeReady,
  FINAL_CHECK_RECEIPT_DIR,
  FinalCheckReceipt,
  FinalCheckRefreshOwnChange,
  FinalCheckRefreshPass,
  FinalCheckRefreshRefused,
  FinalCheckRefreshRewrite,
  FinalCheckStepResult,
  flipPullRequestReady,
  judgeHostedDeferrals,
  MergeGateCheckRun,
  ProofJobRecord,
  ProofJobRequest,
  ProofJobSubmitter,
  ProofJobUnit,
  parseYeetReadyInheritedRed,
  pushReviewerRequestForTesting,
  RepoRunContext,
  ReviewLaneFlipRow,
  readPullRequestForReadyStampingFooterForTesting,
  readYeetReviewLaneLedger,
  recordInheritedRedsWithRest,
  recordYeetReviewLaneRows,
  reviewerRequestPushable,
  runYeetReady,
  runYeetReadyGate,
  SquashCommitlintFail,
  SquashCommitlintOffendingLine,
  SquashCommitlintPass,
  SquashCommitlintReport,
  SquashCommitMessage,
  spliceYeetInheritedRedsSection,
  YEET_REVIEWER_REQUEST_SUBJECT,
  YeetHeadMoveUnchanged,
  YeetReadyInheritedRed,
  YeetReadyOptions,
  YeetReadyPullRequestRead,
  YeetStatusArtifact,
  YeetStatusRemote,
  YeetStatusReviewThread,
  YeetWatchCheck,
  yeetOpenReadyHooks,
} from "@beep/repo-cli/test/Yeet";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { constant, dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { provideLegacyGh, recordedGithub, restPullRequest } from "./support/YeetGithub.ts";
import { rewriteWindowScenario } from "./support/YeetHeadMove.ts";
import type { SpawnScript } from "@beep/commands/ScriptedSpawner";
import type { GraphQLDocument } from "@beep/github/GraphQL";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const encodeRewriteReceipt = S.encodeEffect(S.fromJsonString(FinalCheckReceipt));

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));
const gitPlatform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer);

const headSha = "abc1234def";

const context = RepoRunContext.make({
  base: "origin/main",
  branch: "feature/ready-gate",
  cwd: "/repo",
  head: "HEAD",
  originalArgv: [],
  packetDir: ".beep/yeet",
  repoRoot: "/repo",
  turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
});

// A fake of the monitor's pull request read: the remote summary as
// `collectYeetStatus` reports it, with readiness derived the same way.
const prView = (
  overrides: Partial<{
    readonly number: number;
    readonly available: boolean;
    readonly checks: ReadonlyArray<YeetWatchCheck>;
    readonly failingOptionalCheckCount: number;
    readonly failingRequiredCheckCount: number;
    readonly headSha: O.Option<string>;
    readonly isDraft: boolean;
    readonly labels: ReadonlyArray<string>;
    readonly mergeable: string;
    readonly pendingCheckCount: number;
    readonly pendingOptionalCheckCount: number;
    readonly pendingRequiredCheckCount: number;
    readonly state: string;
    readonly unresolvedReviewThreadCount: number;
    readonly unresolvedThreads: O.Option<ReadonlyArray<YeetStatusReviewThread>>;
  }> = {}
): YeetReadyPullRequestRead => {
  const remote = YeetStatusRemote.make({
    available: true,
    checked: true,
    detail: "PR #42 OPEN",
    state: "OPEN",
    number: 42,
    headSha: O.some(headSha),
    isDraft: true,
    // A draft admitted to heavy at its open, so the flip has no label to add.
    labels: ["ready-for-heavy"],
    mergeable: "MERGEABLE",
    mergeStateStatus: "DRAFT",
    requiredCheckCount: 3,
    failingRequiredCheckCount: 0,
    pendingRequiredCheckCount: 0,
    unresolvedReviewThreadCount: 0,
    ...overrides,
  });
  const closeout = YeetStatusArtifact.make({
    detail: "closed",
    issueCount: 0,
    path: "pr-closeout.json",
    state: "present",
    reviewedHeadSha: O.some(headSha),
  });
  return YeetReadyPullRequestRead.make({ remote, mergeReady: deriveYeetMergeReady(closeout, remote) });
};

const noPullRequest = YeetReadyPullRequestRead.make({
  remote: YeetStatusRemote.make({ available: false, checked: true, detail: "no pull request for this branch" }),
  mergeReady: O.none(),
});

// The squash-commitlint advisory the flip prints: a passing verdict by default.
const squashMessage = SquashCommitMessage.make({ header: "feat(ready): gate (#42)", body: "" });
// The flip pushes a reviewer re-request; tests answer it without running git.
const stubReviewerRequest = () => Effect.succeed("[yeet] reviewer re-request stubbed");

const passingFinalCheck = (_context: RepoRunContext, head: string) =>
  Effect.succeedSome(
    FinalCheckReceipt.make({
      headSha: head,
      mergeBase: Str.repeat(40)("0"),
      base: "origin/main",
      complete: true,
      verdict: "pass",
      startedAt: "2026-10-24T00:00:00.000Z",
      finishedAt: "2026-10-24T00:01:00.000Z",
      steps: [],
      expectationRewrites: [],
    })
  );
// A passing receipt stamped `yeet-final-check/v1`, the pre-versioning tag. The
// version check runs before the digest check, so the digest `make` fills in
// does not change the refusal.
const legacyV1Receipt = (head: string) =>
  Effect.map(passingFinalCheck(context, head), (receipt) =>
    FinalCheckReceipt.make({ ...O.getOrThrow(receipt), schemaVersion: "yeet-final-check/v1" })
  );
const passingSquashCommitlint = () =>
  Effect.succeed(SquashCommitlintReport.make({ message: squashMessage, verdict: SquashCommitlintPass.make({}) }));
const longBullet = `* ${Str.repeat(100)("a")}`;
const failingSquashCommitlint = () =>
  Effect.succeed(
    SquashCommitlintReport.make({
      message: SquashCommitMessage.make({ ...squashMessage, body: longBullet }),
      verdict: SquashCommitlintFail.make({
        rules: ["footer-max-line-length"],
        offendingLines: [SquashCommitlintOffendingLine.make({ line: 3, length: 102, text: longBullet })],
      }),
    })
  );

describe("yeet ready gate decision (push-first-publish D11: ready at content-final)", () => {
  it.each(["GraphQL: API rate limit exceeded", "authentication required", "network unreachable"])(
    "reports an unreadable PR as unknown: %s",
    (reason) => {
      const read = YeetReadyPullRequestRead.make({
        remote: YeetStatusRemote.make({
          available: false,
          checked: true,
          detail: reason,
          readFailure: YeetCommandError.makeOption({ message: reason }),
        }),
        mergeReady: O.none(),
      });
      expect(decideYeetReadyGate(read)).toMatchObject({
        _tag: "blocked",
        blocker: "pr-open",
        detail: `could not read the pull request: ${reason}; retry after the GitHub rate limit resets or restore GitHub access`,
      });
    }
  );

  it("reports a successful lookup with no PR separately from a closed PR", () => {
    expect(decideYeetReadyGate(noPullRequest)).toMatchObject({
      _tag: "blocked",
      blocker: "pr-open",
      detail: "no open pull request was found for this branch",
    });
    expect(decideYeetReadyGate(prView({ state: "CLOSED" }))).toMatchObject({
      _tag: "blocked",
      blocker: "pr-open",
      detail: "pull request #42 is CLOSED",
    });
  });

  it.effect("explains an unread remote without a captured command failure", () =>
    Effect.gen(function* () {
      for (const remote of [
        YeetStatusRemote.make({ available: false, checked: false, detail: "remote read skipped" }),
        YeetStatusRemote.make({ available: true, checked: true, detail: "state missing" }),
      ]) {
        expect(decideYeetReadyGate(YeetReadyPullRequestRead.make({ remote, mergeReady: O.none() }))).toMatchObject({
          _tag: "blocked",
          blocker: "pr-open",
          detail: `could not read the pull request: ${remote.detail}; retry after the GitHub rate limit resets or restore GitHub access`,
        });
      }
    })
  );

  it("flips a draft whose threads are answered and required checks are green", () => {
    expect(decideYeetReadyGate(prView())).toMatchObject({ _tag: "flip", prNumber: 42 });
  });

  it.each([
    ["required checks still pending", prView({ pendingRequiredCheckCount: 2, pendingCheckCount: 2 })],
    ["the heavy matrix still pending", prView({ pendingOptionalCheckCount: 9, pendingCheckCount: 9 })],
    [
      "a red optional lane such as Heavy / Coverage Regression",
      prView({
        failingOptionalCheckCount: 1,
        checks: [YeetWatchCheck.make({ name: "Heavy / Coverage Regression", outcome: "fail", required: false })],
      }),
    ],
  ] as const)("flips at content-final with %s", (_name, read) => {
    // The merge gate still refuses this pull request; only the flip is early.
    expect(O.exists(read.mergeReady, (ready) => ready.criteria.requiredChecksGreen)).toBe(false);
    expect(decideYeetReadyGate(read)).toMatchObject({ _tag: "flip", prNumber: 42 });
  });

  it("flips even while the base conflicts: the flip gates threads and known reds only", () => {
    expect(decideYeetReadyGate(prView({ mergeable: "CONFLICTING" }))).toMatchObject({ _tag: "flip" });
  });

  it("reports a non-draft as already ready", () => {
    expect(decideYeetReadyGate(prView({ isDraft: false }))).toMatchObject({ _tag: "already-ready", prNumber: 42 });
  });

  it.each([
    ["no pull request", noPullRequest, "pr-open"],
    ["a closed pull request", prView({ state: "CLOSED" }), "pr-open"],
    ["a failing required check", prView({ failingRequiredCheckCount: 1 }), "no-required-red"],
    [
      "a required check row that is red",
      prView({ checks: [YeetWatchCheck.make({ name: "Lint", outcome: "fail", required: true })] }),
      "no-required-red",
    ],
    ["an unanswered review thread", prView({ unresolvedReviewThreadCount: 1 }), "threads-resolved"],
  ] as const)("refuses %s and names the blocker", (_name, read, blocker) => {
    expect(decideYeetReadyGate(read)).toMatchObject({ _tag: "blocked", blocker });
  });

  it("names the first blocker in gate order when several fail", () => {
    expect(decideYeetReadyGate(prView({ failingRequiredCheckCount: 1, unresolvedReviewThreadCount: 3 }))).toMatchObject(
      { _tag: "blocked", blocker: "no-required-red" }
    );
  });
});

// S11: a required red inherited from main, attributed with --inherited.
const lint = YeetWatchCheck.make({ name: "Lint", outcome: "fail", required: true });
const knip = YeetWatchCheck.make({ name: "Knip", outcome: "fail", required: true });
const lintInherited = YeetReadyInheritedRed.make({ check: "Lint", attribution: "red on main since 2c1cb448ba" });
const knipInherited = YeetReadyInheritedRed.make({ check: "Knip", attribution: "red on main since 9f1e0a2b3c" });
const redRead = (checks: ReadonlyArray<YeetWatchCheck>, failingRequiredCheckCount = A.length(checks)) =>
  prView({ checks, failingRequiredCheckCount });

describe("yeet ready --inherited decision (S11)", () => {
  it("flips when every failing required check is attributed, carrying the applied attributions", () => {
    const decision = decideYeetReadyGate(redRead([lint, knip]), [lintInherited, knipInherited]);
    expect(decision).toMatchObject({ _tag: "flip", prNumber: 42 });
    expect(decision._tag === "flip" ? decision.inherited : []).toEqual([lintInherited, knipInherited]);
  });

  it("the pipeable form decides the same", () => {
    expect(decideYeetReadyGate([lintInherited])(redRead([lint]))).toMatchObject({ _tag: "flip" });
  });

  it("refuses on no-required-red when only some failing required checks are attributed", () => {
    expect(decideYeetReadyGate(redRead([lint, knip]), [lintInherited])).toMatchObject({
      _tag: "blocked",
      blocker: "no-required-red",
    });
  });

  it("fails closed when the census counts more failing required checks than it names", () => {
    expect(decideYeetReadyGate(redRead([lint], 2), [lintInherited])).toMatchObject({
      _tag: "blocked",
      blocker: "no-required-red",
    });
  });

  it("drops an attribution naming a check that is not failing", () => {
    const decision = decideYeetReadyGate(redRead([lint]), [lintInherited, knipInherited]);
    expect(decision._tag === "flip" ? decision.inherited : []).toEqual([lintInherited]);
    const green = decideYeetReadyGate(prView(), [knipInherited]);
    expect(green._tag === "flip" ? green.inherited : ["not a flip"]).toEqual([]);
  });

  it("without --inherited a failing required check still refuses, and the detail names the S11 escape", () => {
    const decision = decideYeetReadyGate(redRead([lint]));
    expect(decision).toMatchObject({ _tag: "blocked", blocker: "no-required-red" });
    expect(decision._tag === "blocked" ? decision.detail : "").toMatch(
      /; under S11, attribute a red inherited from main with --inherited "<check>=<attribution>"$/u
    );
    expect(decideYeetReadyGate(prView())).toMatchObject({ _tag: "flip", inherited: [] });
  });

  it("parses --inherited as <check>=<attribution> and rejects the rest", () => {
    assertSome(
      parseYeetReadyInheritedRed("Lint = red on main since 2c1cb448ba"),
      YeetReadyInheritedRed.make({ check: "Lint", attribution: "red on main since 2c1cb448ba" })
    );
    assertNone(parseYeetReadyInheritedRed("Lint"));
    assertNone(parseYeetReadyInheritedRed("=red on main"));
  });
});

describe("yeet ready provenance stamp", () => {
  it.effect("records the session and re-asserts the footer once across the gate's two reads", () =>
    Effect.gen(function* () {
      const stamped = yield* Ref.make(false);
      const stamps = yield* Ref.make<ReadonlyArray<number>>([]);
      const read = readPullRequestForReadyStampingFooterForTesting({
        read: () => Effect.succeed(prView()),
        stamp: (_context, prNumber) => Ref.update(stamps, A.append(prNumber)),
        stamped,
      });
      yield* read(context);
      yield* read(context);
      const got = yield* Ref.get(stamps);
      expect(got).toEqual([42]);
    })
  );

  it.effect("stamps nothing when the branch has no pull request", () =>
    Effect.gen(function* () {
      const stamps = yield* Ref.make(0);
      const read = readPullRequestForReadyStampingFooterForTesting({
        read: () => Effect.succeed(noPullRequest),
        stamp: () => Ref.update(stamps, (n) => n + 1),
        stamped: yield* Ref.make(false),
      });
      const value = yield* read(context);
      expect(value).toBe(noPullRequest);
      const got = yield* Ref.get(stamps);
      expect(got).toBe(0);
    })
  );
});

describe("spliceYeetInheritedRedsSection", () => {
  const section = (attribution: string) =>
    `<!-- yeet-inherited-reds:start -->\n## Inherited reds (S11) at ${headSha}\n\n- \`Lint\`: ${attribution}\n<!-- yeet-inherited-reds:end -->`;
  const provenance = "---\n\n<!-- yeet-provenance:start -->\n## Provenance\n<!-- yeet-provenance:end -->\n";

  it("appends the section after one blank line when the body has no marker", () => {
    assertSome(
      spliceYeetInheritedRedsSection("Summary\n", [lintInherited], headSha),
      `Summary\n\n${section(lintInherited.attribution)}\n`
    );
    assertSome(spliceYeetInheritedRedsSection("", [lintInherited], headSha), `${section(lintInherited.attribution)}\n`);
  });

  it("inserts the section before the provenance footer, its rule included", () => {
    assertSome(
      spliceYeetInheritedRedsSection(`Summary\n\n${provenance}`, [lintInherited], headSha),
      `Summary\n\n${section(lintInherited.attribution)}\n\n${provenance}`
    );
  });

  it("replaces an existing section and keeps everything around it", () => {
    const body = `Summary\n\n${section("old")}\n\nNotes\n\n${provenance}`;
    assertSome(
      spliceYeetInheritedRedsSection([lintInherited], headSha)(body),
      `Summary\n\n${section(lintInherited.attribution)}\n\nNotes\n\n${provenance}`
    );
  });

  it("rewrites a stale section to None when no inherited reds apply and keeps surrounding text", () => {
    const body = `Summary\n\n${section("old")}\n\nNotes\n\n${provenance}`;
    assertSome(
      spliceYeetInheritedRedsSection(body, [], headSha),
      `Summary\n\n<!-- yeet-inherited-reds:start -->\n## Inherited reds (S11) at ${headSha}\n\nNone: no required check is red on this head.\n<!-- yeet-inherited-reds:end -->\n\nNotes\n\n${provenance}`
    );
    assertSome(spliceYeetInheritedRedsSection(`Summary\n\n${provenance}`, [], headSha), `Summary\n\n${provenance}`);
    assertNone(spliceYeetInheritedRedsSection("<!-- yeet-inherited-reds:start -->", [], headSha));
  });

  it("refuses an orphan, repeated or out-of-order marker instead of guessing a span", () => {
    const start = "<!-- yeet-inherited-reds:start -->";
    const end = "<!-- yeet-inherited-reds:end -->";
    assertNone(spliceYeetInheritedRedsSection(`Summary\n${start}\nhand-written notes`, [lintInherited], headSha));
    assertNone(spliceYeetInheritedRedsSection(`Summary\n${end}\nthen ${start}`, [lintInherited], headSha));
    assertNone(spliceYeetInheritedRedsSection(`${section("a")}\n\n${section("b")}`, [lintInherited], headSha));
  });
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "yeet ready gate run",
  (it) => {
    const recordingMarkReady =
      (calls: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>, fails = false) =>
      (prNumber: number) =>
        Ref.update(calls, (all) => [...all, ["ready", `${prNumber}`]]).pipe(
          Effect.andThen(
            fails
              ? Effect.fail(
                  YeetCommandError.make({
                    message: "could not mark pull request #42 ready for review: not permitted",
                    command: "bun run beep yeet gh pr ready 42",
                    exitCode: 1,
                  })
                )
              : Effect.void
          )
        );
    // The flip takes the gate read twice: once to decide, once to confirm right
    // before `gh pr ready`. This fake answers the first read with `first` and
    // every later read with `later`.
    const readTwice = (first: YeetReadyPullRequestRead, later: YeetReadyPullRequestRead) =>
      Effect.map(
        Ref.make(0),
        (count) => () => Ref.getAndUpdate(count, (n) => n + 1).pipe(Effect.map((n) => (n === 0 ? first : later)))
      );

    it.effect("runs gh pr ready on the read pull request when the gate holds", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got1 = yield* Ref.get(calls);
        expect(got1).toEqual([["ready", "42"]]);
      })
    );

    // Open ready at content-final (2026-11-13): a `--draft` open carries no
    // heavy-admission label, so the flip is what admits the heavy matrix.
    it.effect("applies the heavy-admission label when it flips a cheap-tier draft", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const admitted = yield* Ref.make<ReadonlyArray<number>>([]);
        const flip = (labels: ReadonlyArray<string>) =>
          runYeetReadyGate(context, {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            read: () => Effect.succeed(prView({ labels })),
            markReady: recordingMarkReady(calls),
            admitHeavy: (_context, prNumber) => Ref.update(admitted, A.append(prNumber)),
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedNone,
          });
        const cheapTier = yield* flip([]);
        expect(cheapTier._tag).toBe("flip");
        const afterCheapTier = yield* Ref.get(admitted);
        expect(afterCheapTier).toEqual([42]);
        // A draft that already carries the label starts no second Heavy Admit run.
        yield* flip(["ready-for-heavy"]);
        const afterLabelled = yield* Ref.get(admitted);
        expect(afterLabelled).toEqual([42]);
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([
          ["ready", "42"],
          ["ready", "42"],
        ]);
      })
    );

    it.effect("keeps the flip when the heavy-admission label cannot be applied", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ labels: [] })),
          markReady: recordingMarkReady(calls),
          admitHeavy: () => Effect.fail(YeetCommandError.make({ message: "label edit failed", exitCode: 1 })),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const errors = yield* TestConsole.errorLines;
        expect(A.join(A.map(errors, String), "\n")).toContain("could not apply ready-for-heavy to PR #42");
      })
    );

    // Review r2 on #3251: the open may anchor a request only for a pull request
    // this checkout's ledger shows was opened ready and never flipped.
    it.effect("anchors an already-ready request on the open only when the ledger recorded a ready open", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // One pull request per case: the ledger keys a row by its pull request and instant.
        const anchorFor = Effect.fnUntraced(function* (prNumber: number, transitions: ReadonlyArray<"flip" | "open">) {
          const work = yield* fs.makeTempDirectoryScoped({ prefix: "ready-gate-anchor-" });
          const lane = RepoRunContext.make({ ...context, repoRoot: work, cwd: work });
          yield* recordYeetReviewLaneRows(
            work,
            A.map(transitions, (transition, index) =>
              ReviewLaneFlipRow.make({
                schemaVersion: "yeet-review-lane/v1",
                prNumber,
                branch: lane.branch,
                recordedAt: `2026-11-13T09:0${index}:00.000Z`,
                // The ledger keys a flip row by pull request and head.
                headSha: `${headSha}${index}`,
                at: `2026-11-13T09:0${index}:00.000Z`,
                transition,
              })
            )
          );
          // Another pull request's ready open in the same ledger says nothing about this one.
          yield* recordYeetReviewLaneRows(work, [
            ReviewLaneFlipRow.make({
              schemaVersion: "yeet-review-lane/v1",
              prNumber: prNumber + 1000,
              branch: "feature/other",
              recordedAt: "2026-11-13T08:00:00.000Z",
              headSha: `${headSha}f`,
              at: "2026-11-13T08:00:00.000Z",
              transition: "open",
            }),
          ]);
          const anchors = yield* Ref.make<ReadonlyArray<boolean | undefined>>([]);
          yield* runYeetReadyGate(lane, {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            read: () => Effect.succeed(prView({ isDraft: false, number: prNumber })),
            requestReview: (_context, _prNumber, _head, _allowPush, openedReady) =>
              Ref.update(anchors, A.append(openedReady)).pipe(Effect.as("[yeet] requested")),
          });
          return yield* Ref.get(anchors);
        });
        const opened = yield* anchorFor(101, ["open"]);
        expect(opened).toEqual([true]);
        // A flipped draft, a pull request flipped after its open, and one this checkout never recorded.
        const flipped = yield* anchorFor(102, ["flip"]);
        expect(flipped).toEqual([false]);
        const both = yield* anchorFor(103, ["open", "flip"]);
        expect(both).toEqual([false]);
        const unknown = yield* anchorFor(104, []);
        expect(unknown).toEqual([false]);
      })
    );

    it.effect("repairs a ready pull request that lacks the heavy-admission label", () =>
      Effect.gen(function* () {
        const admitted = yield* Ref.make<ReadonlyArray<number>>([]);
        const anchors = yield* Ref.make<ReadonlyArray<readonly [boolean | undefined, boolean | undefined]>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          read: () => Effect.succeed(prView({ isDraft: false, labels: [] })),
          admitHeavy: (_context, prNumber) => Ref.update(admitted, A.append(prNumber)),
          requestReview: (_context, _prNumber, _head, allowPush, openedReady) =>
            Ref.update(anchors, A.append([allowPush, openedReady] as const)).pipe(Effect.as("[yeet] requested")),
        });
        expect(decision._tag).toBe("already-ready");
        const got = yield* Ref.get(admitted);
        expect(got).toEqual([42]);
        const asked = yield* Ref.get(anchors);
        // This checkout's ledger has no ready open for #42, so the open does not anchor.
        expect(asked).toEqual([[false, false]]);
      })
    );

    // The receipt rule `yeet ready` enforces at a flip, asked by a publish
    // before its pull request exists.
    it.effect("refuses to open a pull request ready without a passing final-check receipt for the head", () =>
      Effect.gen(function* () {
        const hooks = yeetOpenReadyHooks({
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          rewriteCarry: () => Effect.die("no pull request exists yet, so no rewrite carry is read"),
        });
        const error = yield* hooks.requireProof(context, headSha).pipe(Effect.flip);
        expect(error._tag).toBe("YeetCommandError");
        expect(error.message).toContain("yeet publish refused to open the pull request ready");
        expect(error.message).toContain("Nothing was pushed");
        expect(error.message).toContain("bun run beep yeet final-check");
        expect(error.message).toContain("--draft");
        expect(error.message).not.toContain("yeet ready refused");
      })
    );

    it.effect("refuses to open ready on a failing receipt, and opens on a passing one", () =>
      Effect.gen(function* () {
        const failing = yeetOpenReadyHooks({
          finalCheck: (_context, head) =>
            Effect.map(
              passingFinalCheck(context, head),
              O.map((receipt) => FinalCheckReceipt.make({ ...receipt, verdict: "fail" }))
            ),
        });
        const error = yield* failing.requireProof(context, headSha).pipe(Effect.flip);
        expect(error.message).toContain("yeet publish refused to open the pull request ready");
        const passing = yeetOpenReadyHooks({ finalCheck: passingFinalCheck });
        yield* passing.requireProof(context, headSha);
        const logs = yield* TestConsole.logLines;
        expect(A.join(A.map(logs, String), "\n")).toContain("final-check receipt for abc1234def: pass");
      })
    );

    it.effect(
      "opens ready on an ancestor's receipt carried by the refresh rule, before a pull request number exists",
      () =>
        Effect.gen(function* () {
          const ancestor = Str.repeat(40)("9");
          const found = yield* passingFinalCheck(context, ancestor);
          const receipt = O.getOrThrow(found);
          const hooks = yeetOpenReadyHooks({
            finalCheck: () => Effect.succeedNone,
            refresh: (_context, head) =>
              Effect.succeedSome(FinalCheckRefreshPass.make({ receipt, finalHead: head, ownChanges: [] })),
          });
          yield* hooks.requireProof(context, headSha);
          const logs = yield* TestConsole.logLines;
          expect(A.join(A.map(logs, String), "\n")).toContain(`final <sha40> #<pr> receipt ${ancestor}`);
        })
    );

    it.effect("starts the review round and requests the reviewer without a push when a pull request opens ready", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const work = yield* fs.makeTempDirectoryScoped({ prefix: "ready-gate-open-" });
        const requests = yield* Ref.make<
          ReadonlyArray<readonly [number, string, boolean | undefined, boolean | undefined]>
        >([]);
        const hooks = yeetOpenReadyHooks({
          readAuthor: () => Effect.succeedSome("octocat"),
          requestReview: (_context, prNumber, confirmedHead, allowPush, openedReady) =>
            Ref.update(requests, A.append([prNumber, confirmedHead, allowPush, openedReady] as const)).pipe(
              Effect.as("[yeet] requested")
            ),
        });
        yield* hooks.afterOpen(RepoRunContext.make({ ...context, repoRoot: work, cwd: work }), 42, headSha);
        const got = yield* Ref.get(requests);
        // No push, and the open time may anchor the request: this is a ready open, not a flip.
        expect(got).toEqual([[42, headSha, false, true]]);
        const ledger = yield* readYeetReviewLaneLedger(work);
        expect(A.map(ledger.rows, (row) => row._tag)).toEqual(["flip"]);
        const logs = yield* TestConsole.logLines;
        expect(A.join(A.map(logs, String), "\n")).toContain("the review window starts now");
      })
    );

    it.effect("pushes the beep-reviewer re-request for the flipped head after the flip", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const requests = yield* Ref.make<ReadonlyArray<readonly [number, string]>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: (_context, prNumber, confirmedHead, _allowPush, openedReady) =>
            // A flip never anchors on the open: the timeline may not show its ready event yet.
            Effect.sync(() => expect(openedReady ?? false).toBe(false)).pipe(
              Effect.andThen(Ref.update(requests, A.append([prNumber, confirmedHead] as const))),
              Effect.as("[yeet] pushed")
            ),
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got2 = yield* Ref.get(calls);
        expect(got2).toEqual([["ready", "42"]]);
        const got3 = yield* Ref.get(requests);
        expect(got3).toEqual([[42, headSha]]);
      })
    );

    it.effect("records the flip with the pull request author in the checkout's review lane ledger", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const work = yield* fs.makeTempDirectoryScoped({ prefix: "ready-gate-flip-" });
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(RepoRunContext.make({ ...context, repoRoot: work, cwd: work }), {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          readAuthor: () => Effect.succeedSome("octocat"),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const ledger = yield* readYeetReviewLaneLedger(work);
        expect(A.map(ledger.rows, (row) => row._tag)).toEqual(["flip"]);
        assertSome(
          O.flatMap(A.head(ledger.rows), (row) => (row._tag === "flip" ? row.author : O.none())),
          "octocat"
        );
      })
    );

    it.effect("keeps the flip and prints a canonical manual request when the comment fails", () =>
      Effect.gen(function* () {
        const commentHead = Str.repeat(40)("a");
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(commentHead) })),
          markReady: recordingMarkReady(calls),
          requestReview: () =>
            Effect.fail(
              YeetCommandError.make({ message: "comment POST failed", command: "gh api comment", exitCode: 1 })
            ),
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got4 = yield* Ref.get(calls);
        expect(got4).toEqual([["ready", "42"]]);
        const lines = yield* TestConsole.logLines;
        const printed = A.join(A.map(lines, String), "\n");
        expect(printed).toContain("could not create the beep-reviewer re-request: comment POST failed");
        expect(printed).toContain(`<!-- beep-reviewer:request sha=${commentHead} -->`);
        expect(printed).toContain("Requesting beep-reviewer review of this ready PR head.");
        expect(printed).not.toContain("posted beep-reviewer request");
      })
    );

    it("pushes the re-request only from the flipped head", () => {
      expect(reviewerRequestPushable("abcdef1234", "abcdef1234")).toBe(true);
      expect(reviewerRequestPushable("fedcba9876", "abcdef1234")).toBe(false);
      expect(reviewerRequestPushable("abcdef1234")("abcdef1234")).toBe(true);
      expect(YEET_REVIEWER_REQUEST_SUBJECT).toBe("chore: re-request beep-reviewer (S32)");
    });

    it.effect("refuses to flip when the head moved between the gate read and the confirmation", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: yield* readTwice(prView(), prView({ headSha: O.some("fedcba9876") })),
          markReady: recordingMarkReady(calls),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetCommandError" });
        expect(error.message).toContain("changed between the gate read and the flip");
        expect(error.message).toContain(`gate ${headSha}, live fedcba9876`);
        const got5 = yield* Ref.get(calls);
        expect(got5).toEqual([]);
      })
    );

    it.effect("refuses to flip when the same head picks up a new thread before the confirmation", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: yield* readTwice(prView(), prView({ unresolvedReviewThreadCount: 1 })),
          markReady: recordingMarkReady(calls),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetCommandError" });
        expect(error.message).toContain("now blocked on threads-resolved");
        const got6 = yield* Ref.get(calls);
        expect(got6).toEqual([]);
      })
    );

    it.effect("flips past the author's own hold threads and warns that they still block the merge", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const held = prView({
          unresolvedReviewThreadCount: 2,
          unresolvedThreads: O.some([
            YeetStatusReviewThread.make({
              threadId: "PRRT_1",
              author: "octocat",
              excerpt: "Merge hold: review running",
              path: O.some("src/a.ts"),
              authorOnly: true,
            }),
            YeetStatusReviewThread.make({
              threadId: "PRRT_2",
              author: "octocat",
              excerpt: "Merge hold: wait for the parent",
              authorOnly: true,
            }),
          ]),
        });
        const read = YeetReadyPullRequestRead.make({ ...held, onlyAuthorThreads: true });
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          requestReview: stubReviewerRequest,
          read: () => Effect.succeed(read),
          markReady: recordingMarkReady(calls),
        });
        expect(decision._tag).toBe("flip");
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([["ready", "42"]]);
        const warnLines = yield* TestConsole.warnLines;
        const warned = A.join(A.map(warnLines, String), "\n");
        expect(warned).toContain("2 open review thread(s) have comments only from the pull request's author");
        expect(warned).toContain("the merge gate blocks until each one is resolved");
        expect(warned).toContain("src/a.ts: Merge hold: review running");
        expect(warned).toContain("PRRT_2: Merge hold: wait for the parent");
      })
    );

    it.effect("refuses with a typed error naming the blocker and never calls gh", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ unresolvedReviewThreadCount: 2 })),
          markReady: recordingMarkReady(calls),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "threads-resolved" });
        expect(error.message).toContain("blocked on threads-resolved");
        expect(error.message).toContain("2 review thread(s) still owe an answer");
        const got7 = yield* Ref.get(calls);
        expect(got7).toEqual([]);
      })
    );

    it.effect("refuses on final-check when the head has no passing receipt and never calls gh", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const refuse = (finalCheck: typeof passingFinalCheck) =>
          runYeetReadyGate(context, {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck,
            refresh: () => Effect.succeedNone,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            read: () => Effect.succeed(prView()),
            markReady: recordingMarkReady(calls),
          }).pipe(Effect.flip);
        const missing = yield* refuse(() => Effect.succeedNone);
        expect(missing).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(missing.message).toContain(`no final-check receipt for head ${headSha}`);
        expect(missing.message).toContain("bun run beep yeet final-check");
        const failing = yield* refuse((_context, head) =>
          Effect.map(
            passingFinalCheck(_context, head),
            O.map((receipt) => FinalCheckReceipt.make({ ...receipt, verdict: "fail" }))
          )
        );
        expect(failing).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        const got8 = yield* Ref.get(calls);
        expect(got8).toEqual([]);
      })
    );

    it.effect("refuses a v1 receipt on the head, carried from an ancestor, or carried across a rewrite", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const receiptHead = Str.repeat(40)("r");
        const base = {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        };
        const own = yield* runYeetReadyGate(context, {
          ...base,
          finalCheck: (_context, head) => Effect.asSome(legacyV1Receipt(head)),
        }).pipe(Effect.flip);
        expect(own).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        assertInclude(own.message, "the final-check receipt is yeet-final-check/v1");
        assertInclude(own.message, "re-run `bun run beep yeet final-check`");
        const ancestor = yield* runYeetReadyGate(context, {
          ...base,
          refresh: (_context, head) =>
            Effect.map(legacyV1Receipt(receiptHead), (receipt) =>
              FinalCheckRefreshPass.makeOption({ receipt, finalHead: head, ownChanges: [] })
            ),
        }).pipe(Effect.flip);
        expect(ancestor).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        assertInclude(
          ancestor.message,
          "does not carry from the ancestor: the final-check receipt is yeet-final-check/v1"
        );
        const rewrite = yield* runYeetReadyGate(context, {
          ...base,
          rewriteCarry: (_context, _pr, head) =>
            Effect.map(legacyV1Receipt(receiptHead), (receipt) =>
              FinalCheckRefreshRewrite.makeOption({
                receipt,
                finalHead: head,
                move: YeetHeadMoveUnchanged.make({
                  before: receiptHead,
                  after: head,
                  base: "synchronized-base",
                  commits: 1,
                }),
              })
            ),
        }).pipe(Effect.flip);
        expect(rewrite).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        assertInclude(
          rewrite.message,
          "does not carry across the GitHub rewrite: the final-check receipt is yeet-final-check/v1"
        );
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([]);
      })
    );

    it.effect("the default rewrite reader uses the pull's synchronized base and refuses a racing head", () =>
      Effect.gen(function* () {
        const scenario = yield* rewriteWindowScenario();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const receipt = yield* passingFinalCheck(scenario.context, scenario.s.l2).pipe(Effect.map(O.getOrThrow));
        const text = yield* encodeRewriteReceipt(receipt);
        const directory = path.join(scenario.s.root, FINAL_CHECK_RECEIPT_DIR);
        yield* fs.makeDirectory(directory, { recursive: true });
        yield* fs.writeFileString(path.join(directory, `${scenario.s.l2}.json`), text);
        const repo = RepoRunContext.make({ ...scenario.context, base: scenario.s.restackBase });
        const dependencies = {
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          read: () => Effect.succeed(prView({ number: 3050, headSha: O.some(scenario.s.c2), isDraft: false })),
          squashCommitlint: passingSquashCommitlint,
          requestReview: stubReviewerRequest,
        };
        const result = yield* runYeetReadyGate(repo, dependencies).pipe(scenario.github.provide);
        expect(result._tag).toBe("already-ready");
        const racingGithub = recordedGithub((call) =>
          call.path === "{repo}/pulls/3050"
            ? {
                body: restPullRequest({
                  number: 3050,
                  head: { ref: "probe", sha: "racing" },
                  base: { ref: "main", sha: scenario.s.squash },
                }),
              }
            : undefined
        );
        const racing = yield* runYeetReadyGate(repo, dependencies).pipe(racingGithub.provide, Effect.flip);
        expect(racing.message).toContain(`no final-check receipt for head ${Str.slice(0, 12)(scenario.s.c2)}`);
        // The pull still names this head, but its branch activity is unreadable: no prior
        // heads means no candidate receipt, so the missing-receipt refusal stands.
        const unreadableActivity = recordedGithub((call) =>
          call.path === "{repo}/pulls/3050"
            ? {
                body: restPullRequest({
                  number: 3050,
                  head: { ref: "probe", sha: scenario.s.c2 },
                  base: { ref: "main", sha: scenario.s.squash },
                }),
              }
            : call.path === "{repo}/activity"
              ? { status: 503 }
              : undefined
        );
        const blind = yield* runYeetReadyGate(repo, dependencies).pipe(unreadableActivity.provide, Effect.flip);
        expect(blind).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(blind.message).toContain(`no final-check receipt for head ${Str.slice(0, 12)(scenario.s.c2)}`);
        expect(A.some(unreadableActivity.calls, (call) => call.path === "{repo}/activity")).toBe(true);
      })
    );
    it.effect("renders a rewrite carry and uses the carried receipt on the current head", () =>
      Effect.gen(function* () {
        const receiptHead = Str.repeat(40)("r");
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          rewriteCarry: (_context, _pr, head) =>
            Effect.map(
              passingFinalCheck(_context, receiptHead),
              O.map((receipt) =>
                FinalCheckRefreshRewrite.make({
                  receipt,
                  finalHead: head,
                  move: YeetHeadMoveUnchanged.make({
                    before: receiptHead,
                    after: head,
                    base: "synchronized-base",
                    commits: 1,
                  }),
                })
              )
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const lines = yield* TestConsole.logLines;
        expect(A.join(A.map(lines, String), "\n")).toContain(
          `carries the receipt of ${receiptHead}: it replays ${receiptHead}'s 1 commits onto synchronized-base with identical patches`
        );
      })
    );
    it.effect("uses rewrite wording when the selected receipt refuses", () =>
      Effect.gen(function* () {
        const refused = yield* runYeetReadyGate(context, {
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          rewriteCarry: (_context, _pr, head) =>
            Effect.succeedSome(
              FinalCheckRefreshRefused.make({
                receiptHead: "rewrite-receipt",
                finalHead: head,
                reason: "ancestor-receipt-not-passing",
                ownChanges: [],
                detail: "the selected receipt failed",
              })
            ),
          read: () => Effect.succeed(prView()),
        }).pipe(Effect.flip);
        expect(refused.message).toContain(
          "the receipt of rewrite-receipt does not carry across the GitHub rewrite: the selected receipt failed"
        );
      })
    );
    it.effect("flips a head with no receipt when the refresh rule carries an ancestor receipt", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const receiptHead = Str.repeat(40)("r");
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: (_context, head) =>
            Effect.map(passingFinalCheck(_context, receiptHead), (receipt) =>
              O.map(receipt, (found) =>
                FinalCheckRefreshPass.make({
                  receipt: found,
                  finalHead: head,
                  ownChanges: [
                    FinalCheckRefreshOwnChange.make({
                      path: "standards/fallow.boundaries.generated.jsonc",
                      allowance: O.some("standards-inventory"),
                    }),
                    FinalCheckRefreshOwnChange.make({ path: "unknown.txt", allowance: O.none() }),
                  ],
                })
              )
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const logLines9 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines9, String), "\n");
        expect(printed).toContain(`carries the receipt of ancestor ${receiptHead}`);
        expect(printed).toContain("standards/fallow.boundaries.generated.jsonc (standards-inventory)");
        expect(printed).toContain("unknown.txt (not allowed)");
        expect(printed).toContain(`final <sha40> #42 receipt ${receiptHead}`);
        const got10 = yield* Ref.get(calls);
        expect(got10).toEqual([["ready", "42"]]);
      })
    );

    it.effect("renders an ancestor receipt without own changes and without a skipped-gate reason", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const receiptHead = Str.repeat(40)("r");
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: (_context, head) =>
            Effect.map(passingFinalCheck(_context, receiptHead), (receipt) =>
              O.map(receipt, (found) =>
                FinalCheckRefreshPass.make({
                  receipt: FinalCheckReceipt.make({
                    ...found,
                    steps: [
                      FinalCheckStepResult.make({
                        gate: "coverage",
                        label: "final-check:coverage",
                        hostedContext: "Heavy / Coverage Regression",
                        command: "(skipped)",
                        status: "skipped",
                        durationMs: 0,
                      }),
                    ],
                  }),
                  finalHead: head,
                  ownChanges: [],
                })
              )
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const logLines11 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines11, String), "\n");
        expect(printed).toContain("own changes since the receipt: none");
        expect(printed).toContain("coverage (no reason)");
        const got12 = yield* Ref.get(calls);
        expect(got12).toEqual([["ready", "42"]]);
      })
    );

    // Worker-profile final-check (compute-profile-gate-routing P1): a gate the
    // receipt deferred with reason compute-profile=worker is accepted only on
    // a green hosted run of its mapped context.
    const deferredCheckReceipt = (reason: string) => (_context: RepoRunContext, head: string) =>
      Effect.map(
        passingFinalCheck(_context, head),
        O.map((receipt) =>
          FinalCheckReceipt.make({
            ...receipt,
            steps: [
              FinalCheckStepResult.make({
                gate: "check",
                label: "final-check:check",
                hostedContext: "Heavy / Check",
                command: "(skipped)",
                status: "skipped",
                durationMs: 0,
                reason,
              }),
            ],
          })
        )
      );
    const hostedCheck =
      (conclusion: string | null, status = "completed") =>
      () =>
        Effect.succeed([
          MergeGateCheckRun.make({ id: 1, name: "Heavy / Check", status: "completed", conclusion: "failure" }),
          MergeGateCheckRun.make({ id: 2, name: "Heavy / Check", status, conclusion }),
        ]);
    const runDeferred = (
      calls: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>,
      reason: string,
      hostedChecks: ReturnType<typeof hostedCheck>
    ) =>
      runYeetReadyGate(context, {
        rewriteCarry: () => Effect.succeedNone,
        finalCheck: deferredCheckReceipt(reason),
        hostedChecks,
        squashCommitlint: passingSquashCommitlint,
        recordInherited: () => Effect.void,
        read: () => Effect.succeed(prView()),
        markReady: recordingMarkReady(calls),
        requestReview: stubReviewerRequest,
        findMonitor: () => Effect.succeedNone,
      });

    it.effect("accepts hosted green for a gate the worker profile deferred and names it", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runDeferred(calls, "compute-profile=worker", hostedCheck("success"));
        expect(decision._tag).toBe("flip");
        const lines = yield* TestConsole.logLines;
        const printed = A.join(A.map(lines, String), "\n");
        expect(printed).toContain("hosted green stands in for check");
        expect(printed).toContain("hosted-green check");
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([["ready", "42"]]);
      })
    );

    it.effect("refuses while the deferred gate's hosted run is pending", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const refused = yield* runDeferred(calls, "compute-profile=worker", hostedCheck(null, "in_progress")).pipe(
          Effect.flip
        );
        expect(refused).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(refused.message).toContain("wait for hosted Heavy / Check (worker profile defers check)");
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([]);
      })
    );

    it.effect("refuses naming the red when the deferred gate's hosted run failed", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const refused = yield* runDeferred(calls, "compute-profile=worker", hostedCheck("failure")).pipe(Effect.flip);
        expect(refused).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(refused.message).toContain("hosted Heavy / Check is red (failure)");
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([]);
      })
    );

    it.effect("names an operator skip for the PR body and never reads hosted checks", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runDeferred(calls, "admission waited 10 minutes", () =>
          Effect.die("hosted checks must not be read for an operator skip")
        );
        expect(decision._tag).toBe("flip");
        const lines = yield* TestConsole.logLines;
        const printed = A.join(A.map(lines, String), "\n");
        expect(printed).toContain("check (admission waited 10 minutes); name them in the PR body");
      })
    );

    const runDeferredDefaultReader = (calls: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>) =>
      runYeetReadyGate(context, {
        rewriteCarry: () => Effect.succeedNone,
        finalCheck: deferredCheckReceipt("compute-profile=worker"),
        squashCommitlint: passingSquashCommitlint,
        recordInherited: () => Effect.void,
        read: () => Effect.succeed(prView()),
        markReady: recordingMarkReady(calls),
        requestReview: stubReviewerRequest,
        findMonitor: () => Effect.succeedNone,
      });

    it.effect("reads the deferred gate's hosted runs through the default REST reader", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const github = recordedGithub((call) =>
          Str.endsWith("/check-runs")(call.path)
            ? {
                body: {
                  total_count: 1,
                  check_runs: [{ id: 9, name: "Heavy / Check", status: "completed", conclusion: "success" }],
                },
              }
            : undefined
        );
        const decision = yield* github.provide(runDeferredDefaultReader(calls));
        expect(decision._tag).toBe("flip");
        expect(A.some(github.calls, (call) => Str.endsWith("/check-runs")(call.path))).toBe(true);
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([["ready", "42"]]);
      })
    );

    it.effect("refuses on final-check when the deferred gate's hosted runs cannot be read", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const github = recordedGithub(() => ({ status: 500, body: { message: "boom" } }));
        const refused = yield* github.provide(runDeferredDefaultReader(calls)).pipe(Effect.flip);
        expect(refused).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(refused.message).toContain("check runs could not be read");
        const flips = yield* Ref.get(calls);
        expect(flips).toEqual([]);
      })
    );

    it.effect("refuses on final-check when the refresh rule refuses and never calls gh", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const receiptHead = Str.repeat(40)("r");
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: (_context, head) =>
            Effect.succeedSome(
              FinalCheckRefreshRefused.make({
                receiptHead,
                finalHead: head,
                reason: "own-change-outside-allowlist",
                ownChanges: [FinalCheckRefreshOwnChange.make({ path: "src/index.ts", allowance: O.none() })],
                detail: "the lane changed 1 file(s) outside the refresh allowlist after the receipt: src/index.ts",
              })
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(error.message).toContain(`no final-check receipt for head ${headSha}`);
        expect(error.message).toContain(
          `the nearest ancestor receipt, on ${Str.slice(0, 12)(receiptHead)}, does not carry`
        );
        expect(error.message).toContain("src/index.ts");
        const got13 = yield* Ref.get(calls);
        expect(got13).toEqual([]);
      })
    );

    it.effect("refuses with the refresh detail alone when a receipt is malformed", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const detail = `the final-check receipt for head ${headSha} exists but does not decode`;
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: (_context, head) =>
            Effect.succeedSome(
              FinalCheckRefreshRefused.make({
                receiptHead: head,
                finalHead: head,
                reason: "malformed-receipt",
                ownChanges: [],
                detail,
              })
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(error.message).toContain(detail);
        expect(error.message).not.toContain("nearest ancestor receipt, on");
        const got14 = yield* Ref.get(calls);
        expect(got14).toEqual([]);
      })
    );

    it.effect("never consults the refresh rule when the head has a failing receipt of its own", () =>
      Effect.gen(function* () {
        const consulted = yield* Ref.make(false);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: (_context, head) =>
            Effect.map(
              passingFinalCheck(_context, head),
              O.map((receipt) => FinalCheckReceipt.make({ ...receipt, verdict: "fail" }))
            ),
          refresh: () => Ref.set(consulted, true).pipe(Effect.as(O.none())),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: () => Effect.void,
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        const got15 = yield* Ref.get(consulted);
        expect(got15).toBe(false);
      })
    );

    it.effect("names the gates a passing final-check receipt skipped before the flip", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: (_context, head) =>
            Effect.map(
              passingFinalCheck(_context, head),
              O.map((receipt) =>
                FinalCheckReceipt.make({
                  ...receipt,
                  steps: [
                    FinalCheckStepResult.make({
                      gate: "coverage",
                      label: "final-check:coverage",
                      hostedContext: "Heavy / Coverage Regression",
                      command: "(skipped)",
                      status: "skipped",
                      durationMs: 0,
                      reason: "admission waited 10 minutes",
                    }),
                    FinalCheckStepResult.make({
                      gate: "fallow",
                      label: "final-check:fallow",
                      hostedContext: "Fallow Advisory Envelopes",
                      command: "(skipped)",
                      status: "skipped",
                      durationMs: 0,
                    }),
                  ],
                })
              )
            ),
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const logLines16 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines16, String), "\n");
        expect(printed).toContain(
          "pass with 2 skipped gate(s): coverage (admission waited 10 minutes); fallow (no reason)"
        );
        const got17 = yield* Ref.get(calls);
        expect(got17).toEqual([["ready", "42"]]);
      })
    );

    it.effect("names the current head and the red check when a required check is failing", () =>
      Effect.gen(function* () {
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () =>
            Effect.succeed(
              prView({
                failingRequiredCheckCount: 1,
                checks: [YeetWatchCheck.make({ name: "Lint", outcome: "fail", required: true })],
              })
            ),
          markReady: () => Effect.die("the flip must not run"),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "no-required-red" });
        expect(error.message).toContain(`1 required check(s) are failing on head ${headSha} (Lint)`);
      })
    );

    it.effect("flips with hosted heavy checks still pending and says the review window starts", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ pendingOptionalCheckCount: 9, pendingRequiredCheckCount: 1 })),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got18 = yield* Ref.get(calls);
        expect(got18).toEqual([["ready", "42"]]);
        const logLines19 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines19, String), "\n");
        expect(printed).toContain("the review window starts now");
        expect(printed).toContain("do not merge in this step");
      })
    );

    it.effect("warns with the offending line when the squash message would fail commitlint, and still flips", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          recordInherited: () => Effect.void,
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: failingSquashCommitlint,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got20 = yield* Ref.get(calls);
        expect(got20).toEqual([["ready", "42"]]);
        const logLines21 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines21, String), "\n");
        expect(printed).toContain(
          "[yeet] warning: the squash commit message GitHub will write for #42 fails commitlint: footer-max-line-length at line 3 (102 chars)"
        );
        expect(printed).toContain(`"${longBullet}"`);
        expect(printed).toContain("The merge gate holds on squash-commitlint");
        // The advisory precedes the flip in the log (TestConsole accumulates across this block, so compare the last run).
        expect(O.getOrElse(constant(-1))(Str.lastIndexOf("squash commit message")(printed))).toBeLessThan(
          O.getOrElse(constant(-1))(Str.lastIndexOf("flipped from draft")(printed))
        );
      })
    );

    it.effect("prints a passing squash-commitlint line and loses only the advice when the read fails", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ isDraft: false })),
          markReady: () => Effect.die("the flip must not run"),
        });
        yield* runYeetReadyGate(context, {
          recordInherited: () => Effect.void,
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: () => Effect.fail(YeetCommandError.make({ message: "gh api pulls failed", exitCode: 1 })),
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        const got22 = yield* Ref.get(calls);
        expect(got22).toEqual([["ready", "42"]]);
        const logLines23 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines23, String), "\n");
        expect(printed).toContain("[yeet] squash-commitlint #42: pass");
        expect(printed).toContain("[yeet] warning: squash-commitlint check skipped for #42");
      })
    );

    it.effect("reads a non-draft pull request with an open thread as already ready, never as a pending flip", () =>
      Effect.gen(function* () {
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ isDraft: false, unresolvedReviewThreadCount: 1 })),
          markReady: () => Effect.die("the flip must not run"),
        });
        expect(decision._tag).toBe("already-ready");
      })
    );

    it.effect("refuses a closed or merged non-draft pull request on pr-open instead of calling it ready", () =>
      Effect.gen(function* () {
        for (const state of ["CLOSED", "MERGED"] as const) {
          const error = yield* runYeetReadyGate(context, {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            read: () => Effect.succeed(prView({ isDraft: false, state })),
            markReady: () => Effect.die("the flip must not run"),
          }).pipe(Effect.flip);
          expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "pr-open" });
          expect(error.message).toContain(state);
        }
      })
    );

    it.effect("verifies an ancestor receipt for an already-ready main merge without another flip", () =>
      Effect.gen(function* () {
        const receiptHead = Str.repeat(40)("r");
        const consulted = yield* Ref.make<ReadonlyArray<string>>([]);
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: (repoContext, head) =>
            Ref.update(consulted, A.append(head)).pipe(
              Effect.andThen(passingFinalCheck(repoContext, receiptHead)),
              Effect.map(O.map((receipt) => FinalCheckRefreshPass.make({ receipt, finalHead: head, ownChanges: [] })))
            ),
          squashCommitlint: passingSquashCommitlint,
          read: () => Effect.succeed(prView({ isDraft: false })),
          markReady: () => Effect.die("an already-ready merge must not flip again"),
          requestReview: (_context, _number, _head, allowPush) => {
            expect(allowPush).toBe(false);
            return stubReviewerRequest();
          },
        });
        expect(decision._tag).toBe("already-ready");
        const heads = yield* Ref.get(consulted);
        expect(heads).toEqual([headSha]);
      })
    );

    it.effect("refuses an already-ready head whose final-check proof is missing", () =>
      Effect.gen(function* () {
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: () => Effect.succeedNone,
          refresh: () => Effect.succeedNone,
          read: () => Effect.succeed(prView({ isDraft: false })),
          markReady: () => Effect.die("the flip must not run"),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
      })
    );

    it.effect("looks up the already-ready proof under the unknown head when the read carries no head sha", () =>
      Effect.gen(function* () {
        const consulted = yield* Ref.make<ReadonlyArray<string>>([]);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: (_repoContext, head) => Ref.update(consulted, A.append(head)).pipe(Effect.as(O.none())),
          refresh: () => Effect.succeedNone,
          read: () => Effect.succeed(prView({ isDraft: false, headSha: O.none() })),
          markReady: () => Effect.die("the flip must not run"),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(error.message).toContain("no final-check receipt for head unknown");
        const heads = yield* Ref.get(consulted);
        expect(heads).toEqual(["unknown"]);
      })
    );

    it.effect("does not call gh for a pull request that is already ready", () =>
      Effect.gen(function* () {
        const decision = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ isDraft: false })),
          markReady: () => Effect.die("the flip must not run"),
        });
        expect(decision._tag).toBe("already-ready");
      })
    );

    const recordingRecord =
      (calls: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>, fails = false) =>
      (prNumber: number, entries: ReadonlyArray<YeetReadyInheritedRed>) =>
        Ref.update(calls, (all) => [...all, ["record", `${prNumber}`, ...A.map(entries, (entry) => entry.check)]]).pipe(
          Effect.andThen(
            fails ? Effect.fail(YeetCommandError.make({ message: "could not record: 403", exitCode: 1 })) : Effect.void
          )
        );

    it.effect("records the inherited reds before the flip, after the confirmation re-read", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const reads = yield* Ref.make(0);
        const decision = yield* runYeetReadyGate(
          context,
          {
            read: () => Ref.update(reads, (n) => n + 1).pipe(Effect.as(redRead([lint]))),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: recordingRecord(calls),
            markReady: recordingMarkReady(calls),
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedNone,
          },
          [lintInherited, knipInherited]
        );
        expect(decision._tag).toBe("flip");
        // The confirmation decided with the same --inherited list, or it would have refused on Lint.
        const got24 = yield* Ref.get(reads);
        expect(got24).toBe(3);
        const got25 = yield* Ref.get(calls);
        expect(got25).toEqual([
          ["record", "42", "Lint"],
          ["ready", "42"],
        ]);
        const logLines26 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines26, String), "\n");
        expect(printed).toContain(
          "[yeet] note: --inherited Knip is not a failing required check on this head; ignored (optional reds never hold the flip)"
        );
        expect(printed).toContain("[yeet] recorded 1 inherited red(s) in the PR body");
      })
    );

    it.effect("refuses the flip when the inherited reds cannot be recorded", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* runYeetReadyGate(
          context,
          {
            read: () => Effect.succeed(redRead([lint])),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: recordingRecord(calls, true),
            markReady: () => Effect.die("the flip must not run"),
          },
          [lintInherited]
        ).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetCommandError" });
        expect(error.message).toContain("could not record: 403");
        const got27 = yield* Ref.get(calls);
        expect(got27).toEqual([["record", "42", "Lint"]]);
      })
    );

    it.effect("reconciles an empty attribution list before flipping", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        yield* runYeetReadyGate(
          context,
          {
            read: () => Effect.succeed(prView()),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: recordingRecord(calls),
            markReady: recordingMarkReady(calls),
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedNone,
          },
          [lintInherited]
        );
        const got28 = yield* Ref.get(calls);
        expect(got28).toEqual([
          ["record", "42"],
          ["ready", "42"],
        ]);
      })
    );

    it.effect("fails with a command error when the ready flip fails", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: recordingMarkReady(calls, true),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetCommandError", command: "bun run beep yeet gh pr ready 42" });
        expect(error.message).toContain("not permitted");
      })
    );
  }
);

// One scripted completed run: `output` on stdout, exiting `exitCode`.
const encodeJsonText = S.encodeUnknownResult(S.fromJsonString(S.Unknown));
const reply = (output: string, exitCode = 0) => ({ stdout: output, exit: exitCode });
const mockSpawner = ScriptedSpawner.make((command) => reply("[]", command === "gh" ? 1 : 0));
const readyPlatform = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(MemoryFileSystem.layer, Path.layer, BunCrypto.layer, mockSpawner.layer)
);
it.layer(readyPlatform, { timeout: "10 seconds" })("ready gate runtime boundaries", (it) => {
  it.effect("uses the real ancestor lookup when the head receipt is missing and refuses an empty store", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make<ReadonlyArray<number>>([]);
      const error = yield* runYeetReadyGate(context, {
        read: () => Effect.succeed(prView()),
        markReady: (prNumber) => Ref.update(calls, (all) => A.append(all, prNumber)),
      }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
      expect(error.message).toContain(`no final-check receipt for head ${headSha}`);
      const got29 = yield* Ref.get(calls);
      expect(got29).toEqual([]);
    })
  );

  // The fallback script on its own, so a test can override one route and defer the rest to it.
  const fallbackScript =
    (lookup: string, lookupExit = 0, comments = "[]", restStatus = "OPEN"): SpawnScript =>
    (command, args) => {
      const route = A.join(A.take(args, 2), " ");
      if (command === "git") {
        return reply("git@github.com:beep/beep.git");
      }
      if (route === "pr view" || route === "api graphql") {
        return reply("GraphQL: API rate limit exceeded", 1);
      }
      // The kit's REST branch lookup (`GithubRest.openPullRequestForBranch`, W6).
      if (Str.includes("pulls?per_page=100&head=")(route)) return reply(lookup, lookupExit);
      if (Str.includes("/comments?")(route)) return reply(comments);
      if (Str.endsWith("/pulls/42")(route)) {
        return reply(
          `{"headRefOid":"abc1234def","id":"PR_ready","isDraft":true,"labels":[],"mergeable":"MERGEABLE","mergeStateStatus":"DRAFT","number":42,"reviewDecision":null,"state":"${restStatus}","url":"https://github.com/beep/beep/pull/42"}`
        );
      }
      return reply("[]");
    };
  const fallbackRunner = (lookup: string, lookupExit = 0, comments = "[]", restStatus = "OPEN") =>
    ScriptedSpawner.make(fallbackScript(lookup, lookupExit, comments, restStatus));
  const restFound = Result.getOrThrow(
    encodeJsonText([restPullRequest({ number: 42, head: { ref: "feature/ready-gate", sha: "abc1234def" } })])
  );

  const threadComment = (login: string) => ({
    id: `PRRC_${login}`,
    databaseId: 7,
    author: { __typename: "User", login },
    body: "Merge hold: review running",
    path: "src/a.ts",
    line: 3,
    originalLine: 3,
    createdAt: "2026-12-24T11:28:54Z",
    url: "https://github.com/beep/beep/pull/42#discussion_r7",
  });
  const liveThreadScript = (logins: A.NonEmptyReadonlyArray<string>): SpawnScript => {
    const comments = A.map(logins, threadComment);
    const threads = Result.getOrThrow(
      encodeJsonText({
        data: {
          node: {
            author: { login: "octocat" },
            reviewThreads: {
              nodes: [
                {
                  id: "PRRT_hold",
                  isResolved: false,
                  isOutdated: false,
                  isCollapsed: false,
                  path: "src/a.ts",
                  line: 3,
                  startLine: null,
                  diffSide: "RIGHT",
                  resolvedBy: null,
                  comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: comments },
                  latest: { nodes: [A.lastNonEmpty(comments)] },
                },
              ],
              pageInfo: { endCursor: null, hasNextPage: false },
            },
          },
        },
      })
    );
    const pullRequest = Result.getOrThrow(
      encodeJsonText({
        headRefOid: headSha,
        id: "PR_ready",
        isDraft: true,
        labels: [],
        mergeable: "MERGEABLE",
        mergeStateStatus: "DRAFT",
        number: 42,
        reviewDecision: null,
        state: "OPEN",
        url: "https://github.com/beep/beep/pull/42",
      })
    );
    const deferred = fallbackScript(restFound);
    return (command, args) => {
      const route = A.join(A.take(args, 2), " ");
      if (command === "gh" && route === "pr view") return reply(pullRequest);
      if (command === "gh" && route === "api graphql") return reply(threads);
      return deferred(command, args);
    };
  };
  const readyAgainst = Effect.fnUntraced(function* (logins: A.NonEmptyReadonlyArray<string>) {
    const flips = yield* Ref.make<ReadonlyArray<number>>([]);
    const exit = yield* runYeetReadyGate(context, {
      rewriteCarry: () => Effect.succeedNone,
      finalCheck: passingFinalCheck,
      squashCommitlint: passingSquashCommitlint,
      recordInherited: () => Effect.void,
      requestReview: stubReviewerRequest,
      admitHeavy: () => Effect.void,
      findMonitor: () => Effect.succeedNone,
      markReady: (prNumber) => Ref.update(flips, (all) => A.append(all, prNumber)),
    }).pipe(
      provideLegacyGh,
      Effect.provideServiceEffect(Git, Git.make),
      provideSpawner(ScriptedSpawner.make(liveThreadScript(logins))),
      Effect.result
    );
    const flipped = yield* Ref.get(flips);
    const warned = yield* TestConsole.warnLines;
    return { exit, flipped, warned: A.join(A.map(warned, String), "\n") };
  });

  it.effect("flips when the live read finds a thread only the author has commented on", () =>
    Effect.gen(function* () {
      const { flipped, warned } = yield* readyAgainst(["octocat"]);
      expect(flipped).toEqual([42]);
      expect(warned).toContain("1 open review thread(s) have comments only from the pull request's author");
    })
  );

  it.effect("refuses when the live read finds a reviewer's reply on that thread", () =>
    Effect.gen(function* () {
      const { exit, flipped } = yield* readyAgainst(["octocat", "reviewer"]);
      expect(flipped).toEqual([]);
      assertTrue(Result.isFailure(exit));
      expect(exit.failure).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "threads-resolved" });
    })
  );

  it.effect("recovers the ready read through REST while GraphQL is rate limited", () =>
    Effect.gen(function* () {
      const snapshot = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner(restFound))
      );
      expect(snapshot.remote.available).toBe(true);
      assertNone(snapshot.remote.readFailure);
      expect(snapshot.remote.unresolvedReviewThreadCount).toBe(0);
      expect(
        decideYeetReadyGate(
          YeetReadyPullRequestRead.make({
            remote: snapshot.remote,
            mergeReady: snapshot.mergeReady,
          })
        )
      ).toMatchObject({ _tag: "flip", prNumber: 42 });
    })
  );

  it.effect("keeps an unread REST review decision unknown and blocks merge readiness", () =>
    Effect.gen(function* () {
      const snapshot = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner(restFound))
      );
      expect(snapshot.remote.available).toBe(true);
      expect(snapshot.remote.reviewDecision).toBe("UNKNOWN");
      const mergeReady = snapshot.mergeReady;
      assertSome(
        O.map(mergeReady, (value) => value.criteria.reviewDecisionAcceptable),
        false
      );
      assertSome(
        O.map(mergeReady, (value) => value.ready),
        false
      );
    })
  );

  it.effect("reports absence only after REST successfully confirms no branch PR", () =>
    Effect.gen(function* () {
      const snapshot = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner("[]"))
      );
      expect(snapshot.remote.available).toBe(false);
      assertNone(snapshot.remote.readFailure);
      expect(
        decideYeetReadyGate(
          YeetReadyPullRequestRead.make({
            remote: snapshot.remote,
            mergeReady: snapshot.mergeReady,
          })
        )
      ).toMatchObject({
        _tag: "blocked",
        blocker: "pr-open",
        detail: "no open pull request was found for this branch",
      });
    })
  );

  it.effect("retains the read failure when the REST lookup fails too", () =>
    Effect.gen(function* () {
      const snapshot = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner("REST unavailable", 1))
      );
      expect(snapshot.remote.available).toBe(false);
      assertTrue(snapshot.remote.readFailure.pipe(O.isSome));
      expect(snapshot.remote.detail).toContain("REST unavailable");
      const decision = decideYeetReadyGate(
        YeetReadyPullRequestRead.make({
          remote: snapshot.remote,
          mergeReady: snapshot.mergeReady,
        })
      );
      expect(decision).toMatchObject({ _tag: "blocked", blocker: "pr-open" });
      if (decision._tag === "blocked")
        expect(decision.detail).toContain(
          "could not read the pull request: gh pr view failed: GraphQL: API rate limit exceeded"
        );
    })
  );

  it.effect("blocks when the recovered PR has closed since the branch lookup", () =>
    Effect.gen(function* () {
      const snapshot = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner(restFound, 0, "[]", "CLOSED"))
      );
      expect(
        decideYeetReadyGate(
          YeetReadyPullRequestRead.make({
            remote: snapshot.remote,
            mergeReady: snapshot.mergeReady,
          })
        )
      ).toMatchObject({ _tag: "blocked", blocker: "pr-open", detail: "pull request #42 is CLOSED" });
    })
  );

  it.effect("refuses to treat existing review comments as resolved threads", () =>
    Effect.gen(function* () {
      const failure = yield* collectYeetStatus(context, true).pipe(
        provideLegacyGh,
        Effect.provideServiceEffect(Git, Git.make),
        provideSpawner(fallbackRunner(restFound, 0, "[{}]")),
        Effect.flip
      );
      expect(failure.message).toContain("thread resolution is unknown");
    })
  );

  it.effect("degrades remote status when REST status cannot be read", () =>
    Effect.gen(function* () {
      for (const [output, exitCode, detail] of [
        ["REST status unavailable", 1, "Failed to read PR status through GitHub REST."],
        ["invalid status JSON", 0, "Failed to decode GitHub REST PR status."],
      ] as const) {
        const base = fallbackScript(restFound);
        const runner = ScriptedSpawner.make((command, args) => {
          const route = args[1] ?? "";
          return command === "gh" && Str.includes("/pulls/42")(route) ? reply(output, exitCode) : base(command, args);
        });
        const snapshot = yield* collectYeetStatus(context, true).pipe(
          provideLegacyGh,
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(runner)
        );
        expect(snapshot.remote.available).toBe(false);
        assertTrue(snapshot.remote.readFailure.pipe(O.isSome));
        expect(snapshot.remote.detail).toBe(
          `gh pr view failed: GraphQL: API rate limit exceeded; REST fallback: ${detail}`
        );
      }
    })
  );

  it.effect("fails when REST review comments cannot be read", () =>
    Effect.gen(function* () {
      for (const [output, exitCode, detail] of [
        ["comments unavailable", 1, "Could not read REST review comments."],
        ["invalid comments JSON", 0, "Could not decode REST review comments."],
      ] as const) {
        const base = fallbackScript(restFound);
        const runner = ScriptedSpawner.make((command, args) => {
          const route = args[1] ?? "";
          return command === "gh" && Str.includes("/comments?")(route) ? reply(output, exitCode) : base(command, args);
        });
        const failure = yield* collectYeetStatus(context, true).pipe(
          provideLegacyGh,
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(runner),
          Effect.flip
        );
        expect(failure.message).toContain(`REST fallback: ${detail}`);
      }
    })
  );

  it.effect("recovers truncated and unstartable primary reads and tolerates unavailable workflow runs", () =>
    Effect.gen(function* () {
      const spawnFailure = PlatformError.badArgument({ module: "ChildProcess", method: "spawn" });
      for (const [failedRoute, response] of [
        ["pr view", reply(Str.repeat(512 * 1024 + 1)("x"))],
        ["pr view", spawnFailure],
        ["run list", spawnFailure],
      ] as const) {
        const base = fallbackScript(restFound);
        const runner = ScriptedSpawner.make((command, args) => {
          const route = A.join(A.take(args, 2), " ");
          if (command === "gh" && route === failedRoute) return response;
          return base(command, args);
        });
        const snapshot = yield* collectYeetStatus(context, true).pipe(
          provideLegacyGh,
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(runner)
        );
        expect(snapshot.remote.available).toBe(true);
        expect(snapshot.remote.reviewDecision).toBe("UNKNOWN");
        assertNone(snapshot.remote.readFailure);
      }
    })
  );

  it.effect("treats failed artifact existence probes as unreadable local evidence", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const snapshot = yield* collectYeetStatus(context, false).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fs,
          exists: () => Effect.fail(PlatformError.badArgument({ module: "FileSystem", method: "exists" })),
        })
      );
      expect(snapshot.verdict.state).toBe("unreadable");
      expect(snapshot.verdict.detail).toBe("verdict artifact could not be read");
      expect(snapshot.closeout.state).toBe("unreadable");
      expect(snapshot.closeout.detail).toBe("closeout artifact could not be read");
    })
  );

  it.effect("confirms and flips through the default remote reader", () =>
    Effect.gen(function* () {
      const runner = ScriptedSpawner.make((command, args) => {
        const route = A.join(A.take(args, 2), " ");
        const answers: Readonly<Record<string, string>> = {
          "pr view":
            '{"headRefOid":"abc1234def","id":"PR_ready","isDraft":true,"labels":[],"mergeable":"MERGEABLE","mergeStateStatus":"DRAFT","number":42,"reviewDecision":null,"state":"OPEN","url":"https://github.com/beep/beep/pull/42"}',
          "pr checks":
            '[{"bucket":"pass","completedAt":"2026-10-01T00:00:00Z","link":"","name":"Check","startedAt":"2026-10-01T00:00:00Z","state":"SUCCESS","workflow":"Check"}]',
          "api graphql":
            '{"data":{"node":{"author":{"login":"author"},"reviewThreads":{"nodes":[],"pageInfo":{"endCursor":null,"hasNextPage":false}}}}}',
          "run list": "[]",
        };
        return reply(command === "gh" ? (answers[route] ?? "") : "");
      });
      expect(
        (yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          markReady: () => Effect.void,
        }).pipe(provideLegacyGh, Effect.provideServiceEffect(Git, Git.make), provideSpawner(runner)))._tag
      ).toBe("flip");
    })
  );
  it.effect("reads remote status through the default reader", () =>
    Effect.gen(function* () {
      expect((yield* runYeetReadyGate(context).pipe(Effect.flip))._tag).toBe("YeetReadyGateRefused");
    })
  );
  it.effect("hydrates the command context before its default remote read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(`${process.cwd()}/.git`, { recursive: true });
      const error = yield* runYeetReady(
        YeetReadyOptions.make({ base: "origin/main", head: "HEAD", packetDir: ".beep/yeet", inherited: [] })
      ).pipe(Effect.flip);
      expect(error._tag).toBe("YeetReadyGateRefused");
    })
  );
  it.effect("refuses a malformed --inherited before reading anything", () =>
    Effect.gen(function* () {
      const counting = ScriptedSpawner.make(() => reply("", 1));
      const error = yield* runYeetReady(
        YeetReadyOptions.make({ base: "origin/main", head: "HEAD", packetDir: ".beep/yeet", inherited: ["Lint"] })
      ).pipe(Effect.flip, Effect.provideServiceEffect(Git, Git.make), provideSpawner(counting));
      expect(error).toMatchObject({ _tag: "YeetCommandError" });
      expect(error.message).toContain('--inherited needs "<check name>=<attribution>"; got "Lint".');
      expect(counting.spawns).toHaveLength(0);
    })
  );
  it.effect("loses only the hint when the monitor registry is unreadable", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const failingFs = FileSystem.FileSystem.of({
        ...fs,
        exists: Effect.fn("ReadyTest.exists")(() =>
          Effect.fail(PlatformError.systemError({ _tag: "PermissionDenied", module: "ReadyTest", method: "exists" }))
        ),
      });
      expect(
        (yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: () => Effect.void,
        }).pipe(Effect.provideService(FileSystem.FileSystem, failingFs)))._tag
      ).toBe("flip");
    })
  );
  it.effect("reads an empty monitor registry after the flip", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory("/repo/.beep/yeet/jobs", { recursive: true });
      yield* fs.remove("/repo/.beep/yeet/jobs/.guard", { recursive: true, force: true });
      yield* fs.writeFileString("/repo/.beep/yeet/jobs/.guard", "");
      expect(
        (yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView()),
          markReady: () => Effect.void,
        }))._tag
      ).toBe("flip");
    })
  );
});
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "10 seconds" })(
  "ready confirmation races",
  (it) => {
    it.effect("rewrites a recorded section to None on a no-red rerun after a post-record refusal", () =>
      Effect.gen(function* () {
        const body = yield* Ref.make("Summary");
        const green = yield* Ref.make(false);
        const flips = yield* Ref.make(0);
        const currentHead = yield* Ref.make(headSha);
        const dependencies = {
          read: Effect.fnUntraced(function* () {
            const sha = yield* Ref.get(currentHead);
            return (yield* Ref.get(green)) ? prView({ headSha: O.some(sha) }) : redRead([lint]);
          }),
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: (_pr: number, entries: ReadonlyArray<YeetReadyInheritedRed>, sha: string) =>
            Ref.update(body, (source) => O.getOrThrow(spliceYeetInheritedRedsSection(source, entries, sha))).pipe(
              Effect.andThen(Ref.set(green, true))
            ),
          markReady: () => Ref.update(flips, (n) => n + 1),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        };
        const error = yield* runYeetReadyGate(context, dependencies, [lintInherited]).pipe(Effect.flip);
        expect(error.message).toContain("changed while recording inherited reds");
        const got30 = yield* Ref.get(body);
        expect(got30).toContain("- `Lint`:");
        const got31 = yield* Ref.get(flips);
        expect(got31).toBe(0);
        yield* Ref.set(currentHead, "fedcba9876");
        expect((yield* runYeetReadyGate(context, dependencies))._tag).toBe("flip");
        const got32 = yield* Ref.get(body);
        expect(got32).toContain("None: no required check is red on this head.");
        const got33 = yield* Ref.get(body);
        expect(got33).toContain("Inherited reds (S11) at fedcba9876");
        const got34 = yield* Ref.get(body);
        expect(got34).not.toContain("- `Lint`:");
        const got35 = yield* Ref.get(body);
        expect(got35).toContain("Summary");
        const got36 = yield* Ref.get(flips);
        expect(got36).toBe(1);
      })
    );

    it.effect("rewrites inherited reds after a draft-ready-draft-ready cycle", () =>
      Effect.gen(function* () {
        const body = yield* Ref.make("Summary");
        const draft = yield* Ref.make(true);
        const green = yield* Ref.make(false);
        const sha = yield* Ref.make(headSha);
        const dependencies = {
          read: Effect.fnUntraced(function* () {
            const isDraft = yield* Ref.get(draft);
            const current = yield* Ref.get(sha);
            return (yield* Ref.get(green))
              ? prView({ isDraft, headSha: O.some(current) })
              : prView({ checks: [lint], failingRequiredCheckCount: 1, isDraft, headSha: O.some(current) });
          }),
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: (_pr: number, entries: ReadonlyArray<YeetReadyInheritedRed>, head: string) =>
            Ref.update(body, (source) => O.getOrThrow(spliceYeetInheritedRedsSection(source, entries, head))),
          markReady: () => Ref.set(draft, false),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        };
        expect((yield* runYeetReadyGate(context, dependencies, [lintInherited]))._tag).toBe("flip");
        const got37 = yield* Ref.get(body);
        expect(got37).toContain("- `Lint`:");
        expect((yield* runYeetReadyGate(context, dependencies))._tag).toBe("already-ready");
        yield* Ref.set(draft, true);
        yield* Ref.set(green, true);
        yield* Ref.set(sha, "fedcba9876");
        expect((yield* runYeetReadyGate(context, dependencies))._tag).toBe("flip");
        const got38 = yield* Ref.get(body);
        expect(got38).toContain("Inherited reds (S11) at fedcba9876");
        const got39 = yield* Ref.get(body);
        expect(got39).toContain("None: no required check is red on this head.");
        const got40 = yield* Ref.get(body);
        expect(got40).not.toContain("- `Lint`:");
      })
    );

    it.effect("refuses a head change during the inherited-red body write", () =>
      Effect.gen(function* () {
        const reads = yield* Ref.make(0);
        const error = yield* runYeetReadyGate(
          context,
          {
            read: () =>
              Ref.getAndUpdate(reads, (n) => n + 1).pipe(
                Effect.map((n) => (n < 2 ? redRead([lint]) : prView({ headSha: O.some(Str.repeat(40)("b")) })))
              ),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            markReady: () => Effect.die("a moved head must not flip"),
          },
          [lintInherited]
        ).pipe(Effect.flip);
        expect(error.message).toContain("changed while recording inherited reds");
      })
    );
    it.effect("refuses a new blocker during the inherited-red body write", () =>
      Effect.gen(function* () {
        const reads = yield* Ref.make(0);
        const error = yield* runYeetReadyGate(
          context,
          {
            read: () =>
              Ref.getAndUpdate(reads, (n) => n + 1).pipe(
                Effect.map((n) => (n < 2 ? redRead([lint]) : redRead([lint, knip])))
              ),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            markReady: () => Effect.die("a new red must not flip"),
          },
          [lintInherited]
        ).pipe(Effect.flip);
        expect(error.message).toContain("changed while recording inherited reds");
      })
    );
    it.effect("refuses changed applied attributions after the body write even when the gate passes", () =>
      Effect.gen(function* () {
        const reads = yield* Ref.make(0);
        const error = yield* runYeetReadyGate(
          context,
          {
            read: () =>
              Ref.getAndUpdate(reads, (n) => n + 1).pipe(Effect.map((n) => (n < 2 ? redRead([lint]) : prView()))),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            markReady: () => Effect.die("stale attributions must not flip"),
          },
          [lintInherited]
        ).pipe(Effect.flip);
        expect(error.message).toContain("changed while recording inherited reds");
      })
    );
    it.effect("refuses a new blocker after empty-section cleanup without inherited-red refusal wording", () =>
      Effect.gen(function* () {
        const reads = yield* Ref.make(0);
        const error = yield* runYeetReadyGate(context, {
          read: () =>
            Ref.getAndUpdate(reads, (n) => n + 1).pipe(
              Effect.map((n) => prView({ unresolvedReviewThreadCount: n < 2 ? 0 : 1 }))
            ),
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          markReady: () => Effect.die("a new blocker must still refuse the default flip"),
        }).pipe(Effect.flip);
        expect(error.message).toContain("changed while reconciling the inherited-reds section");
        expect(error.message).not.toContain("changed while recording inherited reds");
        expect(error.message).not.toContain("S11 requires the record");
      })
    );
    it.effect("refuses another flip after an actor already marked the PR ready", () =>
      Effect.gen(function* () {
        const count = yield* Ref.make(0);
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Ref.getAndUpdate(count, (n) => n + 1).pipe(Effect.map((n) => prView({ isDraft: n === 0 }))),
        }).pipe(Effect.flip);
        expect(error.message).toContain("already ready for review");
      })
    );
    it.effect("refuses a flip without a head identity", () =>
      Effect.gen(function* () {
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.none() })),
        }).pipe(Effect.flip);
        expect(error.message).toContain("gate unknown, live unknown");
      })
    );
    it.effect("reads the head's receipt from the checkout by default and refuses when it is absent", () =>
      Effect.gen(function* () {
        const error = yield* runYeetReadyGate(context, {
          read: () => Effect.succeed(prView()),
          markReady: () => Effect.die("the flip must not run without a final-check receipt"),
        }).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "YeetReadyGateRefused", blocker: "final-check" });
        expect(error.message).toContain(`no final-check receipt for head ${headSha}`);
      })
    );
    it.effect("maps an unavailable GitHub token on the default flip to the command error", () =>
      Effect.gen(function* () {
        // Every child process (`gh auth token`) fails, so no request reaches GitHub.
        const refusing = ScriptedSpawner.make(() => reply("", 1));
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          read: () => Effect.succeed(prView()),
        }).pipe(Effect.flip, Effect.provideServiceEffect(Git, Git.make), provideSpawner(refusing));
        expect(error).toMatchObject({ _tag: "YeetCommandError", command: "bun run beep yeet gh pr ready 42" });
        expect(error.message).toContain("could not mark pull request #42 ready for review");
        const logLines41 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines41, String), "\n");
        expect(printed).toContain("[yeet] warning:");
        expect(printed).not.toContain("S11 requires the record");
      })
    );
    it.effect("flips with a warning when the REST body read fails with no applied inherited reds", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const reads = yield* Ref.make(0);
        const rest = {
          pullRequest: () =>
            Ref.update(reads, (n) => n + 1).pipe(
              Effect.andThen(
                Effect.fail(
                  GitHubError.make({ kind: "rateLimited", operation: "pullRequest", reason: "REST body read failed" })
                )
              )
            ),
          updatePullRequest: () => Effect.die("a failed body read must not write"),
        };
        const decision = yield* runYeetReadyGate(context, {
          read: () => Effect.succeed(prView()),
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: (prNumber, entries, head) =>
            recordInheritedRedsWithRest(rest, prNumber, entries, head).pipe(
              Effect.mapError((cause) => YeetCommandError.make({ message: cause.message, exitCode: 1 }))
            ),
          markReady: (prNumber) => Ref.update(calls, A.append(["ready", `${prNumber}`])),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got42 = yield* Ref.get(reads);
        expect(got42).toBe(1);
        const got43 = yield* Ref.get(calls);
        expect(got43).toEqual([["ready", "42"]]);
        const logLines44 = yield* TestConsole.logLines;
        const printed = A.join(A.map(logLines44, String), "\n");
        expect(printed).toContain("[yeet] warning:");
        expect(printed).toContain("REST body read failed");
        expect(printed).not.toContain("S11 requires the record");
      })
    );
    it.effect("flips with a warning when empty inherited-red cleanup fails to write", () =>
      Effect.gen(function* () {
        const calls = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* runYeetReadyGate(context, {
          read: () => Effect.succeed(prView()),
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: (prNumber) =>
            Ref.update(calls, A.append(["record", `${prNumber}`])).pipe(
              Effect.andThen(Effect.fail(YeetCommandError.make({ message: "body write failed", exitCode: 1 })))
            ),
          markReady: (prNumber) => Ref.update(calls, A.append(["ready", `${prNumber}`])),
          requestReview: stubReviewerRequest,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const got45 = yield* Ref.get(calls);
        expect(got45).toEqual([
          ["record", "42"],
          ["ready", "42"],
        ]);
        const logLines46 = yield* TestConsole.logLines;
        expect(A.join(A.map(logLines46, String), "\n")).toContain("[yeet] warning:");
      })
    );
    it.effect("refuses the flip when the default inherited-red recorder cannot acquire its identity", () =>
      Effect.gen(function* () {
        const refusing = ScriptedSpawner.make(() => reply("", 1));
        const error = yield* runYeetReadyGate(
          context,
          {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            read: () => Effect.succeed(redRead([lint])),
            markReady: () => Effect.die("the flip must not run before the record succeeds"),
          },
          [lintInherited]
        ).pipe(Effect.flip, Effect.provideServiceEffect(Git, Git.make), provideSpawner(refusing));
        expect(error).toMatchObject({ _tag: "YeetCommandError", exitCode: 1 });
        expect(error.message).toContain("could not record the inherited reds in the body of #42");
        expect(error.message).toContain("S11 requires the record before the flip");
      })
    );
    it.effect("reports the existing monitor after a successful flip", () =>
      Effect.gen(function* () {
        const record = ProofJobRecord.make({
          jobId: "cc5d6bd3-1111-4aaa-8bbb-000000000001",
          phase: "running",
          submittedAt: "2026-10-05T10:00:00.000Z",
          request: ProofJobRequest.make({
            mode: "monitor",
            argv: ["monitor", "--until-ready"],
            checkout: "/repo",
            branch: context.branch,
            base: "origin/main",
            head: headSha,
            forwardedEnvNames: [],
          }),
          submitter: ProofJobSubmitter.make({ pid: 4242, procStart: O.none(), cwd: "/repo", harness: O.none() }),
          unit: ProofJobUnit.make({
            unitName: "beep-proof-test.service",
            slice: "agent-runs.slice",
            description: "test",
            logPath: "/repo/test.log",
            execStart: ["bun"],
            execStopPost: ["bun"],
            maxRuntimeSeconds: O.none(),
            invocationId: O.none(),
          }),
          runner: O.none(),
          outcome: O.none(),
          systemd: O.none(),
          terminationReason: O.none(),
          cancelRequestedAt: O.none(),
          prNumber: O.some(42),
        });
        expect(
          (yield* runYeetReadyGate(context, {
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            read: () => Effect.succeed(prView()),
            markReady: () => Effect.void,
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedSome(record),
          }))._tag
        ).toBe("flip");
      })
    );
  }
);

describe("ready gate incomplete remote identities", () => {
  it("reports a closed remote whose number is absent", () => {
    const read = prView({ state: "CLOSED" });
    const decision = decideYeetReadyGate(
      YeetReadyPullRequestRead.make({
        ...read,
        remote: YeetStatusRemote.make(Struct.omit(read.remote, ["number"])),
      })
    );
    expect(decision).toMatchObject({ _tag: "blocked", detail: "pull request #? is CLOSED" });
  });
  it("fails closed if a successful verdict lacks a PR number", () => {
    const read = prView();
    expect(
      decideYeetReadyGate(
        YeetReadyPullRequestRead.make({
          ...read,
          remote: YeetStatusRemote.make(Struct.omit(read.remote, ["number"])),
        })
      )._tag
    ).toBe("blocked");
  });
  it("reports an unknown head for checks that cannot be proven green", () => {
    expect(decideYeetReadyGate(prView({ headSha: O.none(), failingRequiredCheckCount: 1 }))).toMatchObject({
      _tag: "blocked",
      detail: expect.stringContaining("on head unknown"),
    });
  });
  it.layer(gitPlatform, { timeout: "10 seconds" })((it) => {
    it.effect("refuses a successful verdict with no head identity before capture", () =>
      Effect.gen(function* () {
        const read = prView();
        const withoutHead = YeetReadyPullRequestRead.make({
          ...read,
          remote: YeetStatusRemote.make({ ...read.remote, headSha: O.none() }),
        });
        const error = yield* runYeetReadyGate(context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(withoutHead),
        }).pipe(Effect.flip);
        expect(error.message).toContain("gate unknown, live unknown");
      })
    );
  });
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "ready head after the GraphQL budget wait",
  (it) => {
    const waitingFlip = Effect.fnUntraced(function* (replenished: boolean) {
      const liveHead = yield* Ref.make(headSha);
      const mutations = yield* Ref.make(0);
      const restReads = yield* Ref.make(0);
      const probes = yield* Ref.make(0);
      const client = GitHubClient.layerTest({
        requestDecoded: dual(
          3,
          Effect.fnUntraced(function* <A, I>(_route: string, _params: Record<string, unknown>, schema: S.Codec<A, I>) {
            yield* Ref.update(restReads, (n) => n + 1);
            return yield* S.decodeUnknownEffect(schema)({
              number: 42,
              node_id: "PR_ready",
              title: "Ready head",
              body: "",
              state: "open",
              draft: true,
              merged: false,
              merged_at: null,
              mergeable_state: "clean",
              head: { ref: "feature/ready-gate", sha: yield* Ref.get(liveHead) },
              base: { ref: "main", sha: "base000000" },
              html_url: "https://github.com/beep/beep/pull/42",
              user: { login: "author" },
              labels: [],
              created_at: "2026-10-01T00:00:00Z",
              updated_at: "2026-10-01T00:00:00Z",
            }).pipe(Effect.orDie);
          })
        ),
        graphql: dual(
          2,
          Effect.fnUntraced(function* <A, V extends Record<string, unknown>>(
            document: GraphQLDocument<A, V>,
            _variables: V
          ) {
            if (document.name === "rateLimit") {
              const probe: number = yield* Ref.getAndUpdate(probes, (n) => n + 1);
              return yield* document
                .decode({
                  rateLimit: {
                    remaining: probe > 0 && replenished ? 5000 : 0,
                    resetAt: "1970-01-01T00:10:00Z",
                  },
                })
                .pipe(Effect.orDie);
            }
            yield* Ref.update(mutations, (n) => n + 1);
            return yield* document
              .decode({
                markPullRequestReadyForReview: {
                  pullRequest: { id: "PR_ready", isDraft: false },
                },
              })
              .pipe(Effect.orDie);
          })
        ),
      });
      const services = Layer.mergeAll(layerGithubRest, layerGraphqlBudget).pipe(
        Layer.provideMerge(Layer.mergeAll(client, Repo.layer(RepoRef.make({ owner: "beep", repo: "beep" }))))
      );
      const serviceContext = yield* Layer.build(services);
      return {
        liveHead,
        mutations,
        restReads,
        probes,
        markReady: (number: number, confirmed: string) =>
          flipPullRequestReady(number, confirmed).pipe(
            Effect.provideContext(serviceContext),
            Effect.mapError((cause) => YeetCommandError.make({ message: cause.message, exitCode: 1 }))
          ),
      };
    });

    // These tests run serially. Each owns one fork, advances the shared TestClock,
    // and joins the fork before the next test can use that clock.
    it.layer(TestClock.layer())("own TestClock", (it) => {
      it.effect("refuses a push during the budget wait without a ready mutation", () =>
        Effect.gen(function* () {
          const flip = yield* waitingFlip(true);
          const fiber = yield* runYeetReadyGate(context, {
            read: () => Effect.succeed(prView()),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            markReady: flip.markReady,
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedNone,
          }).pipe(Effect.flip, Effect.forkChild);
          yield* TestClock.adjust(Duration.seconds(1));
          const got47 = yield* Ref.get(flip.probes);
          expect(got47).toBe(1);
          const got48 = yield* Ref.get(flip.restReads);
          expect(got48).toBe(0);
          yield* Ref.set(flip.liveHead, "fedcba9876");
          yield* TestClock.adjust(Duration.minutes(11));
          const error = yield* Fiber.join(fiber);
          expect(error).toMatchObject({ _tag: "YeetCommandError", exitCode: 1 });
          expect(error.message).toContain(`confirmed ${headSha}, live fedcba9876`);
          expect(error.message).toContain("Re-run `bun run beep yeet ready`");
          const got49 = yield* Ref.get(flip.mutations);
          expect(got49).toBe(0);
          const got50 = yield* Ref.get(flip.restReads);
          expect(got50).toBe(1);
        })
      );
    });

    it.layer(TestClock.layer())("own TestClock", (it) => {
      it.effect("flips a stable confirmed head once after the wait", () =>
        Effect.gen(function* () {
          const flip = yield* waitingFlip(true);
          const confirmed = yield* Ref.make("");
          const fiber = yield* runYeetReadyGate(context, {
            read: () => Effect.succeed(prView()),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Effect.void,
            markReady: (number, head) => Ref.set(confirmed, head).pipe(Effect.andThen(flip.markReady(number, head))),
            requestReview: stubReviewerRequest,
            findMonitor: () => Effect.succeedNone,
          }).pipe(Effect.forkChild);
          yield* TestClock.adjust(Duration.minutes(11));
          expect((yield* Fiber.join(fiber))._tag).toBe("flip");
          const got51 = yield* Ref.get(confirmed);
          expect(got51).toBe(headSha);
          const got52 = yield* Ref.get(flip.mutations);
          expect(got52).toBe(1);
          const got53 = yield* Ref.get(flip.restReads);
          expect(got53).toBe(1);
        })
      );
    });

    it.layer(TestClock.layer())("own TestClock", (it) => {
      it.effect("repeats the full gate and attribution confirmation after an expired wait", () =>
        Effect.gen(function* () {
          const flip = yield* waitingFlip(false);
          const reads = yield* Ref.make(0);
          const records = yield* Ref.make(0);
          const inherited = [YeetReadyInheritedRed.make({ check: "Lint", attribution: "inherited from main" })];
          const dependencies = {
            read: () =>
              Ref.update(reads, (n) => n + 1).pipe(
                Effect.as(
                  prView({
                    failingRequiredCheckCount: 1,
                    checks: [YeetWatchCheck.make({ name: "Lint", outcome: "fail", required: true })],
                  })
                )
              ),
            rewriteCarry: () => Effect.succeedNone,
            finalCheck: passingFinalCheck,
            squashCommitlint: passingSquashCommitlint,
            recordInherited: () => Ref.update(records, (n) => n + 1),
            markReady: flip.markReady,
          };
          const fiber = yield* runYeetReadyGate(context, dependencies, inherited).pipe(Effect.flip, Effect.forkChild);
          yield* TestClock.adjust(Duration.minutes(11));
          expect((yield* Fiber.join(fiber)).message).toContain("GraphQL budget too low");
          const got54 = yield* Ref.get(flip.restReads);
          expect(got54).toBe(0);
          const got55 = yield* Ref.get(flip.mutations);
          expect(got55).toBe(0);
          yield* runYeetReadyGate(
            context,
            { ...dependencies, markReady: () => Effect.void, findMonitor: () => Effect.succeedNone },
            inherited
          );
          const got56 = yield* Ref.get(reads);
          expect(got56).toBe(6);
          const got57 = yield* Ref.get(records);
          expect(got57).toBe(2);
        })
      );
    });
  }
);

// The default re-request runs real git, so it is proven against a scratch clone
// with a bare origin rather than a stub.
const scratchGit = Effect.fn("YeetReadyTest.scratchGit")(function* (cwd: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const exitCode58 = yield* handle.exitCode;
  expect(exitCode58).toBe(0);
  return Str.trim(output);
});

const scratchClone = Effect.fn("YeetReadyTest.scratchClone")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ready-rereview-" });
  const work = path.join(tmp, "work");
  const origin = path.join(tmp, "origin.git");
  yield* fs.makeDirectory(work);
  yield* fs.makeDirectory(origin);
  yield* scratchGit(origin, ["init", "--bare", "-b", "main"]);
  yield* scratchGit(work, ["init", "-b", "main"]);
  yield* scratchGit(work, ["config", "user.email", "yeet-ready-test@example.com"]);
  yield* scratchGit(work, ["config", "user.name", "Yeet Ready Test"]);
  yield* scratchGit(work, ["config", "commit.gpgsign", "false"]);
  yield* fs.writeFileString(path.join(work, "README.md"), "# scratch\n");
  yield* scratchGit(work, ["add", "README.md"]);
  yield* scratchGit(work, ["commit", "-m", "init"]);
  yield* scratchGit(work, ["remote", "add", "origin", origin]);
  yield* scratchGit(work, ["push", "--set-upstream", "origin", "main"]);
  const head = yield* scratchGit(work, ["rev-parse", "HEAD"]);
  return {
    work,
    origin,
    head,
    context: RepoRunContext.make({ ...context, repoRoot: work, cwd: work, branch: "main" }),
  };
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "yeet ready reviewer re-request",
  (it) => {
    it.effect("pushes one empty re-request commit on top of the flipped head", () =>
      Effect.gen(function* () {
        const clone = yield* scratchClone();
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(clone.head) })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit59 = yield* scratchGit(clone.origin, ["log", "-1", "--format=%s", "main"]);
        expect(scratchGit59).toBe(YEET_REVIEWER_REQUEST_SUBJECT);
        const scratchGit60 = yield* scratchGit(clone.origin, ["rev-parse", "main~1"]);
        expect(scratchGit60).toBe(clone.head);
        const scratchGit61 = yield* scratchGit(clone.work, ["diff", "--stat", "HEAD~1", "HEAD"]);
        expect(scratchGit61).toBe("");
      })
    );

    // The push runs through `Git.push` (W2b): a non-fast-forward rejection is the typed
    // `NonFastForwardError`, which the re-request folds back into a warning, as git's exit 1 was.
    it.effect("keeps the flip and the local re-request when origin rejects the push as a non-fast-forward", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const clone = yield* scratchClone();
        const other = path.join(path.dirname(clone.work), "other");
        yield* scratchGit(path.dirname(clone.work), ["clone", "--quiet", clone.origin, other]);
        yield* scratchGit(other, [
          "-c",
          "user.email=o@example.com",
          "-c",
          "user.name=O",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--allow-empty",
          "-m",
          "elsewhere",
        ]);
        yield* scratchGit(other, ["push", "origin", "HEAD:refs/heads/main"]);
        const advanced = yield* scratchGit(other, ["rev-parse", "HEAD"]);
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(clone.head) })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit62 = yield* scratchGit(clone.origin, ["rev-parse", "main"]);
        expect(scratchGit62).toBe(advanced);
        const scratchGit63 = yield* scratchGit(clone.work, ["rev-parse", "HEAD~1"]);
        expect(scratchGit63).toBe(clone.head);
      })
    );

    it.effect("pushes nothing when the checkout is not on the flipped head", () =>
      Effect.gen(function* () {
        const clone = yield* scratchClone();
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some("0000000000000000000000000000000000000000") })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit64 = yield* scratchGit(clone.origin, ["rev-parse", "main"]);
        expect(scratchGit64).toBe(clone.head);
        const scratchGit65 = yield* scratchGit(clone.work, ["rev-parse", "HEAD"]);
        expect(scratchGit65).toBe(clone.head);
      })
    );
  }
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "yeet ready reviewer re-request safety",
  (it) => {
    it.effect("never commits staged changes into the re-request", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const clone = yield* scratchClone();
        yield* fs.writeFileString(path.join(clone.work, "staged.txt"), "not proven\n");
        yield* scratchGit(clone.work, ["add", "staged.txt"]);
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(clone.head) })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit66 = yield* scratchGit(clone.origin, ["log", "-1", "--format=%s", "main"]);
        expect(scratchGit66).toBe(YEET_REVIEWER_REQUEST_SUBJECT);
        const scratchGit67 = yield* scratchGit(clone.origin, ["diff", "--name-only", "main~1", "main"]);
        expect(scratchGit67).toBe("");
        const scratchGit68 = yield* scratchGit(clone.work, ["diff", "--cached", "--name-only"]);
        expect(scratchGit68).toBe("staged.txt");
      })
    );

    it.effect("pushes to the pull request branch on origin even when push config points elsewhere", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const clone = yield* scratchClone();
        const decoy = path.join(path.dirname(clone.origin), "decoy.git");
        yield* fs.makeDirectory(decoy);
        yield* scratchGit(decoy, ["init", "--bare", "-b", "main"]);
        yield* scratchGit(clone.work, ["remote", "add", "decoy", decoy]);
        yield* scratchGit(clone.work, ["config", "remote.pushDefault", "decoy"]);
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(clone.head) })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit69 = yield* scratchGit(clone.origin, ["log", "-1", "--format=%s", "main"]);
        expect(scratchGit69).toBe(YEET_REVIEWER_REQUEST_SUBJECT);
        const scratchGit70 = yield* scratchGit(decoy, ["for-each-ref", "--format=%(refname)"]);
        expect(scratchGit70).toBe("");
      })
    );

    it.effect("keeps the local re-request and the flip when the push fails", () =>
      Effect.gen(function* () {
        const clone = yield* scratchClone();
        yield* scratchGit(clone.work, ["remote", "remove", "origin"]);
        const decision = yield* runYeetReadyGate(clone.context, {
          rewriteCarry: () => Effect.succeedNone,
          finalCheck: passingFinalCheck,
          squashCommitlint: passingSquashCommitlint,
          recordInherited: () => Effect.void,
          read: () => Effect.succeed(prView({ headSha: O.some(clone.head) })),
          markReady: () => Effect.void,
          requestReview: pushReviewerRequestForTesting,
          findMonitor: () => Effect.succeedNone,
        });
        expect(decision._tag).toBe("flip");
        const scratchGit71 = yield* scratchGit(clone.work, ["log", "-1", "--format=%s"]);
        expect(scratchGit71).toBe(YEET_REVIEWER_REQUEST_SUBJECT);
        const scratchGit72 = yield* scratchGit(clone.work, ["rev-parse", "HEAD~1"]);
        expect(scratchGit72).toBe(clone.head);
        const scratchGit73 = yield* scratchGit(clone.origin, ["rev-parse", "main"]);
        expect(scratchGit73).toBe(clone.head);
      })
    );
  }
);

// compute-profile-gate-routing P1: the pure judgement behind the worker-profile flip.
describe("judgeHostedDeferrals", () => {
  const deferredReceipt = (gate: "check" | "lint") =>
    FinalCheckReceipt.make({
      headSha: Str.repeat(40)("a"),
      mergeBase: Str.repeat(40)("b"),
      base: "origin/main",
      complete: true,
      verdict: "pass",
      startedAt: "2026-11-08T00:00:00.000Z",
      finishedAt: "2026-11-08T00:01:00.000Z",
      steps: [
        FinalCheckStepResult.make({
          gate,
          label: `final-check:${gate}`,
          hostedContext: "Heavy / Check",
          command: "(skipped)",
          status: "skipped",
          durationMs: 0,
          reason: "compute-profile=worker",
        }),
      ],
      expectationRewrites: [],
    });

  it("refuses a deferred gate that has no hosted context", () => {
    const judged = judgeHostedDeferrals(deferredReceipt("lint"), []);
    expect(judged.accepted).toStrictEqual([]);
    assertSome(
      judged.refusal,
      "lint was deferred to hosted CI (compute-profile=worker) but has no hosted context; run `bun run beep yeet final-check --force-local`"
    );
  });

  it("refuses with a wait when the deferred gate's hosted run is missing", () => {
    const judged = judgeHostedDeferrals([])(deferredReceipt("check"));
    assertSome(judged.refusal, "wait for hosted Heavy / Check (worker profile defers check)");
  });

  it("accepts a green hosted run", () => {
    const judged = judgeHostedDeferrals(deferredReceipt("check"), [
      MergeGateCheckRun.make({ id: 1, name: "Heavy / Check", status: "completed", conclusion: "success" }),
    ]);
    expect(judged.accepted).toStrictEqual(["check"]);
    assertNone(judged.refusal);
  });
});
