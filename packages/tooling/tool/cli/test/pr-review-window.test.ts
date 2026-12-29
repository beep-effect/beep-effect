import { Git } from "@beep/git/Git";
import { layerYeetHeadMoveClassifierTest, YeetHeadMoveClassifier } from "@beep/repo-cli/commands/Pr/internal/HeadMove";
import { YeetHeadMoveChanged, YeetHeadMoveUnchanged } from "@beep/repo-cli/commands/Pr/internal/HeadMove.schemas";
import {
  decideYeetReviewWindow,
  readYeetReviewWindow,
  renderYeetReviewWindow,
  YEET_REVIEW_WINDOW_DEFAULT,
  YEET_REVIEW_WINDOW_ENV,
  YeetReviewWindowCarry,
  YeetReviewWindowElapsed,
  YeetReviewWindowOpen,
  YeetReviewWindowUnknown,
  yeetReviewWindowElapsed,
} from "@beep/repo-cli/commands/Pr/internal/ReviewWindow";
import { GithubPullRequestRecord, GithubRest } from "@beep/repo-cli/test/SharedInternals";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { reviewGithub } from "./support/ReviewWindowAnswers.ts";
import { githubCallLine, recordedGithub, restPullRequest } from "./support/YeetGithub.ts";
import { rewriteWindowScenario, yeetRealGitTestLayer } from "./support/YeetHeadMove.ts";
import {
  activity3050,
  activity3051,
  pull3050,
  pull3051,
  timeline3050,
  timeline3051,
} from "./support/YeetRewriteFixtures.ts";
import type { YeetHeadMoveRequest } from "@beep/repo-cli/commands/Pr/internal/HeadMove.schemas";
import type { YeetReviewWindow } from "@beep/repo-cli/commands/Pr/internal/ReviewWindow";
import type { Answers } from "./support/ReviewWindowAnswers.ts";
import type { GithubAnswer } from "./support/YeetGithub.ts";

const headSha = "abc1234def";
const instant = (iso: string) => DateTime.makeUnsafe(iso);
const millis = (iso: string) => DateTime.toEpochMillis(instant(iso));
const twentyMinutes = Duration.minutes(20);
const noOverride = Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}));

const assertUncarried = (window: YeetReviewWindow): void => {
  if (window._tag !== "unknown") assertNone(window.carried);
};
const decideUncarriedWindow = (facts: Parameters<typeof decideYeetReviewWindow>[0]) => {
  const window = decideYeetReviewWindow(facts);
  assertUncarried(window);
  return window;
};

describe("review window decision", () => {
  it("is open, with the minutes left, until the window has run", () => {
    const window = decideUncarriedWindow({
      now: instant("2026-10-06T10:07:00Z"),
      pushedAt: instant("2026-10-06T10:00:00Z"),
      readyAt: instant("2026-10-06T09:00:00Z"),
      readyAnchor: "ready-for-review",
      window: twentyMinutes,
    });
    expect(window).toMatchObject({ _tag: "open", anchor: "head-push", remainingMs: 13 * 60_000 });
    expect(renderYeetReviewWindow(window)).toBe(
      "review window open: 13 min left (20 min after the last push at 2026-10-06T10:00:00.000Z)"
    );
  });

  it("has elapsed from the instant the full window has passed", () => {
    const at = (now: string) =>
      decideUncarriedWindow({
        now: instant(now),
        pushedAt: instant("2026-10-06T10:00:00Z"),
        readyAt: instant("2026-10-06T09:00:00Z"),
        readyAnchor: "ready-for-review",
        window: twentyMinutes,
      });
    expect(at("2026-10-06T10:19:59.999Z")).toMatchObject({ _tag: "open", remainingMs: 1 });
    expect(renderYeetReviewWindow(at("2026-10-06T10:19:59.999Z"))).toContain("review window open: 1 min left");
    expect(at("2026-10-06T10:20:00Z")._tag).toBe("elapsed");
    expect(renderYeetReviewWindow(at("2026-10-06T10:45:00Z"))).toBe(
      "review window elapsed (20 min after the last push at 2026-10-06T10:00:00.000Z)"
    );
  });

  it("restarts on a new push to the head", () => {
    const pushedAt = (push: string) =>
      decideUncarriedWindow({
        now: instant("2026-10-06T10:21:00Z"),
        pushedAt: instant(push),
        readyAt: instant("2026-10-06T09:00:00Z"),
        readyAnchor: "ready-for-review",
        window: twentyMinutes,
      });
    expect(pushedAt("2026-10-06T10:00:00Z")._tag).toBe("elapsed");
    expect(pushedAt("2026-10-06T10:15:00Z")).toMatchObject({
      _tag: "open",
      anchor: "head-push",
      remainingMs: 14 * 60_000,
    });
  });

  it("counts from the ready-for-review event when it is later than the push", () => {
    const window = decideUncarriedWindow({
      now: instant("2026-10-06T10:25:00Z"),
      pushedAt: instant("2026-10-06T10:00:00Z"),
      readyAt: instant("2026-10-06T10:10:00Z"),
      readyAnchor: "ready-for-review",
      window: twentyMinutes,
    });
    expect(window).toMatchObject({
      _tag: "open",
      anchor: "ready-for-review",
      anchoredAt: "2026-10-06T10:10:00.000Z",
      remainingMs: 5 * 60_000,
    });
    expect(renderYeetReviewWindow(window)).toContain("5 min left (20 min after it was marked ready for review");
  });

  it("defaults to twenty minutes and only an elapsed read satisfies the gate", () => {
    expect(Duration.toMinutes(YEET_REVIEW_WINDOW_DEFAULT)).toBe(20);
    const elapsed = YeetReviewWindowElapsed.make({ anchor: "head-push", anchoredAt: "x", windowMs: 1 });
    const open = YeetReviewWindowOpen.make({ anchor: "head-push", anchoredAt: "x", remainingMs: 1, windowMs: 1 });
    const unknown = YeetReviewWindowUnknown.make({ reason: "timeline unreadable" });
    assertTrue(O.some(elapsed).pipe(yeetReviewWindowElapsed));
    assertFalse(O.some(open).pipe(yeetReviewWindowElapsed));
    assertFalse(O.some(unknown).pipe(yeetReviewWindowElapsed));
    assertFalse(O.none().pipe(yeetReviewWindowElapsed));
    expect(renderYeetReviewWindow(unknown)).toBe(
      "review window unknown: timeline unreadable; unknown never counts as elapsed"
    );
  });
});

const reviewReadPlatform = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, MemoryFileSystem.layer)
);

const readWith = Effect.fn("readWith")(function* (answers: Answers) {
  const github = reviewGithub(answers);
  const window = yield* readYeetReviewWindow({ prNumber: 42, headSha }).pipe(github.provide);
  if (window._tag !== "unknown") assertNone(window.carried);
  return { window, calls: A.map(github.calls, githubCallLine) };
});

it.layer(reviewReadPlatform, { timeout: "30 seconds" })("review window read", (it) => {
  it.effect("reads the window open on the test clock, then elapsed once the clock passes it", () =>
    Effect.gen(function* () {
      const answers = {
        timeline: "ready_for_review\t2026-10-06T09:00:00Z",
        suites: "2026-10-06T10:00:05Z\n2026-10-06T10:00:00Z\n",
      };
      yield* TestClock.setTime(millis("2026-10-06T10:07:00Z"));
      const first = yield* readWith(answers);
      expect(first.window).toMatchObject({ _tag: "open", anchor: "head-push", remainingMs: 13 * 60_000 });
      // A pull request with a ready-for-review event needs no creation read.
      expect(first.calls).toHaveLength(2);
      expect(A.some(first.calls, Str.includes("issues/42/timeline"))).toBe(true);
      expect(A.some(first.calls, Str.includes(`commits/${headSha}/check-suites`))).toBe(true);
      yield* TestClock.adjust(Duration.minutes(13));
      expect((yield* readWith(answers)).window).toMatchObject({ _tag: "elapsed", anchor: "head-push" });
    }).pipe(noOverride)
  );
});

it.layer(reviewReadPlatform, { timeout: "30 seconds" })("review window read", (it) => {
  it.effect("a new push to the head restarts a window that had elapsed", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2026-10-06T10:21:00Z"));
      const before = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T09:00:00Z",
        suites: "2026-10-06T10:00:00Z",
      });
      expect(before.window._tag).toBe("elapsed");
      const after = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T09:00:00Z",
        suites: "2026-10-06T10:15:00Z",
      });
      expect(after.window).toMatchObject({ _tag: "open", anchor: "head-push", remainingMs: 14 * 60_000 });
    }).pipe(noOverride)
  );

  it.effect("a force-push back to a commit GitHub already knew restarts the window", () =>
    Effect.gen(function* () {
      // Flip 10:00, A first received 10:05, B 10:10, A force-pushed again 10:30:
      // A's check suites still say 10:05, so the force-push event is the push.
      yield* TestClock.setTime(millis("2026-10-06T10:40:00Z"));
      const forced = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T10:00:00Z\nhead_ref_force_pushed\t2026-10-06T10:30:00Z",
        suites: "2026-10-06T10:05:00Z",
      });
      expect(forced.window).toMatchObject({
        _tag: "open",
        anchor: "head-push",
        anchoredAt: "2026-10-06T10:30:00.000Z",
        remainingMs: 10 * 60_000,
      });
      // A force-push older than the head's first receipt never moves the push back.
      const older = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T10:00:00Z\nhead_ref_force_pushed\t2026-10-06T09:50:00Z",
        suites: "2026-10-06T10:05:00Z",
      });
      expect(older.window).toMatchObject({ _tag: "elapsed", anchoredAt: "2026-10-06T10:05:00.000Z" });
      // Any other timeline event is not a push and moves nothing: the window still
      // runs from the head's first receipt.
      const other = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T10:00:00Z\nlabeled\t2026-10-06T10:35:00Z",
        suites: "2026-10-06T10:05:00Z",
      });
      expect(other.window).toMatchObject({ _tag: "elapsed", anchoredAt: "2026-10-06T10:05:00.000Z" });
    }).pipe(noOverride)
  );

  it.effect("uses the latest ready-for-review event when it is later than the push", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2026-10-06T10:25:00Z"));
      const { window } = yield* readWith({
        timeline: "ready_for_review\t2026-10-06T08:00:00Z\nready_for_review\t2026-10-06T10:10:00Z",
        suites: "2026-10-06T10:00:00Z",
      });
      expect(window).toMatchObject({ _tag: "open", anchor: "ready-for-review", remainingMs: 5 * 60_000 });
    }).pipe(noOverride)
  );

  it.effect("counts a pull request opened ready from its creation", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(millis("2026-10-06T10:30:00Z"));
      const { window, calls } = yield* readWith({
        timeline: "",
        suites: "2026-10-06T10:00:00Z",
        pull: "2026-10-06T10:12:00Z\n",
      });
      expect(window).toMatchObject({ _tag: "open", anchor: "pr-opened", remainingMs: 2 * 60_000 });
      expect(A.some(calls, Str.includes("GET {repo}/pulls/42"))).toBe(true);
    }).pipe(noOverride)
  );

  it.effect.each([
    ["a failed timeline query", { suites: "2026-10-06T10:00:00Z" }, "timeline of pull request #42"],
    [
      "a timeline that does not decode",
      { timeline: "clipped", suites: "2026-10-06T10:00:00Z" },
      "timeline of pull request #42",
    ],
    // Fail closed: one event the window counts from without an instant voids the
    // read, so a push that cannot be dated never lets the window look elapsed.
    [
      "a ready event whose instant does not parse",
      { timeline: "ready_for_review\tnot-a-date", suites: "2026-10-06T10:00:00Z", pull: "2026-10-06T09:00:00Z" },
      "timeline of pull request #42",
    ],
    [
      "a force-push whose instant does not parse beside a datable flip",
      {
        timeline: "ready_for_review\t2026-10-06T09:00:00Z\nhead_ref_force_pushed\tnot-a-date",
        suites: "2026-10-06T10:00:00Z",
      },
      "timeline of pull request #42",
    ],
    [
      "a force-push with no instant at all",
      { timeline: "ready_for_review\t2026-10-06T09:00:00Z\nhead_ref_force_pushed", suites: "2026-10-06T10:00:00Z" },
      "timeline of pull request #42",
    ],
    [
      "check suites that do not decode",
      { timeline: "ready_for_review\t2026-10-06T09:00:00Z", suites: "clipped" },
      `check suites of head ${headSha}`,
    ],
    [
      "a failed check-suite query",
      { timeline: "ready_for_review\t2026-10-06T09:00:00Z" },
      `check suites of head ${headSha}`,
    ],
    [
      "a head with no check suite",
      { timeline: "ready_for_review\t2026-10-06T09:00:00Z", suites: "" },
      "no check suite yet",
    ],
    [
      "an unreadable creation time",
      { timeline: "", suites: "2026-10-06T10:00:00Z" },
      "creation time of pull request #42",
    ],
  ] as const)("reports %s as unknown, never as elapsed", ([, answers, reason]) =>
    Effect.gen(function* () {
      // Far past any window: only a successful read may call it elapsed.
      yield* TestClock.setTime(millis("2027-01-01T00:00:00Z"));
      const { window } = yield* readWith(answers);
      expect(window._tag).toBe("unknown");
      expect(renderYeetReviewWindow(window)).toContain(reason);
      assertFalse(O.some(window).pipe(yeetReviewWindowElapsed));
    }).pipe(noOverride)
  );

  it.effect("honours the environment override and refuses one that is not a duration", () =>
    Effect.gen(function* () {
      const answers = { timeline: "ready_for_review\t2026-10-06T09:00:00Z", suites: "2026-10-06T10:00:00Z" };
      const withWindow = (value: string) =>
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown({ [YEET_REVIEW_WINDOW_ENV]: value })
        );
      yield* TestClock.setTime(millis("2026-10-06T10:07:00Z"));
      expect((yield* readWith(answers).pipe(withWindow("5 minutes"))).window._tag).toBe("elapsed");
      expect((yield* readWith(answers).pipe(withWindow("30 minutes"))).window).toMatchObject({
        _tag: "open",
        remainingMs: 23 * 60_000,
      });
      const invalid = yield* readWith(answers).pipe(withWindow("soon"));
      expect(invalid.window._tag).toBe("unknown");
      expect(invalid.calls).toEqual([]);
      expect(renderYeetReviewWindow(invalid.window)).toContain(YEET_REVIEW_WINDOW_ENV);
    })
  );
});

describe("review window lines", () => {
  it("names a pull request opened ready", () => {
    const opened = YeetReviewWindowElapsed.make({
      anchor: "pr-opened",
      anchoredAt: "2026-10-06T10:00:00.000Z",
      windowMs: 20 * 60_000,
    });
    assertUncarried(opened);
    expect(renderYeetReviewWindow(opened)).toBe(
      "review window elapsed (20 min after it was opened ready for review at 2026-10-06T10:00:00.000Z)"
    );
  });
});

const rewriteWindowFixtures = [
  {
    pull: pull3050,
    timeline: timeline3050,
    activity: activity3050,
    root: "37b38172730dd295ff5729f5b54029de4ba67d47",
    ready: "2026-11-10T02:25:19.000Z",
    elapsed: "2026-11-10T02:45:19.000Z",
  },
  {
    pull: pull3051,
    timeline: timeline3051,
    activity: activity3051,
    root: "5825036ce53fee588e21f2befc91ba19306884c1",
    ready: "2026-11-10T02:25:20.000Z",
    elapsed: "2026-11-10T02:45:20.000Z",
  },
];
const recordedCommitterInstant = (sha: string) =>
  A.findFirst([...activity3050, ...activity3051], (row) => row.after === sha).pipe(
    O.flatMap((row) => DateTime.make(row.timestamp))
  );
const timedClassifier = (instant: (sha: string) => O.Option<DateTime.Utc>) =>
  Layer.succeed(YeetHeadMoveClassifier, {
    classify: Effect.fn("WindowTest.classify")((request: YeetHeadMoveRequest) =>
      Effect.succeed(YeetHeadMoveUnchanged.make({ ...request, commits: 1 }))
    ),
    committerInstant: Effect.fn("WindowTest.committerInstant")((sha: string) => Effect.succeed(instant(sha))),
    classifyBaseMerge: Effect.fn("WindowTest.classifyBaseMerge")((request: YeetHeadMoveRequest) =>
      Effect.succeed(YeetHeadMoveChanged.make({ ...request, change: "not-base-merge", detail: "rewrite fixture" }))
    ),
    isLocalMergeCommit: Effect.fn("WindowTest.isLocalMergeCommit")((_sha: string) => Effect.succeed(false)),
  });
const unchangedClassifier = timedClassifier(recordedCommitterInstant);

type RewriteWindowFixture = (typeof rewriteWindowFixtures)[number];
const rewriteActivityAnswer = (fixture: RewriteWindowFixture, failure: string): GithubAnswer => {
  if (failure === "activity") return { status: 503 };
  if (failure === "lagging") return { body: [] };
  if (failure === "cycle") return { body: A.map(fixture.activity, (row) => ({ ...row, before: row.after })) };
  return { body: failure === "page-bound" ? A.take(fixture.activity, 2) : fixture.activity };
};
const rewriteSuiteAnswer = (fixture: RewriteWindowFixture, failure: string, path: string): GithubAnswer => ({
  body: {
    check_suites: [
      {
        created_at:
          failure === "page-bound" && !Str.includes(fixture.pull.head.sha)(path)
            ? "2026-11-10T02:46:04Z"
            : Str.includes(fixture.root)(path)
              ? "2026-11-10T02:24:10Z"
              : "2026-11-10T02:54:20Z",
      },
    ],
  },
});
const rewriteTimelineAnswer = (fixture: RewriteWindowFixture, failure: string): GithubAnswer => ({
  body: failure === "missing-id" ? A.map(fixture.timeline, (row) => ({ ...row, commit_id: null })) : fixture.timeline,
});
const rewritePullAnswer = (fixture: RewriteWindowFixture, failure: string): GithubAnswer => ({
  body: restPullRequest({
    ...fixture.pull,
    head: { ...fixture.pull.head, sha: failure === "racing-head" ? "racing" : fixture.pull.head.sha },
  }),
});
const rewriteWindowGithub = (fixture: RewriteWindowFixture, failure = "") =>
  recordedGithub((call) => {
    if (Str.endsWith("/timeline")(call.path)) return rewriteTimelineAnswer(fixture, failure);
    if (call.path === "{repo}/activity") return rewriteActivityAnswer(fixture, failure);
    if (Str.endsWith("/check-suites")(call.path)) return rewriteSuiteAnswer(fixture, failure, call.path);
    if (call.path === `{repo}/pulls/${fixture.pull.number}`) return rewritePullAnswer(fixture, failure);
    return undefined;
  });

it.layer(yeetRealGitTestLayer, {
  timeout: "120 seconds",
})("recorded rewrite window", (it) => {
  for (const fixture of rewriteWindowFixtures) {
    it.effect(`carries #${fixture.pull.number} from its recorded ready instant`, () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(millis("2026-11-10T03:00:00Z"));
        const github = rewriteWindowGithub(fixture);
        const classifier = yield* Layer.build(unchangedClassifier);
        const result = yield* readYeetReviewWindow({
          prNumber: fixture.pull.number,
          headSha: fixture.pull.head.sha,
        }).pipe(github.provide, Effect.provideContext(classifier), noOverride);
        expect(result).toMatchObject({ _tag: "elapsed", anchor: "ready-for-review", anchoredAt: fixture.ready });
        if (result._tag !== "unknown") {
          expect(O.getOrThrow(result.carried)).toEqual({ rewrites: 2, merges: 0, rootSha: fixture.root });
          expect(DateTime.formatIso(DateTime.add(instant(result.anchoredAt), { minutes: 20 }))).toBe(fixture.elapsed);
        }
      })
    );
  }
  it.effect("uses a supplied pull without re-reading it", () =>
    Effect.gen(function* () {
      const scenario = yield* rewriteWindowScenario();
      const pull = yield* GithubRest.use((rest) => rest.pullRequest(3050)).pipe(scenario.github.provide);
      expect(A.filter(scenario.github.calls, (call) => call.path === "{repo}/pulls/3050")).toHaveLength(1);
      const classifierContext = yield* Layer.build(YeetHeadMoveClassifier.layer(scenario.s.root));
      const result = yield* readYeetReviewWindow({ ...scenario.target, pull }).pipe(
        scenario.github.provide,
        Effect.provideContext(classifierContext),
        noOverride
      );
      if (result._tag !== "unknown")
        assertSome(
          O.map(result.carried, (carry) => carry.rootSha),
          scenario.s.l2
        );
      const racing = yield* readYeetReviewWindow({
        ...scenario.target,
        pull: GithubPullRequestRecord.make({ ...pull, headSha: "racing" }),
      }).pipe(scenario.github.provide, Effect.provideContext(classifierContext), noOverride);
      expect(racing._tag).toBe("open");
      assertUncarried(racing);
      expect(A.filter(scenario.github.calls, (call) => call.path === "{repo}/pulls/3050")).toHaveLength(1);
    })
  );
  it.effect("restarts a carried-looking lane rebase pushed ten minutes after committing", () =>
    Effect.gen(function* () {
      const fixture = O.getOrThrow(A.head(rewriteWindowFixtures));
      const classifier = timedClassifier((sha) =>
        O.map(recordedCommitterInstant(sha), (at) => DateTime.subtract(at, { minutes: 10 }))
      );
      const classifierContext = yield* Layer.build(classifier);
      const result = yield* readYeetReviewWindow({
        prNumber: fixture.pull.number,
        headSha: fixture.pull.head.sha,
      }).pipe(rewriteWindowGithub(fixture).provide, Effect.provideContext(classifierContext), noOverride);
      expect(result).toMatchObject({ _tag: "open", anchoredAt: "2026-11-10T02:54:20.000Z" });
      if (result._tag !== "unknown") assertNone(result.carried);
    })
  );
  it.effect("a force-push back to a known commit carries when proven, using the later root activity", () =>
    Effect.gen(function* () {
      const fixture = O.getOrThrow(A.head(rewriteWindowFixtures));
      yield* TestClock.setTime(millis("2026-11-10T02:50:00Z"));
      const rootAt = "2026-11-10T02:40:00Z";
      const github = recordedGithub((call) => {
        if (call.path === "{repo}/activity")
          return {
            body: A.map(fixture.activity, (row) => (row.after === fixture.root ? { ...row, timestamp: rootAt } : row)),
          };
        if (Str.endsWith("/timeline")(call.path)) return rewriteTimelineAnswer(fixture, "");
        if (Str.endsWith("/check-suites")(call.path))
          return {
            body: {
              check_suites: [
                { created_at: Str.includes(fixture.root)(call.path) ? "2026-11-10T02:24:10Z" : "2026-11-10T02:20:00Z" },
              ],
            },
          };
        if (call.path === `{repo}/pulls/${fixture.pull.number}`) return rewritePullAnswer(fixture, "");
        return undefined;
      });
      const classifierContext = yield* Layer.build(unchangedClassifier);
      const result = yield* readYeetReviewWindow({
        prNumber: fixture.pull.number,
        headSha: fixture.pull.head.sha,
      }).pipe(github.provide, Effect.provideContext(classifierContext), noOverride);
      expect(result).toMatchObject({ _tag: "open", anchor: "head-push", anchoredAt: "2026-11-10T02:40:00.000Z" });
      if (result._tag !== "unknown")
        assertSome(result.carried, YeetReviewWindowCarry.make({ rewrites: 2, rootSha: fixture.root }));
    })
  );
  for (const failure of [
    "changed",
    "activity",
    "missing-id",
    "racing-head",
    "lagging",
    "cycle",
    "page-bound",
    "absent",
  ] as const) {
    it.effect(`restarts without carry for ${failure}`, () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(millis("2026-11-10T03:00:00Z"));
        const fixture = O.getOrThrow(A.head(rewriteWindowFixtures));
        const github = rewriteWindowGithub(fixture, failure);
        const read = readYeetReviewWindow({ prNumber: fixture.pull.number, headSha: fixture.pull.head.sha }).pipe(
          github.provide,
          noOverride
        );
        const classifier = yield* Layer.build(
          failure === "changed"
            ? layerYeetHeadMoveClassifierTest((request) =>
                YeetHeadMoveChanged.make({ ...request, change: "patch", detail: "changed fixture" })
              )
            : unchangedClassifier
        );
        const result = yield* failure === "absent" ? read : read.pipe(Effect.provideContext(classifier));
        expect(result).toMatchObject({ _tag: "open", anchor: "head-push", anchoredAt: "2026-11-10T02:54:20.000Z" });
        if (result._tag !== "unknown") assertNone(result.carried);
      })
    );
  }
});

describe("rewrite carry rendering", () => {
  it("renders the carry suffix for open and elapsed windows", () => {
    const carried = YeetReviewWindowCarry.makeOption({ rewrites: 2, rootSha: "root" });
    const anchoredAt = "2026-11-10T02:40:00.000Z";
    const open = YeetReviewWindowOpen.make({
      anchor: "head-push",
      anchoredAt,
      remainingMs: 600_000,
      windowMs: 1_200_000,
      carried,
    });
    const elapsed = YeetReviewWindowElapsed.make({ anchor: "head-push", anchoredAt, windowMs: 1_200_000, carried });
    expect(renderYeetReviewWindow(open)).toBe(
      "review window open: 10 min left (20 min after the last push at 2026-11-10T02:40:00.000Z); carried across 2 GitHub rewrite(s) from root"
    );
    expect(renderYeetReviewWindow(elapsed)).toBe(
      "review window elapsed (20 min after the last push at 2026-11-10T02:40:00.000Z); carried across 2 GitHub rewrite(s) from root"
    );
  });
});
