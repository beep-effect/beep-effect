import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { GraphqlBudgetPolicy } from "@beep/repo-cli/test/SharedInternals";
import {
  collectYeetStatus,
  decideYeetGhMergeGate,
  deriveYeetMergeReady,
  deriveYeetReadyPendingFlip,
  GreptileSummary,
  PrCloseoutReport,
  PrCloseoutReportJson,
  RepoRunContext,
  readGateTable,
  readYeetGhGateFactsForTesting,
  readYeetReviewWindowAsGhLogin,
  renderYeetReviewWindow,
  renderYeetReviewWindowHold,
  renderYeetStatusSummary,
  runArtifactPathForContext,
  YeetGhGateFacts,
  YeetReviewWindowElapsed,
  YeetReviewWindowOpen,
  YeetReviewWindowUnknown,
  YeetStatusArtifact,
  YeetStatusRemote,
  yeetReviewWindowDue,
} from "@beep/repo-cli/test/Yeet";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { reviewAnswer, reviewGithub } from "./support/ReviewWindowAnswers.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import {
  provideBuilt,
  REPLAY_ROOT,
  replayCheckout,
  replayClassifier,
  replayPlatform,
  sha,
} from "./support/YeetBaseMergeReplay.ts";
import { provideLegacyGh, recordedGithub, restPullRequest } from "./support/YeetGithub.ts";
import { rewriteWindowScenario, yeetRealGitTestLayer } from "./support/YeetHeadMove.ts";
import type { YeetReviewWindow } from "@beep/repo-cli/test/Yeet";
import type { Answers } from "./support/ReviewWindowAnswers.ts";
import type { GithubAnswer } from "./support/YeetGithub.ts";

const headSha = "abc1234def";
const instant = (iso: string) => DateTime.makeUnsafe(iso);
const millis = (iso: string) => DateTime.toEpochMillis(instant(iso));
const twentyMinutes = Duration.minutes(20);
const noOverride = Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}));

const context = RepoRunContext.make({
  base: "origin/main",
  branch: "feature/review-window",
  cwd: "/repo",
  head: "HEAD",
  originalArgv: [],
  packetDir: ".beep/yeet",
  repoRoot: "/repo",
  turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
});

describe("review window hold detail", () => {
  it("names the window only when the window is the blocker", () => {
    const opened = YeetReviewWindowElapsed.make({
      anchor: "pr-opened",
      anchoredAt: "2026-10-06T10:00:00.000Z",
      windowMs: 20 * 60_000,
    });
    expect(renderYeetReviewWindowHold(O.some("review-window-elapsed"), O.none())).toBe(": review window not read");
    expect(renderYeetReviewWindowHold(O.some("review-window-elapsed"), O.some(opened))).toBe(
      `: ${renderYeetReviewWindow(opened)}`
    );
    expect(renderYeetReviewWindowHold(O.some("threads-resolved"), O.some(opened))).toBe("");
  });
});

const reviewReadPlatform = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, MemoryFileSystem.layer)
);

it.layer(reviewReadPlatform, { timeout: "30 seconds" })("review window read as the gh login", (it) => {
  it.effect("reads the window through the surface's gh login", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2027-01-01T00:00:00Z"));
      const github = reviewGithub({
        timeline: "ready_for_review\t2026-10-06T09:00:00Z",
        suites: "2026-10-06T10:00:00Z",
      });
      const window = yield* readYeetReviewWindowAsGhLogin(context, { prNumber: 42, headSha }).pipe(github.provide);
      if (window._tag !== "unknown") assertNone(window.carried);
      expect(window._tag).toBe("elapsed");
      expect(A.length(github.calls)).toBe(2);
    }).pipe(noOverride)
  );

  it.effect("reads a login that does not build as unknown, never as elapsed", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2027-01-01T00:00:00Z"));
      const window = yield* readYeetReviewWindowAsGhLogin({ prNumber: 42, headSha })(context).pipe(
        provideSpawner(ScriptedSpawner.make(() => ({ exit: 1 })))
      );
      expect(window._tag).toBe("unknown");
      expect(renderYeetReviewWindow(window)).toContain("review window unknown: GitHub access failed (");
      expect(renderYeetReviewWindow(window)).not.toContain(".;");
    }).pipe(noOverride)
  );
});

const greenRemote = (
  overrides: Partial<{ readonly isDraft: boolean; readonly reviewWindow: O.Option<YeetReviewWindow> }> = {}
) =>
  YeetStatusRemote.make({
    available: true,
    checked: true,
    detail: "PR #42 OPEN",
    state: "OPEN",
    number: 42,
    headSha: O.some(headSha),
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    requiredCheckCount: 3,
    failingRequiredCheckCount: 0,
    pendingRequiredCheckCount: 0,
    unresolvedReviewThreadCount: 0,
    ...overrides,
  });
const boundCloseout = YeetStatusArtifact.make({
  detail: "closed",
  issueCount: 0,
  path: "pr-closeout.json",
  state: "present",
  reviewedHeadSha: O.some(headSha),
});

describe("merge readiness with the review window", () => {
  const open = YeetReviewWindowOpen.make({
    anchor: "ready-for-review",
    anchoredAt: "2026-10-06T10:00:00.000Z",
    remainingMs: 7 * 60_000,
    windowMs: 20 * 60_000,
  });
  const elapsed = YeetReviewWindowElapsed.make({
    anchor: "ready-for-review",
    anchoredAt: "2026-10-06T10:00:00.000Z",
    windowMs: 20 * 60_000,
  });

  it.each([
    ["an unread window", O.none<YeetReviewWindow>()],
    ["an open window", O.some<YeetReviewWindow>(open)],
    ["an unknown window", O.some<YeetReviewWindow>(YeetReviewWindowUnknown.make({ reason: "timeline unreadable" }))],
  ] as const)("is not ready on %s, even with green checks and no threads", (_name, reviewWindow) => {
    const ready = O.getOrThrow(deriveYeetMergeReady(boundCloseout, greenRemote({ reviewWindow })));
    assertFalse(ready.ready);
    assertSome(ready.failing, "review-window-elapsed");
    // Everything else holds, so this is the read that must take the window.
    assertTrue(yeetReviewWindowDue(ready.criteria));
  });

  it("is ready once the window has elapsed", () => {
    const ready = O.getOrThrow(deriveYeetMergeReady(boundCloseout, greenRemote({ reviewWindow: O.some(elapsed) })));
    assertTrue(ready.ready);
    assertNone(ready.failing);
  });

  it("asks a green draft for the flip, not for the review window", () => {
    const remote = YeetStatusRemote.make({ ...greenRemote({ isDraft: true }), mergeStateStatus: "DRAFT" });
    const ready = O.getOrThrow(deriveYeetMergeReady(boundCloseout, remote));
    assertSome(ready.failing, "not-draft");
    assertFalse(yeetReviewWindowDue(ready.criteria));
    assertTrue(deriveYeetReadyPendingFlip(remote, ready));
  });
});

const pullRequestJson =
  '{"headRefOid":"abc1234def","id":"PR_window","isDraft":false,"labels":[],"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","number":42,"reviewDecision":null,"state":"OPEN","url":"https://github.com/beep/beep/pull/42"}';
const checksJson = (bucket: "pass" | "pending") =>
  `[{"bucket":"${bucket}","completedAt":"2026-10-06T10:00:00Z","link":"","name":"Check","startedAt":"2026-10-06T10:00:00Z","state":"${bucket === "pass" ? "SUCCESS" : "QUEUED"}","workflow":"Check"}]`;
const threadsJson =
  '{"data":{"node":{"author":{"login":"author"},"reviewThreads":{"nodes":[],"pageInfo":{"endCursor":null,"hasNextPage":false}}}}}';

// The whole `gh` surface `collectYeetStatus` reads, with the REST review-window
// reads scripted separately from the GraphQL thread read.
const statusAnswers = (bucket: "pass" | "pending"): Record<string, string> => ({
  "pr view": pullRequestJson,
  "pr checks": checksJson(bucket),
  "api graphql": threadsJson,
  "run list": "[]",
});
const encodeJsonText = S.encodeUnknownResult(S.fromJsonString(S.Unknown));
const ghRoute = (args: ReadonlyArray<string>) => A.join(A.take(args, 2), " ");
// A kit REST read reaches the scripted `gh` as `api repos/{owner}/{repo}/<path>`;
// it prints GitHub's JSON, or fails.
const ghRestAnswer = (answers: Answers, args: ReadonlyArray<string>) => {
  const answer = reviewAnswer(answers)(O.getOrElse(A.findFirst(args, Str.startsWith("repos/")), () => ""));
  return answer.status === undefined
    ? { stdout: Result.getOrThrow(encodeJsonText(answer.body)) }
    : { stdout: "gh: API rate limit exceeded", exit: 1 };
};
const ghRunner = (answers: Answers, bucket: "pass" | "pending") =>
  ScriptedSpawner.make((command, args) =>
    command === "gh"
      ? O.match(R.get(statusAnswers(bucket), ghRoute(args)), {
          onNone: () => ghRestAnswer(answers, args),
          onSome: (stdout) => ({ stdout }),
        })
      : {}
  );
// The REST review-window reads: every `gh` call outside the status surface.
const restCallsOf = (spawner: ScriptedSpawner, bucket: "pass" | "pending") =>
  A.map(
    A.filter(spawner.spawns, (spawn) => spawn.command === "gh" && !R.has(statusAnswers(bucket), ghRoute(spawn.args))),
    (spawn) => A.join(spawn.args, " ")
  );

const statusPlatform = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  BunCrypto.layer,
  ScriptedSpawner.make(() => ({})).layer
);

const writeBoundCloseout = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const closeoutPath = yield* runArtifactPathForContext(context, "pr-closeout.json");
  yield* fs.makeDirectory(path.dirname(closeoutPath), { recursive: true });
  const json = yield* PrCloseoutReportJson.encode(
    PrCloseoutReport.make({
      actionableReviewThreadCount: 0,
      botCommentCount: 0,
      greptile: GreptileSummary.make({ issueCount: 0, score: "5/5" }),
      issueCount: 0,
      issues: [],
      prNumber: 42,
      prUrl: "https://github.com/beep/beep/pull/42",
      reviewedHeadSha: O.some(headSha),
      retriggeredGreptile: false,
      schemaVersion: "yeet-pr-closeout/v1",
    })
  );
  yield* fs.writeFileString(closeoutPath, json);
});

const statusWith = Effect.fn("statusWith")(function* (answers: Answers, bucket: "pass" | "pending" = "pass") {
  const spawner = ghRunner(answers, bucket);
  const snapshot = yield* collectYeetStatus(context, true).pipe(
    provideLegacyGh,
    Effect.provideServiceEffect(Git, Git.make),
    provideSpawner(spawner)
  );
  return { snapshot, restCalls: restCallsOf(spawner, bucket) };
});

it.layer(statusPlatform, { timeout: "30 seconds" })("status read with the review window", (it) => {
  it.effect("holds a green, thread-free pull request until its review window has elapsed", () =>
    Effect.gen(function* () {
      yield* writeBoundCloseout;
      const answers = { timeline: "ready_for_review\t2026-10-06T10:00:00Z", suites: "2026-10-06T09:30:00Z" };
      yield* TestClock.setTime(millis("2026-10-06T10:07:00Z"));
      const held = yield* statusWith(answers);
      assertFalse(O.getOrThrow(held.snapshot.mergeReady).ready);
      assertSome(O.getOrThrow(held.snapshot.mergeReady).failing, "review-window-elapsed");
      expect(renderYeetStatusSummary(held.snapshot)).toContain(
        "merge-ready: no, blocked on review-window-elapsed: review window open: 13 min left"
      );
      expect(held.snapshot.nextCommand).toContain("wait for the review window");
      yield* TestClock.adjust(Duration.minutes(13));
      const ready = yield* statusWith(answers);
      assertTrue(O.getOrThrow(ready.snapshot.mergeReady).ready);
      expect(renderYeetStatusSummary(ready.snapshot)).toContain("merge-ready: yes");
      expect(ready.snapshot.nextCommand).toContain("re-read the review threads");
    }).pipe(noOverride)
  );
});

it.layer(statusPlatform, { timeout: "30 seconds" })("status read with the review window", (it) => {
  it.effect("reads a failed timeline query as unknown and stays not ready", () =>
    Effect.gen(function* () {
      yield* writeBoundCloseout;
      yield* TestClock.setTime(millis("2027-01-01T00:00:00Z"));
      const { snapshot } = yield* statusWith({ timeline: "fail", suites: "2026-10-06T09:30:00Z" });
      assertFalse(O.getOrThrow(snapshot.mergeReady).ready);
      assertSome(O.getOrThrow(snapshot.mergeReady).failing, "review-window-elapsed");
      assertSome(
        O.map(snapshot.remote.reviewWindow, (window) => window._tag),
        "unknown"
      );
      expect(renderYeetStatusSummary(snapshot)).toContain("review window unknown: the timeline of pull request #42");
    }).pipe(noOverride)
  );

  it.effect("does not spend the REST reads while another criterion still blocks", () =>
    Effect.gen(function* () {
      yield* writeBoundCloseout;
      const { snapshot, restCalls } = yield* statusWith(
        { timeline: "ready_for_review\t2026-10-06T10:00:00Z" },
        "pending"
      );
      assertSome(O.getOrThrow(snapshot.mergeReady).failing, "required-checks-green");
      assertNone(snapshot.remote.reviewWindow);
      expect(restCalls).toEqual([]);
    }).pipe(noOverride)
  );
});

it.layer(yeetRealGitTestLayer, { timeout: "120 seconds" })("recorded rewrite window across surfaces", (it) => {
  it.effect("builds the real classifier at the gh-login boundary", () =>
    Effect.gen(function* () {
      const scenario = yield* rewriteWindowScenario();
      yield* TestClock.setTime(millis("2026-11-10T02:50:00Z"));
      const result = yield* readYeetReviewWindowAsGhLogin(scenario.context, scenario.target).pipe(
        scenario.github.provide,
        noOverride
      );
      expect(result).toMatchObject({
        _tag: "elapsed",
        anchor: "ready-for-review",
        anchoredAt: "2026-11-10T02:25:19.000Z",
      });
      if (result._tag !== "unknown")
        assertSome(
          O.map(result.carried, (carry) => carry.rootSha),
          scenario.s.l2
        );
    })
  );
  it.effect("uses carried shared instants and the environment override in GhOps gate facts", () =>
    Effect.gen(function* () {
      const scenario = yield* rewriteWindowScenario();
      const facts = yield* readYeetGhGateFactsForTesting({
        number: 3050,
        repoRoot: scenario.s.root,
        pinnedSha: O.none(),
        tolerated: [],
        forceWindow: false,
        readThreads: false,
        policy: GraphqlBudgetPolicy.noWait,
      }).pipe(
        scenario.github.provide,
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown({ BEEP_YEET_REVIEW_WINDOW: "30 minutes" })
        )
      );
      expect(A.filter(scenario.github.calls, (call) => call.path === "{repo}/pulls/3050")).toHaveLength(1);
      const timed = YeetGhGateFacts.make({ ...facts, now: instant("2026-11-10T02:50:00Z") });
      expect(A.some(decideYeetGhMergeGate(timed).findings, (finding) => finding.reason === "review-window-open")).toBe(
        true
      );
      expect(
        A.some(
          decideYeetGhMergeGate(YeetGhGateFacts.make({ ...timed, window: twentyMinutes })).findings,
          (finding) => finding.reason === "review-window-open"
        )
      ).toBe(false);
      expect(Duration.toMinutes(facts.window)).toBe(30);
      assertSome(O.map(facts.headPushedAt, DateTime.formatIso), "2026-11-10T02:24:10.000Z");
      assertSome(O.map(facts.readyAt, DateTime.formatIso), "2026-11-10T02:25:19.000Z");
    })
  );
});

const READY_AT = "2026-11-13T09:50:00Z";
const ROOT_PUSHED_AT = "2026-11-13T10:05:00Z";
const MERGE_PUSHED_AT = "2026-11-13T10:20:00Z";

// Several open pull requests whose heads were pushed at 10:20: the first two the timeline lists
// with one parent, the last one it does not list.
const gateTablePull = (head: string, index: number) =>
  restPullRequest({
    number: 90 + index,
    head: { ref: `feat/ordinary-${index}`, sha: head },
    base: { ref: "main", sha: sha.M },
  });

const gateTableAnswer = (heads: ReadonlyArray<string>, path: string): O.Option<GithubAnswer> => {
  const pulls = A.map(heads, gateTablePull);
  if (path === "{repo}/pulls") return O.some({ body: pulls });
  if (path === "{repo}/rules/branches/main") return O.some({ body: [] });
  if (path === "{repo}/actions/runs") return O.some({ body: { workflow_runs: [], total_count: 0 } });
  if (Str.endsWith("/check-runs")(path)) return O.some({ body: { check_runs: [], total_count: 0 } });
  if (Str.endsWith("/status")(path)) return O.some({ body: { statuses: [], total_count: 0 } });
  if (Str.endsWith("/check-suites")(path)) return O.some({ body: { check_suites: [{ created_at: MERGE_PUSHED_AT }] } });
  return A.findFirst(
    A.map(heads, (head, index): readonly [string, GithubAnswer] => [
      `{repo}/issues/${90 + index}/timeline`,
      {
        body: [
          { event: "ready_for_review", created_at: READY_AT },
          ...(index < 2 ? [{ event: "committed", sha: head, parents: [{ sha: sha.B }] }] : []),
        ],
      },
    ]),
    ([route]) => route === path
  ).pipe(
    O.map(([, answer]) => answer),
    O.orElse(() =>
      O.map(
        A.findFirst(pulls, (_pull, index) => path === `{repo}/pulls/${90 + index}`),
        (body) => ({ body })
      )
    )
  );
};

const gateTableGithub = (heads: ReadonlyArray<string>) =>
  recordedGithub((call) => O.getOrUndefined(gateTableAnswer(heads, call.path)));

const ORDINARY = "0a0a0a0a0a000000000000000000000000000000";

describe("gate table fetch cost", () => {
  it.effect("the gate table over ordinary pull requests the checkout lacks runs no git process", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2026-11-13T10:27:00Z"));
      const heads = ["c1c1c1c1c1000000000000000000000000000000", "c2c2c2c2c2000000000000000000000000000000", ORDINARY];
      const checkout = replayCheckout({ root: "/replay/gate-table", absent: heads });
      const report = yield* readGateTable().pipe(
        gateTableGithub(heads).provide,
        provideBuilt(replayClassifier(checkout)),
        noOverride
      );
      expect(A.map(report.entries, (entry) => (entry._tag === "row" ? entry.read.window : O.none()))).toMatchObject(
        A.map(heads, () => O.some({ _tag: "open", anchoredAt: "2026-11-13T10:20:00.000Z" }))
      );
      expect(checkout.spawner.spawns).toStrictEqual([]);
    })
  );
});

const PR = 77;
const replayContext = RepoRunContext.make({
  ...context,
  branch: "feat/window-anchor",
  cwd: REPLAY_ROOT,
  repoRoot: REPLAY_ROOT,
});
const baseMergeRoutes: Readonly<Record<string, GithubAnswer>> = {
  [`{repo}/issues/${PR}/timeline`]: { body: [{ event: "ready_for_review", created_at: READY_AT }] },
  [`{repo}/pulls/${PR}`]: {
    body: restPullRequest({
      number: PR,
      head: { ref: "feat/window-anchor", sha: sha.H },
      base: { ref: "main", sha: sha.M },
    }),
  },
  "{repo}/activity": {
    body: [
      { activity_type: "push", before: sha.B, after: sha.H, timestamp: MERGE_PUSHED_AT },
      { activity_type: "branch_creation", before: Str.repeat(40)("0"), after: sha.B, timestamp: ROOT_PUSHED_AT },
    ],
  },
  "{repo}/rules/branches/main": { body: [] },
  "{repo}/actions/runs": { body: { workflow_runs: [], total_count: 0 } },
  [`{repo}/commits/${sha.B}/check-suites`]: { body: { check_suites: [{ created_at: ROOT_PUSHED_AT }] } },
  [`{repo}/commits/${sha.H}/check-suites`]: { body: { check_suites: [{ created_at: MERGE_PUSHED_AT }] } },
  [`{repo}/commits/${sha.H}/check-runs`]: { body: { check_runs: [], total_count: 0 } },
};
const baseMergeGithub = recordedGithub((call) => O.getOrUndefined(R.get(baseMergeRoutes, call.path)));

describe("base-merge anchor across surfaces", () => {
  it.effect("the REST merge gate and the gh-login status read share the carried anchor", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2026-11-13T10:27:00Z"));
      const classifier = replayClassifier(replayCheckout());
      const facts = yield* readYeetGhGateFactsForTesting({
        number: PR,
        repoRoot: REPLAY_ROOT,
        pinnedSha: O.none(),
        tolerated: [],
        forceWindow: false,
        readThreads: false,
        policy: GraphqlBudgetPolicy.noWait,
      }).pipe(baseMergeGithub.provide, provideBuilt(Layer.mergeAll(classifier, replayPlatform)), noOverride);
      assertSome(O.map(facts.headPushedAt, DateTime.formatIso), "2026-11-13T10:05:00.000Z");
      const gate = decideYeetGhMergeGate(
        YeetGhGateFacts.make({ ...facts, now: DateTime.makeUnsafe("2026-11-13T10:27:00Z") })
      );
      expect(A.some(gate.findings, (finding) => finding.reason === "review-window-open")).toBe(false);
      const status = yield* readYeetReviewWindowAsGhLogin(replayContext, { prNumber: PR, headSha: sha.H }).pipe(
        baseMergeGithub.provide,
        provideBuilt(Layer.mergeAll(classifier, replayPlatform)),
        noOverride
      );
      expect(status).toMatchObject({ _tag: "elapsed", anchoredAt: "2026-11-13T10:05:00.000Z" });
    })
  );
});
