import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  AccountRef,
  AccountsBoardLayout,
  AccountsError,
  AccountsStatusReport,
  AccountsUsage,
  AccountUsage,
  AccountUsageOutcome,
  layerAccountsUsageLive,
  loadAccountsReport,
  nextClaudePollAt,
  renderAccountsBoard,
  reportAfter,
  T3Refresh,
  UsageWindow,
} from "@beep/repo-cli/test/Accounts";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import type { SpawnScript } from "@beep/commands/ScriptedSpawner";
import type { AccountsProgress } from "@beep/repo-cli/test/Accounts";

const start = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");
const minutesAgo = (minutes: number) => DateTime.subtract(start, { minutes });
const inMinutes = (minutes: number) => DateTime.add(start, { minutes });

const login = (provider: string, label = "me@example.com") =>
  AccountRef.make({ provider, label, source: `/auth/${provider}-${label}.json` });

const read = (account: AccountRef, usedPercent: number, asOf?: DateTime.Utc) =>
  AccountUsage.make({
    account,
    outcome: AccountUsageOutcome.cases.Ok.make({
      identity: O.some(account.label),
      plan: O.none(),
      windows: [
        UsageWindow.make({
          kind: "weekly",
          scope: O.none(),
          usedPercent,
          resetsAt: O.some(DateTime.add(start, { days: 3 })),
        }),
      ],
      credits: [],
      limitResets: O.none(),
      asOf: O.fromUndefinedOr(asOf),
    }),
  });

const t3Reading = (usedPercent: number, asOf: DateTime.Utc, provider = "claude") =>
  read(AccountRef.make({ ...login(provider), source: `/t3/${provider}.json`, origin: "t3" }), usedPercent, asOf);

const failed = (account: AccountRef, detail: string) =>
  AccountUsage.make({ account, outcome: AccountUsageOutcome.cases.Failed.make({ detail }) });

const rejected = (account: AccountRef) =>
  Effect.succeed(
    AccountUsage.make({ account, outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "HTTP 401" }) })
  );

const offline = Effect.fail(AccountsError.make({ reason: "usage", message: "it is not running" }));

const rowsOf = (report: AccountsStatusReport) =>
  A.map(
    A.flatMap(report.groups, (group) => group.rows),
    ({ availability, usage }) => ({
      provider: usage.account.provider,
      availability,
      used: AccountUsageOutcome.match(usage.outcome, {
        Ok: ({ windows }) => windows[0]?.usedPercent,
        NeedsLogin: () => undefined,
        Failed: () => undefined,
      }),
    })
  );

interface Fixture {
  readonly answer?: (account: AccountRef) => Effect.Effect<AccountUsage>;
  readonly files?: ReadonlyArray<AccountUsage>;
  readonly logins?: ReadonlyArray<AccountRef>;
  readonly pollTakes?: Duration.Input;
  readonly refresh?: (files: Ref.Ref<ReadonlyArray<AccountUsage>>) => Effect.Effect<void, AccountsError>;
}

const writeAfterAnswering = (rows: ReadonlyArray<AccountUsage>) => (files: Ref.Ref<ReadonlyArray<AccountUsage>>) =>
  Effect.sleep("350 millis").pipe(Effect.andThen(Ref.set(files, rows)), Effect.forkDetach, Effect.asVoid);

const makeHost = Effect.fnUntraced(function* ({
  answer = (account) => Effect.succeed(read(account, 50)),
  files = [],
  logins = [],
  pollTakes = 0,
  refresh,
}: Fixture) {
  yield* start.pipe(DateTime.toEpochMillis, TestClock.setTime);
  const written = yield* Ref.make(files);
  const log = yield* Ref.make(A.empty<string>());
  const note = (entry: string) => Ref.update(log, A.append(entry));
  const usage = AccountsUsage.of({
    accounts: Effect.succeed(logins),
    poll: Effect.fn("AccountsUsage.poll")(function* (account: AccountRef) {
      yield* note(`poll ${account.provider}`);
      yield* Effect.sleep(pollTakes);
      return yield* answer(account);
    }),
    snapshots: Ref.get(written),
    signedIn: Effect.succeed([]),
    ...(refresh === undefined
      ? {}
      : {
          refreshT3: note("ask T3").pipe(Effect.andThen(refresh(written)), Effect.andThen(note("T3 answered"))),
        }),
  });
  const load = Effect.fn("load")(function* (
    previous: O.Option<AccountsStatusReport>,
    onProgress?: Parameters<typeof loadAccountsReport>[1]
  ) {
    const loading = yield* loadAccountsReport(previous, onProgress).pipe(
      Effect.provideService(AccountsUsage, usage),
      Effect.forkChild
    );
    yield* TestClock.adjust("10 seconds");
    return yield* Fiber.join(loading);
  });
  const takeLog = Ref.getAndSet(log, []);
  const expectAsks = (times: number) =>
    Effect.map(takeLog, (entries) => expect(A.filter(entries, (entry) => entry === "ask T3")).toHaveLength(times));
  const expectLog = (entries: ReadonlyArray<string>) => Effect.map(takeLog, (seen) => expect(seen).toEqual(entries));
  return { expectAsks, expectLog, load, written };
});

describe("asking T3 Code to read its accounts again", () => {
  it.effect("asks when a reading it took is due, and ranks the account on the new one", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, minutesAgo(11))],
        refresh: (files) => Ref.set(files, [t3Reading(35, start)]),
      });
      const report = yield* host.load(O.none());
      expect(rowsOf(report)).toEqual([{ provider: "claude", availability: "ready", used: 35 }]);
      expect(report.t3Refresh).toEqual({ askedAt: start });
    })
  );

  it.effect("polls other providers meanwhile, and spares a Claude login T3 Code has just read", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, minutesAgo(11))],
        logins: [login("claude"), login("codex")],
        refresh: (files) =>
          Effect.sleep("2 seconds").pipe(
            Effect.andThen(DateTime.now),
            Effect.flatMap((at) => Ref.set(files, [t3Reading(35, at)]))
          ),
      });
      const report = yield* host.load(O.none());
      yield* host.expectLog(["ask T3", "poll codex", "T3 answered"]);
      expect(rowsOf(report)).toEqual([
        { provider: "claude", availability: "ready", used: 35 },
        { provider: "codex", availability: "ready", used: 50 },
      ]);
    })
  );

  it.effect("waits for the files T3 Code writes after it has answered", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, minutesAgo(11))],
        refresh: writeAfterAnswering([t3Reading(35, start)]),
      });
      const report = yield* host.load(O.none());
      expect(rowsOf(report)).toEqual([{ provider: "claude", availability: "ready", used: 35 }]);
    })
  );

  it.effect("waits for a file T3 Code could not read before, not only for an old one", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [failed(t3Reading(0, start).account, "offline")],
        refresh: writeAfterAnswering([t3Reading(35, start)]),
      });
      const report = yield* host.load(O.none());
      expect(rowsOf(report)).toEqual([{ provider: "claude", availability: "ready", used: 35 }]);
      expect(report.t3Refresh).toEqual({ askedAt: start });
    })
  );

  it.effect("records an answer that brought no newer reading", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({ files: [t3Reading(10, minutesAgo(11))], refresh: () => Effect.void });
      const report = yield* host.load(O.none());
      expect(report.t3Refresh).toEqual({
        askedAt: start,
        failure: "it answered without a newer reading",
        leftOld: ["/t3/claude.json"],
      });
    })
  );

  it.effect("names on the board only accounts whose own usage file T3 Code left old", () =>
    Effect.gen(function* () {
      const saidBy = (report: AccountsStatusReport) =>
        A.findFirst(
          Str.split(
            renderAccountsBoard(report, AccountsBoardLayout.make({ width: 120, color: false, status: "" })),
            "\n"
          ),
          Str.includes("Asked T3 Code")
        );
      const codex = t3Reading(10, minutesAgo(20), "codex");
      const claude = t3Reading(10, minutesAgo(60)).account;
      const onlyCodex = " Asked T3 Code about Codex me@example.com: it is not running";
      const both = " Asked T3 Code about Claude me@example.com, Codex me@example.com: it is not running";
      const refresh = () => offline;
      const isDown = (account: AccountRef) => Effect.succeed(failed(account, "HTTP 429"));

      const removed = yield* makeHost({ files: [codex, t3Reading(10, minutesAgo(60))], refresh });
      const before = yield* removed.load(O.none());
      assertSome(saidBy(before), both);
      yield* Ref.set(removed.written, [codex]);
      yield* removed.expectAsks(1);
      const after = yield* removed.load(O.some(before));
      yield* removed.expectAsks(0);
      expect(rowsOf(after)).toHaveLength(2);
      assertSome(saidBy(after), onlyCodex);
      yield* TestClock.adjust("5 minutes");
      const askedAgain = yield* removed.load(O.some(after));
      yield* removed.expectAsks(1);
      expect(rowsOf(askedAgain)).toHaveLength(2);
      assertSome(saidBy(askedAgain), onlyCodex);

      const twins = [login("claude"), { ...login("claude"), source: "/auth/claude-twin.json" }];
      const proxyOnly = yield* makeHost({ files: [codex], logins: twins, answer: isDown, refresh });
      const setupToken = AccountUsage.make({
        account: claude,
        outcome: AccountUsageOutcome.cases.Failed.make({ reason: "unsupported", detail: "setup token" }),
      });
      const withToken = yield* makeHost({
        files: [codex, setupToken],
        logins: [login("claude")],
        answer: isDown,
        refresh,
      });
      for (const host of [proxyOnly, withToken]) {
        const report = yield* host.load(O.none());
        assertSome(saidBy(report), onlyCodex);
      }

      const collected = read(
        AccountRef.make({ ...login("claude"), source: "/snapshots/claude.json" }),
        5,
        minutesAgo(30)
      );
      const unread = yield* makeHost({ files: [codex, collected, failed(claude, "offline")], refresh });
      const report = yield* unread.load(O.none());
      assertSome(saidBy(report), both);
    })
  );

  it.effect("asks for a reading of any age, because an idle host has only old ones", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, DateTime.subtract(start, { days: 30 }))],
        refresh: (files) => Ref.set(files, [t3Reading(35, start)]),
      });
      const report = yield* host.load(O.none());
      expect(rowsOf(report)).toEqual([{ provider: "claude", availability: "ready", used: 35 }]);
    })
  );

  it.effect("keeps saying why a reading is old while neither T3 Code nor the login answers", () =>
    Effect.gen(function* () {
      for (const provider of ["claude", "codex"]) {
        const host = yield* makeHost({
          files: [t3Reading(10, minutesAgo(11), provider)],
          logins: [login(provider)],
          answer: (account) => Effect.succeed(failed(account, "HTTP 429")),
          refresh: () => offline,
        });
        const seen = yield* Ref.make(O.none<AccountsStatusReport>());
        for (const poll of A.range(1, 7)) {
          const report = yield* Ref.get(seen).pipe(Effect.flatMap((previous) => host.load(previous)));
          const row = report.groups[0]?.rows[0];
          expect(
            [row?.availability, row?.usage.account.origin, row?.usage.lastFailure, report.t3Refresh?.failure],
            `${provider}, poll ${poll}`
          ).toEqual(["unknown", "t3", "HTTP 429", "it is not running"]);
          yield* Ref.set(seen, O.some(report));
          yield* TestClock.adjust("50 seconds");
        }
      }
    })
  );

  it.effect("says why the newest source failed when an older one of the account can still be read", () =>
    Effect.gen(function* () {
      const collected = read(
        AccountRef.make({ ...login("cursor"), source: "/snapshots/cursor.json" }),
        5,
        minutesAgo(20)
      );
      const reasonsOf = (report: AccountsStatusReport) =>
        A.map(
          A.flatMap(report.groups, ({ rows }) => rows),
          ({ availability, usage }) => [availability, usage.lastFailure]
        );

      const answers = yield* Ref.make(true);
      const codex = yield* makeHost({
        files: [t3Reading(10, minutesAgo(10), "codex")],
        logins: [login("codex")],
        answer: (account) =>
          Effect.map(Ref.get(answers), (isUp) => (isUp ? read(account, 50) : failed(account, "HTTP 503"))),
      });
      const up = yield* codex.load(O.none());
      yield* Ref.set(answers, false);
      const alone = yield* codex.load(O.none());
      yield* TestClock.adjust("10 minutes");
      const after = yield* codex.load(O.some(up));
      expect(A.map([up, alone, after], reasonsOf)).toEqual([
        [["ready", undefined]],
        [["unknown", "HTTP 503"]],
        [["unknown", "HTTP 503"]],
      ]);

      const cursor = yield* makeHost({ files: [t3Reading(10, start, "cursor"), collected] });
      const first = yield* cursor.load(O.none());
      yield* Ref.set(cursor.written, [failed(t3Reading(0, start, "cursor").account, "unavailable"), collected]);
      yield* TestClock.adjust("10 minutes");
      const second = yield* cursor.load(O.some(first));
      const fresh = yield* cursor.load(O.none());
      expect(A.map([first, second, fresh], reasonsOf)).toEqual([
        [["ready", undefined]],
        [["unknown", "unavailable"]],
        [["unknown", "unavailable"]],
      ]);
    })
  );

  it.effect("keeps an old Claude reading's reason between polls of a login that was rejected", () =>
    Effect.gen(function* () {
      const everyMinute = Effect.fnUntraced(function* (
        before: AccountUsage,
        after: AccountUsage,
        noteOf: (usage: AccountUsage) => unknown
      ) {
        const host = yield* makeHost({ files: [before], logins: [login("claude")], answer: rejected });
        const seen = yield* Ref.make(O.none<AccountsStatusReport>());
        return yield* Effect.forEach(
          A.range(0, 6),
          () =>
            Effect.gen(function* () {
              const report = yield* Ref.get(seen).pipe(Effect.flatMap((previous) => host.load(previous)));
              yield* Ref.set(seen, O.some(report));
              yield* Ref.set(host.written, [after]);
              yield* TestClock.adjust("50 seconds");
              return A.map(
                A.flatMap(report.groups, ({ rows }) => rows),
                ({ availability, usage }) => [availability, noteOf(usage)]
              );
            }),
          { concurrency: 1 }
        );
      });

      const own = t3Reading(10, minutesAgo(6));
      const unread = yield* everyMinute(own, failed(own.account, "unavailable"), ({ lastFailure }) => lastFailure);
      expect(unread).toEqual([
        [["ready", undefined]],
        [["ready", "unavailable"]],
        ...A.replicate([["unknown", "unavailable"]], 5),
      ]);

      const collected = read(
        AccountRef.make({ ...login("claude"), source: "/snapshots/claude.json" }),
        5,
        minutesAgo(60)
      );
      const alone = yield* everyMinute(collected, collected, ({ collectorOnly }) => collectorOnly);
      expect(alone).toEqual(A.replicate([["unknown", true]], 7));
    })
  );

  it("keeps the last time T3 Code was asked when an older poll is stored over a newer one", () => {
    const reportAt = (generatedAt: DateTime.Utc, askedAt?: DateTime.Utc) =>
      AccountsStatusReport.make({
        generatedAt,
        groups: [],
        ...(askedAt === undefined ? {} : { t3Refresh: T3Refresh.make({ askedAt }) }),
      });
    const askKept = (report: AccountsStatusReport, previous: AccountsStatusReport) =>
      reportAfter(report, previous).t3Refresh?.askedAt;
    const newer = reportAt(inMinutes(4), inMinutes(4));
    expect(askKept(reportAt(inMinutes(5), start), newer)).toEqual(inMinutes(4));
    expect(askKept(reportAt(inMinutes(5)), newer)).toEqual(inMinutes(4));
    expect(askKept(reportAt(inMinutes(5), inMinutes(5)), newer)).toEqual(inMinutes(5));
    expect(askKept(reportAt(inMinutes(5), start), reportAt(inMinutes(4), inMinutes(600)))).toEqual(start);
  });

  it.effect("polls the Claude login itself when T3 Code refuses, and records why it did", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, minutesAgo(11))],
        logins: [login("claude")],
        refresh: () => offline,
      });
      const report = yield* host.load(O.none());
      yield* host.expectLog(["ask T3", "poll claude"]);
      expect(rowsOf(report)).toEqual([{ provider: "claude", availability: "ready", used: 50 }]);
      expect(report.t3Refresh).toEqual({
        askedAt: start,
        failure: "it is not running",
        leftOld: ["/t3/claude.json"],
      });
    })
  );

  it.effect("leaves T3 Code alone while its readings are under five minutes old, or it has none", () =>
    Effect.gen(function* () {
      const collected = read(login("cursor"), 5, minutesAgo(600));
      for (const files of [[t3Reading(10, minutesAgo(4))], [collected], []]) {
        const host = yield* makeHost({ files, refresh: () => Effect.void });
        const report = yield* host.load(O.none());
        yield* host.expectAsks(0);
        expect(report.t3Refresh).toBeUndefined();
      }
    })
  );

  it.effect("asks for a file it could not read, but never for a sign-in without usage", () =>
    Effect.gen(function* () {
      const account = t3Reading(0, start).account;
      const unsupported = AccountUsage.make({
        account,
        outcome: AccountUsageOutcome.cases.Failed.make({ reason: "unsupported", detail: "setup token" }),
      });
      for (const [file, times] of [
        [failed(account, "offline"), 1],
        [unsupported, 0],
      ] as const) {
        const host = yield* makeHost({ files: [file], refresh: () => Effect.void });
        yield* host.load(O.none());
        yield* host.expectAsks(times);
      }
    })
  );

  it.effect("asks again after five minutes, or at once for a reading that came due since", () =>
    Effect.gen(function* () {
      const old = t3Reading(10, minutesAgo(11));
      const host = yield* makeHost({ files: [old], refresh: () => Effect.void });
      const first = yield* host.load(O.none());
      yield* host.expectAsks(1);

      yield* TestClock.adjust("1 minute");
      const second = yield* host.load(O.some(first));
      yield* host.expectAsks(0);
      expect(second.t3Refresh).toEqual(first.t3Refresh);

      yield* Ref.set(host.written, [old, t3Reading(20, minutesAgo(3.5), "codex")]);
      yield* TestClock.adjust("20 seconds");
      const third = yield* host.load(O.some(second));
      yield* host.expectAsks(1);

      yield* TestClock.adjust("4 minutes");
      yield* host.load(O.some(third));
      yield* host.expectAsks(0);
      yield* TestClock.adjust("1 minute");
      yield* host.load(O.some(third));
      yield* host.expectAsks(1);
    })
  );

  it.effect("asks again when the clock was set back past the last ask", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({ files: [t3Reading(10, minutesAgo(11))], refresh: () => Effect.void });
      const report = yield* host.load(O.none());
      yield* host.expectAsks(1);
      const ahead = { ...report, t3Refresh: { askedAt: DateTime.add(start, { days: 1 }) } };
      yield* host.load(O.some(ahead as AccountsStatusReport));
      yield* host.expectAsks(1);
    })
  );
});

describe("progress of a refresh", () => {
  it.effect("reports after every answer, naming who is waited for and keeping their last rows", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({
        files: [t3Reading(10, minutesAgo(11))],
        logins: [login("claude"), login("codex")],
        pollTakes: "1 second",
        refresh: () => Effect.sleep("3 seconds").pipe(Effect.andThen(offline)),
      });
      const previous = yield* host.load(O.none());
      yield* TestClock.adjust("6 minutes");
      const seen = yield* Ref.make(A.empty<AccountsProgress>());
      yield* host.load(O.some(previous), (progress) => Ref.update(seen, A.append(progress)));
      const progress = yield* Ref.get(seen);
      expect(A.map(progress, ({ waiting }) => waiting)).toEqual([
        ["claude", "codex", "t3"],
        ["claude", "t3"],
        ["claude"],
        [],
      ]);
      for (const { report } of progress)
        expect(A.map(rowsOf(report), ({ provider, used }) => [provider, used])).toEqual([
          ["claude", 50],
          ["codex", 50],
        ]);
    })
  );

  it.effect("remembers why an account's last read failed, until one succeeds", () =>
    Effect.gen(function* () {
      const codex = t3Reading(20, start, "codex");
      const host = yield* makeHost({ files: [codex] });
      const failureIn = (report: AccountsStatusReport) => report.groups[0]?.rows[0]?.usage.lastFailure;
      const first = yield* host.load(O.none());
      yield* Ref.set(host.written, [failed(codex.account, "HTTP 503")]);
      const second = yield* host.load(O.some(first));
      yield* Ref.set(host.written, [codex]);
      const third = yield* host.load(O.some(second));
      expect(A.map([first, second, third], failureIn)).toEqual([undefined, "HTTP 503", undefined]);
      expect(rowsOf(second)).toEqual([{ provider: "codex", availability: "ready", used: 20 }]);
    })
  );

  it.effect("marks an account that only a collector file knows, and no other", () =>
    Effect.gen(function* () {
      const collected = (provider: string, label: string) =>
        read(AccountRef.make({ ...login(provider, label), source: `/snapshots/${provider}-${label}.json` }), 5, start);
      const host = yield* makeHost({
        files: [collected("claude", "alone@example.com"), collected("codex", "me@example.com"), t3Reading(10, start)],
        logins: [login("codex")],
      });
      const report = yield* host.load(O.none());
      const marked = A.filter(
        A.flatMap(report.groups, (group) => group.rows),
        ({ usage }) => usage.collectorOnly === true
      );
      expect(A.map(marked, ({ usage }) => usage.account.label)).toEqual(["alone@example.com"]);
    })
  );

  it.effect("tells when Claude may be read again, and nothing once an account is due", () =>
    Effect.gen(function* () {
      const host = yield* makeHost({ files: [t3Reading(10, minutesAgo(2))] });
      const report = yield* host.load(O.none());
      assertSome(nextClaudePollAt(report, start), inMinutes(3));
      assertNone(nextClaudePollAt(report, inMinutes(3)));
      const codex = yield* makeHost({ files: [t3Reading(10, minutesAgo(2), "codex")] });
      const withoutClaude = yield* codex.load(O.none());
      assertNone(nextClaudePollAt(withoutClaude, start));
    })
  );
});

const spawnerOf = ({ layer }: ScriptedSpawner) => layer;

const keepingOutputOpen = ({ layer }: ScriptedSpawner) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.map(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
      // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double: ScriptCompletion cannot keep the output open after the exit.
      ChildProcessSpawner.make((command) =>
        Effect.map(spawner.spawn(command), (handle) =>
          ChildProcessSpawner.makeHandle({ ...handle, all: Stream.concat(handle.all, Stream.never) })
        )
      )
    )
  ).pipe(Layer.provide(layer));

const refreshOn = Effect.fnUntraced(function* (
  script: SpawnScript,
  env: Readonly<Record<string, string>> = {},
  layerOf: typeof spawnerOf = spawnerOf
) {
  const spawner = ScriptedSpawner.make(script);
  const usage = yield* Layer.build(layerAccountsUsageLive.pipe(Layer.provide(layerOf(spawner)))).pipe(
    Effect.flatMap((context) => Effect.provideContext(AccountsUsage, context)),
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make(() => Effect.die("unexpected HTTP request"))
    ),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { HOME: "/home/nobody", ...env } })
    )
  );
  return { refresh: O.fromUndefinedOr(usage.refreshT3), spawner };
});

const answerOf = Effect.fnUntraced(function* (script: SpawnScript, layerOf: typeof spawnerOf = spawnerOf) {
  const { refresh } = yield* refreshOn(script, {}, layerOf);
  const answer = yield* O.getOrThrow(refresh).pipe(
    Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "refreshed" }),
    Effect.forkChild
  );
  yield* TestClock.adjust("35 seconds");
  return yield* Fiber.join(answer);
});

const platform = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  Layer.mock(Digest.Digest)({ digest: (_algorithm, data) => Effect.succeed(data) }),
  TestClock.layer()
);

it.layer(platform, { timeout: "30 seconds" })("the t3 command", (it) => {
  it.effect("asks the server that owns the usage files", () =>
    Effect.gen(function* () {
      const { refresh, spawner } = yield* refreshOn(() => ({ stdout: "{}" }));
      yield* O.getOrThrow(refresh);
      expect(spawner.spawns).toMatchObject([
        { command: "t3", args: ["usage", "limits", "--refresh", "--base-dir", "/home/nobody/.t3"] },
      ]);
    })
  );

  it.effect("runs the command this host names, and may kill one that will not stop", () =>
    Effect.gen(function* () {
      const { refresh, spawner } = yield* refreshOn(() => ({ stdout: "{}" }), { T3CODE_CLI_PATH: "/opt/t3" });
      yield* O.getOrThrow(refresh);
      expect(A.map(spawner.spawns, ({ command }) => command)).toEqual(["/opt/t3"]);
      expect(spawner.spawns[0]?.options.forceKillAfter).toEqual(Duration.seconds(2));
    })
  );

  it.effect("is not offered when the usage files come from a directory of their own", () =>
    Effect.gen(function* () {
      const { refresh } = yield* refreshOn(() => ({}), { BEEP_T3_USAGE_DIR: "/elsewhere" });
      assertNone(refresh);
    })
  );

  it.effect("believes the exit code when something the command started keeps its output open", () =>
    Effect.gen(function* () {
      const scripts: ReadonlyArray<SpawnScript> = [
        () => ({ stdout: "{}" }),
        () => ({ stderr: "This requires a running T3 Code server", exit: 1 }),
      ];
      const answers = yield* Effect.forEach(scripts, (script) => answerOf(script, keepingOutputOpen), {
        concurrency: 1,
      });
      expect(answers).toEqual(["refreshed", "it is not running"]);
    })
  );

  it.effect("turns each refusal into words, without repeating the command's own output", () =>
    Effect.gen(function* () {
      const scripts: ReadonlyArray<SpawnScript> = [
        () => ({ stderr: "Unrecognized flag: --refresh in command t3 usage limits", exit: 1 }),
        () => ({ stderr: "This command requires a running T3 Code server", exit: 1 }),
        () => ({ stdout: "Bearer secret-token was refused", exit: 1 }),
        () => ScriptedSpawner.notFound("t3"),
        () => ({ hang: true }),
      ];
      const messages = yield* Effect.forEach(scripts, (script) => answerOf(script), { concurrency: 1 });
      expect(messages).toEqual([
        "this build has no `t3 usage limits --refresh`; update it",
        "it is not running",
        "its server did not answer the request",
        "its `t3` command could not be run",
        "no answer within 35s",
      ]);
    })
  );
});
