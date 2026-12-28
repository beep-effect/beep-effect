// Historical pre-retirement GitHub snapshots retain the former Knip context.

import { Git } from "@beep/git/Git";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { collectYeetStatus, RepoRunContext, YeetStatusSnapshotJson } from "@beep/repo-cli/test/Yeet";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, identity, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { commandArgs } from "./support/commandArgs.ts";
import { provideLegacyGh } from "./support/YeetGithub.ts";

const HEAD = "c051bba853c051bba853c051bba853c051bba853";
const link = (job: number) => `https://github.com/beep/beep/actions/runs/77/job/${job}`;

const contextFor = (root: string) =>
  RepoRunContext.make({
    base: "origin/main",
    branch: "feature/chain",
    cwd: root,
    head: "HEAD",
    originalArgv: [],
    packetDir: ".beep/yeet",
    repoRoot: root,
    turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
  });

const handle = (output: string, exitCode = 0) =>
  ChildProcessSpawner.makeHandle({
    all: Stream.make(new TextEncoder().encode(output)),
    stdout: Stream.make(new TextEncoder().encode(output)),
    stderr: Stream.empty,
    stdin: Sink.drain,
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(exitCode),
    }),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    pid: ChildProcessSpawner.ProcessId(1),
    unref: Effect.succeed(Effect.void),
  });

const pullRequestJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))({
    headRefOid: HEAD,
    id: "PR_chain",
    isDraft: false,
    labels: [{ name: "ready-for-heavy" }],
    mergeable: "MERGEABLE",
    mergeStateStatus: "BLOCKED",
    number: 1311,
    reviewDecision: null,
    state: "OPEN",
    url: "https://github.com/beep/beep/pull/1311",
  }),
  identity
);

// Two failing checks (one required), one pending, one passing.
const jsdocRatchet = {
  bucket: "fail",
  completedAt: "2026-09-25T18:26:36Z",
  link: link(1),
  name: "Check / JSDoc Ratchet",
  startedAt: "2026-09-25T18:20:01Z",
  state: "FAILURE",
  workflow: "Check",
};
// A failing check whose own text carries gh's "no checks reported" phrase.
const failingChecksJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))([
    {
      bucket: "fail",
      completedAt: "2026-09-25T18:15:00Z",
      description: "no checks reported upstream",
      link: link(9),
      name: "Check / Gate",
      startedAt: "2026-09-25T18:10:00Z",
      state: "FAILURE",
      workflow: "Check",
    },
  ]),
  identity
);

const checksJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))([
    jsdocRatchet,
    {
      bucket: "fail",
      completedAt: "0001-01-01T00:00:00Z",
      link: "",
      name: "Vercel",
      startedAt: "0001-01-01T00:00:00Z",
      state: "FAILURE",
      workflow: "",
    },
    {
      bucket: "pending",
      completedAt: "0001-01-01T00:00:00Z",
      link: link(2),
      name: "Check / Coverage",
      startedAt: "2026-09-25T18:21:00Z",
      state: "IN_PROGRESS",
      workflow: "Check",
    },
    {
      bucket: "pass",
      completedAt: "2026-09-25T18:15:00Z",
      link: link(3),
      name: "Check / Lint",
      startedAt: "2026-09-25T18:10:00Z",
      state: "SUCCESS",
      workflow: "Check",
    },
  ]),
  identity
);
const requiredChecksJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))([
    jsdocRatchet,
    {
      bucket: "pending",
      completedAt: "0001-01-01T00:00:00Z",
      link: link(2),
      name: "Check / Coverage",
      startedAt: "2026-09-25T18:21:00Z",
      state: "IN_PROGRESS",
      workflow: "Check",
    },
  ]),
  identity
);
const threadsJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))({
    data: {
      node: {
        author: { login: "author" },
        reviewThreads: {
          nodes: [
            {
              id: "PRRT_chain_1",
              isResolved: false,
              isOutdated: false,
              path: "packages/tooling/tool/cli/src/commands/Yeet/internal/Status.ts",
              line: 1317,
              resolvedBy: null,
              comments: {
                nodes: [
                  { author: { __typename: "Bot", login: "openclaw" }, body: "**P2** order matters", databaseId: 7 },
                ],
              },
              latest: {
                nodes: [
                  { author: { __typename: "Bot", login: "openclaw" }, body: "**P2** order matters", databaseId: 7 },
                ],
              },
            },
          ],
          pageInfo: { endCursor: null, hasNextPage: false },
        },
      },
    },
  }),
  identity
);
const runsJson = Result.getOrThrowWith(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown))([
    { databaseId: 77, headSha: HEAD, status: "completed", conclusion: "failure", name: "Check" },
    { databaseId: 76, headSha: Str.repeat(40)("0"), status: "completed", conclusion: "success", name: "Check" },
  ]),
  identity
);

type Invocation = { readonly command: string; readonly args: ReadonlyArray<string> };

interface GhRecorder {
  readonly events: Ref.Ref<ReadonlyArray<string>>;
  readonly inFlight: Ref.Ref<number>;
  readonly invocations: Ref.Ref<ReadonlyArray<Invocation>>;
  readonly maxInFlight: Ref.Ref<number>;
}

const makeRecorder = Effect.gen(function* () {
  return {
    invocations: yield* Ref.make<ReadonlyArray<Invocation>>([]),
    inFlight: yield* Ref.make(0),
    maxInFlight: yield* Ref.make(0),
    events: yield* Ref.make<ReadonlyArray<string>>([]),
  } satisfies GhRecorder;
});

// Canned gh stdout keyed by subcommand, plus `--required` for the filtered census.
const ghAnswers = HashMap.make(
  ["pr view", pullRequestJson],
  ["pr checks", checksJson],
  ["pr checks --required", requiredChecksJson],
  ["api graphql", threadsJson],
  ["run list", runsJson]
);

const ghRoute = (args: ReadonlyArray<string>): string =>
  A.join([...A.take(args, 2), ...A.filter(args, (arg) => arg === "--required")], " ");

const ghAnswer = (
  args: ReadonlyArray<string>,
  answers = ghAnswers,
  exitCodes = HashMap.empty<string, number>()
): ReturnType<typeof handle> =>
  handle(
    O.getOrElse(HashMap.get(answers, ghRoute(args)), () => "[]"),
    O.getOrElse(HashMap.get(exitCodes, ghRoute(args)), () => 0)
  );

// Records every subprocess; each gh call holds a slot for `latency` on the
// live clock, so the recorder's peak shows how many gh calls ran at once.
// `failCensus` makes the thread read exit 1 at once and the unfiltered census
// spawn fail only after `latency`, so the thread failure lands first in time.
const withFakeRunner = (
  recorder: GhRecorder,
  latency: Duration.Duration,
  failCensus = false,
  answers = ghAnswers,
  exitCodes = HashMap.empty<string, number>()
) =>
  flow(
    provideLegacyGh,
    Effect.provideServiceEffect(Git, Git.make),
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      // Own double: each gh spawn sleeps on the live clock and counts in-flight calls.
      // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double, reason above
      ChildProcessSpawner.make((command) => {
        if (!ChildProcess.isStandardCommand(command)) return Effect.die("unexpected pipe");
        const args = commandArgs(command);
        const record = Ref.update(recorder.invocations, A.append({ command: command.command, args }));
        if (command.command !== "gh") return record.pipe(Effect.as(handle("")));
        if (failCensus && args[0] === "api") return record.pipe(Effect.as(handle("rate limited", 1)));
        const census = args[1] === "checks" && !A.contains(args, "--required");
        return Effect.gen(function* () {
          yield* record;
          yield* Ref.update(recorder.events, A.append(`start ${A.join(A.take(args, 2), " ")}`));
          const now = yield* Ref.updateAndGet(recorder.inFlight, Num.increment);
          yield* Ref.update(recorder.maxInFlight, Num.max(now));
          // The live clock: the test clock would park the read until adjusted.
          yield* latency.pipe(Effect.sleep, TestClock.withLive);
          yield* Ref.update(recorder.inFlight, Num.decrement);
          yield* Ref.update(recorder.events, A.append(`end ${A.join(A.take(args, 2), " ")}`));
          if (failCensus && census) {
            return yield* PlatformError.systemError({
              _tag: "NotFound",
              module: "YeetStatusChainTest",
              method: "spawn",
              pathOrDescriptor: A.join(args, " "),
            });
          }
          return ghAnswer(args, answers, exitCodes);
        });
      })
    )
  );

const FileSystemLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);
const PlatformLayer = Layer.mergeAll(BunCrypto.layer, FileSystemLayer);

const tempRoot = Effect.fn("statusChainTest.tempRoot")(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.makeTempDirectoryScoped({ prefix: "yeet-status-chain-" });
});

const ghKey = (invocation: Invocation): string =>
  A.join(
    A.filter(invocation.args, (arg) => !Str.startsWith("query=")(arg)),
    " "
  );

// The snapshot collectYeetStatus wrote for this fixture BEFORE the W10 change,
// captured from the sequential implementation with the temp root replaced by
// `<root>`, the run id digest replaced by `<run>`, and createdAt at the
// TestClock epoch. The one later edit is the suggested closeout command, which
// dropped its review-bot gates after W10. RSC E additionally records the
// explicit same-repository posture while retaining the polling output contract.
const PRE_CHANGE_SNAPSHOT_JSON = A.join(
  [
    '{"base":"origin/main","branch":"feature/chain","closeout":{"detail":"no closeout artifact found for ',
    'this branch","path":"<root>/.beep/yeet/runs/feature_chain-<run>/pr-closeout.json","state":"missing"}',
    ',"createdAt":"1970-01-01T00:00:00.000Z","head":"HEAD","nextCommand":"run `bun run beep yeet closeout',
    ' --summary --require-review-comments 0`","remote":{"available":true,"checked":true,"detail":"PR #',
    '1311 OPEN","checks":[{"name":"Check / JSDoc Ratchet","outcome":"fail","required":true,"link":"https:',
    '//github.com/beep/beep/actions/runs/77/job/1","signal":{"bucket":"fail","state":"FAILURE"},"workflow',
    '":"Check","startedAt":"2026-09-25T18:20:01Z","completedAt":"2026-09-25T18:26:36Z"},{"name":"Vercel",',
    '"outcome":"fail","required":false,"link":null,"signal":{"bucket":"fail","state":"FAILURE"},"workflow',
    '":null},{"name":"Check / Coverage","outcome":"pending","required":true,"link":"https://github.com/',
    'beep/beep/actions/runs/77/job/2","signal":{"bucket":"pending","state":"IN_PROGRESS"},"workflow":"',
    'Check","startedAt":"2026-09-25T18:21:00Z"},{"name":"Check / Lint","outcome":"pass","required":false,',
    '"link":"https://github.com/beep/beep/actions/runs/77/job/3","signal":{"bucket":"pass","state":"',
    'SUCCESS"},"workflow":"Check","startedAt":"2026-09-25T18:10:00Z","completedAt":"2026-09-25T18:15:00Z"',
    '}],"checkCount":4,"failingCheckCount":2,"isDraft":false,"isCrossRepository":false,"labels":["ready-for-heavy"],"',
    'mergeStateStatus":"BLOCKED","mergeable":"MERGEABLE","number":1311,"pendingCheckCount":1,"',
    'requiredCheckCount":2,"failingRequiredCheckCount":1,"pendingRequiredCheckCount":1,"',
    'optionalCheckCount":2,"failingOptionalCheckCount":1,"pendingOptionalCheckCount":0,"',
    'unresolvedReviewThreadCount":1,"unresolvedReviewThreads":["PRRT_chain_1 (packages/tooling/tool/cli/',
    'src/commands/Yeet/internal/Status.ts)"],"unresolvedThreads":[{"threadId":"PRRT_chain_1","author":"',
    'openclaw","excerpt":"P2 order matters","path":"packages/tooling/tool/cli/src/commands/Yeet/internal/',
    'Status.ts","line":1317,"commentDatabaseId":7}],"followUpThreadCount":0,"followUpThreads":[],"',
    'acknowledgedThreadCount":0,"acknowledgedThreads":[],"headSha":"',
    'c051bba853c051bba853c051bba853c051bba853","rerunFailedCommand":"gh run view 77 --json jobs --jq \'.',
    'jobs[] | select(.conclusion | IN(\\"failure\\", \\"timed_out\\", \\"cancelled\\")) | [.databaseId, .name] | @tsv\'","rerunFailedDecision":"',
    "same-SHA red detected for Check; rerun one job with `gh run rerun --job <databaseId>`, never `--",
    'failed`","state":"OPEN","url":"https://github.com/beep/beep/pull/1311"},"runId":"feature_chain-<run>',
    '","schemaVersion":"yeet-status/v1","statusPath":"<root>/.beep/yeet/runs/feature_chain-<run>/status.',
    'json","verdict":{"detail":"no verdict artifact found for this branch","path":"<root>/.beep/yeet/runs',
    '/feature_chain-<run>/verdict.json","state":"missing"},"worktree":{"clean":true,"staged":0,"unstaged"',
    ':0,"untracked":0},"mergeReady":{"ready":false,"failing":"closeout-run","criteria":{"prOpen":true,"',
    'notDraft":true,"closeoutRun":false,"requiredChecksGreen":false,"threadsResolved":false,"mergeable":',
    'true,"mergeStateAcceptable":false,"reviewDecisionAcceptable":true,"reviewWindowElapsed":false}},"staleGates":[],"unprovenGates":',
    '[{"status":"unproven","gateId":"coverage-regression","detail":"standards/coverage.regression-',
    'baseline.jsonc does not exist"},{"status":"unproven","gateId":"jsdoc-totals-ratchet","detail":"',
    'standards/jsdoc-totals.regression-baseline.jsonc does not exist"},{"status":"unproven","gateId":"',
    'knip-ratchet","detail":"standards/knip.regression-baseline.jsonc does not exist"},{"status":"',
    'unproven","gateId":"test-typecheck-blindspot","detail":"standards/test-typecheck.blindspot-baseline.',
    'jsonc does not exist"},{"status":"unproven","gateId":"jsdoc-documentation-inventory","',
    'detail":".beep/ci/jsdoc-documentation.inventory.jsonc does not exist"},{"status":"unproven","gateId',
    '":"fallow-health","detail":"standards/fallow.health.regression-baseline.jsonc does not exist"}]}',
  ],
  ""
);

it.layer(PlatformLayer, { timeout: "30 seconds" })("yeet status chain (W10)", (it) => {
  for (const route of ["pr checks", "pr checks --required"])
    it.effect(`retains an unreadable ${route} response as a typed remote failure`, () =>
      Effect.gen(function* () {
        const root = yield* tempRoot();
        const recorder = yield* makeRecorder;
        const snapshot = yield* collectYeetStatus(contextFor(root), true).pipe(
          withFakeRunner(recorder, Duration.zero, false, HashMap.set(ghAnswers, route, "API rate limit exceeded"))
        );
        expect(snapshot.remote.available).toBe(true);
        assertSome(
          O.map(snapshot.remote.readFailure, (error) => error.message),
          "Failed to read the complete pull request check census."
        );
        expect(route === "pr checks" ? snapshot.remote.checkCount : snapshot.remote.requiredCheckCount).toBeUndefined();
      })
    );
  it.effect("keeps a successfully decoded empty check census outside the read-failure budget", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const answers = ghAnswers.pipe(HashMap.set("pr checks", "[]"), HashMap.set("pr checks --required", "[]"));
      const snapshot = yield* collectYeetStatus(contextFor(root), true).pipe(
        withFakeRunner(recorder, Duration.zero, false, answers)
      );
      assertNone(snapshot.remote.readFailure);
      expect(snapshot.remote.checkCount).toBe(0);
      expect(snapshot.remote.requiredCheckCount).toBe(0);
    })
  );
  it.effect("reads gh's textual no-checks answers as an empty census, not a read failure", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const answers = ghAnswers.pipe(
        HashMap.set("pr checks", "no checks reported on the 'feat/chain' branch"),
        HashMap.set("pr checks --required", "no required checks reported on the 'feat/chain' branch")
      );
      const exitCodes = HashMap.make(["pr checks", 1], ["pr checks --required", 1]);
      const snapshot = yield* collectYeetStatus(contextFor(root), true).pipe(
        withFakeRunner(recorder, Duration.zero, false, answers, exitCodes)
      );
      assertNone(snapshot.remote.readFailure);
      expect(snapshot.remote.checkCount).toBe(0);
      expect(snapshot.remote.requiredCheckCount).toBe(0);
    })
  );
  it.effect("keeps a failing check list whose text says no checks reported", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const answers = ghAnswers.pipe(
        HashMap.set("pr checks", failingChecksJson),
        HashMap.set("pr checks --required", failingChecksJson)
      );
      const exitCodes = HashMap.make(["pr checks", 1], ["pr checks --required", 1]);
      const snapshot = yield* collectYeetStatus(contextFor(root), true).pipe(
        withFakeRunner(recorder, Duration.zero, false, answers, exitCodes)
      );
      assertNone(snapshot.remote.readFailure);
      expect(snapshot.remote.checkCount).toBe(1);
      expect(snapshot.remote.failingRequiredCheckCount).toBe(1);
    })
  );
  it.effect("reads a red Gate as skipped on a draft and as failing on a ready pull request", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const checksWith = (names: ReadonlyArray<string>) =>
        A.join(
          [
            "[",
            A.join(
              A.map(names, (name) => `{"bucket":"fail","name":"${name}","state":"FAILURE"}`),
              ","
            ),
            "]",
          ],
          ""
        );
      const failingRequired = (names: ReadonlyArray<string>, draft: boolean, required = names) =>
        collectYeetStatus(contextFor(root), true).pipe(
          withFakeRunner(
            recorder,
            Duration.zero,
            false,
            pipe(
              ghAnswers,
              HashMap.set("pr view", Str.replace('"isDraft":false', `"isDraft":${draft}`)(pullRequestJson)),
              HashMap.set("pr checks", checksWith(names)),
              HashMap.set("pr checks --required", checksWith(required))
            )
          ),
          Effect.map(({ remote }) => ({
            count: remote.failingRequiredCheckCount,
            names: A.map(
              A.filter(remote.checks, (check) => check.outcome === "fail"),
              (check) => check.name
            ),
          }))
        );
      const gateOnDraft = yield* failingRequired(["Gate"], true);
      const gateAndLintOnDraft = yield* failingRequired(["Gate", "Lint"], true);
      const gateOnReady = yield* failingRequired(["Gate"], false);
      const onlyGateRequired = ["Gate"];
      const sastOnDraft = yield* failingRequired(["Gate", "SAST", "Property Laws"], true, onlyGateRequired);
      const sastOnReady = yield* failingRequired(["Gate", "SAST"], false, onlyGateRequired);
      expect(sastOnDraft).toEqual({ count: 1, names: ["SAST", "Property Laws"] });
      expect(sastOnReady).toEqual({ count: 1, names: ["Gate", "SAST"] });
      expect(gateOnDraft).toEqual({ count: 0, names: [] });
      expect(gateAndLintOnDraft).toEqual({ count: 1, names: ["Lint"] });
      expect(gateOnReady).toEqual({ count: 1, names: ["Gate"] });
    })
  );
  it.effect("preserves the sequential snapshot after projecting out the retired gates", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const snapshot = yield* collectYeetStatus(contextFor(root), true).pipe(withFakeRunner(recorder, Duration.zero));
      const encoded = yield* YeetStatusSnapshotJson.encode(snapshot);
      const json = pipe(
        encoded,
        Str.replaceAll(root, "<root>"),
        Str.replaceAll(/feature_chain-[0-9a-f]{12}/gu, "feature_chain-<run>")
      );
      // The historical byte fixture contains normalized <root>/<run> placeholders,
      // so it is comparison text rather than a decodable live status DTO.
      const retiredGates = [
        ["knip-ratchet", "standards/knip.regression-baseline.jsonc"],
        ["jsdoc-totals-ratchet", "standards/jsdoc-totals.regression-baseline.jsonc"],
        ["jsdoc-documentation-inventory", ".beep/ci/jsdoc-documentation.inventory.jsonc"],
      ] as const;
      const expected = A.reduce(retiredGates, PRE_CHANGE_SNAPSHOT_JSON, (json, [gateId, file]) =>
        Str.replace(`{"status":"unproven","gateId":"${gateId}","detail":"${file} does not exist"},`, "")(json)
      );
      expect(json).toBe(expected);
      // The fixture's rows: one required red, one optional red, one thread.
      expect(snapshot.remote.failingRequiredCheckCount).toBe(1);
      expect(snapshot.remote.failingOptionalCheckCount).toBe(1);
      expect(snapshot.remote.unresolvedReviewThreadCount).toBe(1);
    })
  );

  // Before W10: 12 subprocesses per poll (7 git + 5 gh), gh peak concurrency 1,
  // five gh round-trips deep. After: the same 12, gh peak 4, two round-trips deep.
  it.effect("spawns the same 12 subprocesses per poll but runs the four post-view gh reads at once", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      const latency = Duration.millis(150);
      yield* collectYeetStatus(contextFor(root), true).pipe(withFakeRunner(recorder, latency));
      const invocations = yield* Ref.get(recorder.invocations);
      const gh = A.filter(invocations, (invocation) => invocation.command === "gh");
      const peak = yield* Ref.get(recorder.maxInFlight);

      expect(A.length(invocations)).toBe(12);
      expect(A.length(gh)).toBe(5);
      expect(A.length(invocations) - A.length(gh)).toBe(7);
      expect(A.map(A.take(gh, 1), ghKey)).toStrictEqual([
        "pr view --json id,number,url,state,baseRefName,mergeable,mergeStateStatus,isDraft,isCrossRepository,reviewDecision,headRefOid,labels,title,body",
      ]);
      expect(A.sort(A.map(A.drop(gh, 1), ghKey), Order.String)).toStrictEqual([
        "api graphql -f -F id=PR_chain",
        "pr checks --json name,state,bucket,link,workflow,completedAt,startedAt,description",
        "pr checks --required --json name,state,bucket,link,workflow,completedAt,startedAt,description",
        "run list --branch feature/chain --limit 20 --json databaseId,headSha,status,conclusion,name,event",
      ]);
      // Two round-trips deep: the view starts and ends alone, then the other
      // four all start before any of them ends. The sequential chain
      // alternated start/end five times with a peak of 1.
      const events = yield* Ref.get(recorder.events);
      expect(A.take(events, 2)).toStrictEqual(["start pr view", "end pr view"]);
      expect(A.every(A.take(A.drop(events, 2), 4), Str.startsWith("start "))).toBe(true);
      expect(A.every(A.drop(events, 6), Str.startsWith("end "))).toBe(true);
      expect(peak).toBe(4);
    })
  );

  it.effect("still names the first failing read in the old sequential order", () =>
    Effect.gen(function* () {
      const root = yield* tempRoot();
      const recorder = yield* makeRecorder;
      // The census spawn fails and so does the thread read, which fails first
      // in time; the sequential chain reported the census failure, and so
      // must the concurrent one.
      const error = yield* collectYeetStatus(contextFor(root), true).pipe(
        withFakeRunner(recorder, Duration.millis(100), true),
        Effect.flip
      );
      expect(error.message).toBe("Failed to inspect PR checks for yeet status.");
    })
  );
});
