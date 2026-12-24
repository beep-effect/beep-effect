import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  AccountsUsage,
  AccountUsage,
  AccountUsageOutcome,
  layerAccountsUsageLive,
  loadAccountsReport,
  pollAccounts,
} from "@beep/repo-cli/test/Accounts";
import { readAccountHeadroomSnapshot, stageAccountHeadroomReport } from "@beep/repo-cli/test/Palantiri";
import { expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import type { AccountsStatusReport } from "@beep/repo-cli/test/Accounts";

const now = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");

const t3File = (driver: string, account: string, windows: string, extra = "") => `{
  "schemaVersion":"t3-usage-snapshot/v1","driver":"${driver}","instanceId":"${driver}_demo","displayName":"Demo",
  "writtenAt":"2026-01-05T00:00:00Z","account":{${account}},
  "usage":{"checkedAt":"2026-01-04T23:59:00Z","windows":[${windows}]${extra}},"prepaidCredits":[]
}`;
const unsupported = `,"unavailable":{"reason":"unsupported","message":"Demo"}`;
const mailbox = `"email":"me@example.com"`;

const cursorFile = t3File(
  "cursor",
  `${mailbox},"plan":"Grok Build account"`,
  `{"id":"apiPercentUsed","kind":"monthly","label":"Other Models","usedPercent":0,"resetsAt":"2026-01-20T00:00:00Z"},
   {"id":"autoPercentUsed","kind":"monthly","label":"Cursor Models","usedPercent":4,"resetsAt":"2026-01-20T00:00:00Z"},
   {"id":"totalPercentUsed","kind":"monthly","label":"Overall","usedPercent":3,"resetsAt":"2026-01-20T00:00:00Z"}`
);
const cursorSnapshot = (capturedAt: string) =>
  `{"schemaVersion":"accounts-snapshot/v1","provider":"cursor","label":"me@example.com","capturedAt":"${capturedAt}","plan":"Ultra","windows":[{"kind":"cycle","scope":null,"usedPercent":50,"resetsAt":null}]}`;
const collectorFile = Str.replace("cursor", "codex")(cursorSnapshot("2026-01-04T23:59:30Z"));
const antigravityFile = t3File(
  "antigravity",
  `${mailbox},"plan":"Google account"`,
  `{"id":"gemini-5h","kind":"session","label":"Session","usedPercent":4,"resetsAt":"2026-01-05T03:00:00Z"},
   {"id":"gemini-weekly","kind":"weekly","label":"Weekly","usedPercent":1,"resetsAt":"2026-01-11T00:00:00Z"},
   {"id":"3p-5h","kind":"session","label":"Claude and GPT session","usedPercent":100},
   {"id":"3p-weekly","kind":"weekly","label":"Claude and GPT weekly","usedPercent":30},
   {"id":"future","kind":"weekly","label":"Something new","usedPercent":90}`
);
const codexFile = t3File(
  "codex",
  `${mailbox},"plan":"ChatGPT Pro 500 Subscription"`,
  `{"id":"primary","kind":"weekly","label":"Weekly","usedPercent":71,"resetsAt":"2026-01-07T00:00:00Z"},
   {"id":"secondary","kind":"session","label":"Session","usedPercent":10,"resetsAt":"2026-01-05T02:00:00Z"}`,
  `,"resetCredits":{"availableCount":0}`
);
const readBy = (accountId: string, usedPercent: string) =>
  pipe(
    codexFile,
    Str.replace(mailbox, `${mailbox},"organizationId":"${accountId}"`),
    Str.replace(`"usedPercent":71`, `"usedPercent":${usedPercent}`)
  );
const unnamedFile = t3File("codex", mailbox, "", `,"unavailable":{"reason":"error","message":"Demo"}`);
const connectionFile = t3File("codex", `${mailbox},"plan":"ChatGPT"`, "", unsupported);

const antigravityLogin = `{"token":{"access_token":"a","refresh_token":"r"},"auth_method":"consumer","id_token_email":"me@example.com"}`;
const codexLogin = `{"type":"codex","email":"me@example.com","access_token":"codex-token","account_id":"acct-1"}`;
const idToken = `a.${Buffer.from(`{${mailbox}}`).toString("base64url")}.c`;
const codexBody = `{"plan_type":"promax","rate_limit":{"primary_window":{"used_percent":20,"limit_window_seconds":604800,"reset_after_seconds":10,"reset_at":1767916800},"secondary_window":null}}`;

const writeFiles = Effect.fnUntraced(function* (home: string, files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* Effect.forEach(
    R.toEntries(files),
    ([name, content]) =>
      fs
        .makeDirectory(path.dirname(path.join(home, name)), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(path.join(home, name), content, { mode: 0o600 }))),
    { concurrency: 1, discard: true }
  );
});

const withFiles = Effect.fnUntraced(function* <Value, E, Services>(
  files: Readonly<Record<string, string>>,
  program: Effect.Effect<Value, E, AccountsUsage | Services>,
  status = 200
) {
  yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "accounts-t3-usage-" });
  yield* writeFiles(home, files);
  const client = HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response(codexBody, { status })))
  );
  return yield* Layer.build(layerAccountsUsageLive).pipe(
    Effect.flatMap((context) => Effect.provideContext(program, context)),
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({
        env: {
          HOME: home,
          BEEP_ACCOUNTS_AUTH_DIR: path.join(home, "auth"),
          BEEP_ACCOUNTS_SNAPSHOT_DIR: path.join(home, "snapshots"),
          BEEP_T3_USAGE_DIR: path.join(home, "t3"),
          BEEP_PALANTIRI_STATE_ROOT: path.join(home, "state"),
        },
      })
    )
  );
});

const shownBy = (usage: AccountUsage) =>
  AccountUsageOutcome.match(usage.outcome, {
    Ok: ({ windows }) => A.map(windows, (window) => window.usedPercent),
    NeedsLogin: () => "needs login",
    Failed: ({ detail }) => detail,
  });

const rowsOf = (report: AccountsStatusReport) =>
  R.fromIterableWith(
    A.flatMap(report.groups, (group) => group.rows),
    ({ usage }) => [usage.account.accountId ?? "no id", { source: usage.account.source, shown: shownBy(usage) }]
  );

const openBoard = "the open board";
const oneShot = "accounts status";

const storesAfter = "has its report ready, but stores it only after this poll stored its own:";
const stillPollsDuring = "has read its files, but is still polling while this poll runs and stores its report:";

type Poll = readonly [by: typeof openBoard | typeof oneShot, files: Readonly<Record<string, string>>];
type OverlappingPolls = readonly [...Poll, overlap: typeof storesAfter | typeof stillPollsDuring, next: Poll];

const storedAfter = (polls: ReadonlyArray<Poll | OverlappingPolls>) =>
  withFiles(
    {},
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* Config.String("HOME");
      const board = yield* Ref.make(O.none<AccountsStatusReport>());
      const start = Effect.fnUntraced(function* (by: Poll[0], files: Poll[1]) {
        yield* TestClock.adjust("1 minute");
        yield* Effect.forEach(
          ["auth", "snapshots", "t3"],
          (folder) => fs.remove(path.join(home, folder), { force: true, recursive: true }),
          { concurrency: 1 }
        );
        yield* writeFiles(home, files);
        const previous = yield* by === openBoard ? Ref.get(board) : readAccountHeadroomSnapshot;
        const usage = yield* AccountsUsage;
        const hasRead = yield* Deferred.make<void>();
        const mayFinish = yield* Deferred.make<void>();
        const signedIn = Deferred.succeed(hasRead, undefined).pipe(
          Effect.andThen(Deferred.await(mayFinish)),
          Effect.andThen(usage.signedIn)
        );
        const polling = yield* loadAccountsReport(previous).pipe(
          Effect.provideService(AccountsUsage, AccountsUsage.of({ ...usage, signedIn })),
          Effect.forkChild
        );
        yield* Deferred.await(hasRead);
        const report = Deferred.succeed(mayFinish, undefined).pipe(Effect.andThen(Fiber.join(polling)));
        const store = Effect.fnUntraced(function* (made: AccountsStatusReport) {
          yield* stageAccountHeadroomReport(made);
          if (by === openBoard) yield* Ref.set(board, O.some(made));
        });
        return { report, store };
      });
      const finish = Effect.fnUntraced(function* (by: Poll[0], files: Poll[1]) {
        const { report, store } = yield* start(by, files);
        yield* report.pipe(Effect.flatMap(store));
      });
      yield* Effect.forEach(
        polls,
        Effect.fnUntraced(function* ([by, files, overlap, next]) {
          if (overlap === undefined || next === undefined) return yield* finish(by, files);
          const { report, store } = yield* start(by, files);
          if (overlap === stillPollsDuring) {
            yield* finish(...next);
            return yield* report.pipe(Effect.flatMap(store));
          }
          const made = yield* report;
          yield* finish(...next);
          yield* store(made);
        }),
        { concurrency: 1, discard: true }
      );
      const stored = yield* readAccountHeadroomSnapshot;
      return O.map(stored, (report) => {
        const rows = A.flatMap(report.groups, (group) => group.rows);
        return A.map(rows, ({ usage }) => [
          usage.account.label,
          usage.account.accountId ??
            (usage.account.likelyAccountId === undefined ? "no id" : `likely ${usage.account.likelyAccountId}`),
          path.basename(usage.account.source),
          shownBy(usage),
        ]);
      });
    })
  );

const shownAfter = Effect.fnUntraced(function* (
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
  status = 200
) {
  const first = yield* withFiles(before, loadAccountsReport(O.none()));
  const second = yield* withFiles(after, loadAccountsReport(O.some(first)), status);
  return A.map(
    A.flatMap(second.groups, (group) => group.rows),
    (row) => shownBy(row.usage)
  );
});

const encodeRows = S.encodeEffect(S.Array(AccountUsage));

const readRows = (files: Readonly<Record<string, string>>) =>
  withFiles(files, pollAccounts).pipe(Effect.flatMap(encodeRows));

const platform = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  Layer.mock(ChildProcessSpawner.ChildProcessSpawner)({}),
  Layer.mock(Digest.Digest)({ digest: (_algorithm, data) => Effect.succeed(data) }),
  TestClock.layer()
);

it.layer(platform, { timeout: "30 seconds" })("T3 usage files", (it) => {
  it.effect("reads Codex, Cursor and Antigravity as well as Claude, and skips drivers it has no panel for", () =>
    Effect.gen(function* () {
      const rows = yield* readRows({
        "t3/antigravity.json": antigravityFile,
        "t3/codex.json": codexFile,
        "t3/cursor.json": cursorFile,
        "t3/opencode.json": t3File("opencode", mailbox, "", unsupported),
      });
      expect(rows).toMatchObject([
        {
          account: { provider: "antigravity", label: "me@example.com", origin: "t3" },
          outcome: {
            _tag: "Ok",
            plan: null,
            asOf: "2026-01-04T23:59:00.000Z",
            windows: [
              { kind: "session", scope: null, usedPercent: 4 },
              { kind: "weekly", scope: null, usedPercent: 1 },
              { kind: "session", scope: "Claude and GPT", usedPercent: 100, resetsAt: null },
              { kind: "weekly-scoped", scope: "Claude and GPT", usedPercent: 30 },
            ],
          },
        },
        {
          account: { provider: "codex", label: "me@example.com" },
          outcome: {
            _tag: "Ok",
            plan: "ChatGPT Pro 500 Subscription",
            limitResets: 0,
            windows: [
              { kind: "weekly", scope: null, usedPercent: 71 },
              { kind: "session", scope: null, usedPercent: 10 },
            ],
          },
        },
        {
          account: { provider: "cursor", label: "me@example.com" },
          outcome: {
            _tag: "Ok",
            plan: null,
            windows: [
              { kind: "cycle-scoped", scope: "API", usedPercent: 0 },
              { kind: "cycle-scoped", scope: "Auto", usedPercent: 4 },
              { kind: "cycle", scope: null, usedPercent: 3 },
            ],
          },
        },
      ]);
      expect(rows).toHaveLength(3);
    })
  );

  it.effect("gives a Claude instance on the local proxy no row, since its accounts have their own", () =>
    Effect.gen(function* () {
      const rows = yield* readRows({
        "t3/proxied.json": t3File("claudeAgent", `"plan":"Custom API endpoint"`, "", unsupported),
        "t3/token.json": t3File("claudeAgent", "", "", unsupported),
      });
      expect(rows).toMatchObject([
        { account: { label: "claudeAgent_demo" }, outcome: { _tag: "Failed", reason: "unsupported" } },
      ]);
    })
  );

  it.effect("says the unused resets are unknown when T3 Code could not check them, until a twin gives the count", () =>
    Effect.gen(function* () {
      const week = `{"id":"seven_day","kind":"weekly","label":"Weekly","usedPercent":46,"resetsAt":"2026-01-08T00:00:00Z"}`;
      const unchecked = t3File(
        "claudeAgent",
        mailbox,
        week,
        `,"creditStatus":{"unavailable":{"message":"Claude rate limited reset credit checks."}}`
      );
      const counted = Str.replace(
        "23:59:00Z",
        "23:58:00Z"
      )(t3File("claudeAgent", mailbox, week, `,"resetCredits":{"availableCount":1}`));
      const alone = yield* readRows({ "t3/a.json": unchecked });
      expect(alone).toMatchObject([
        { outcome: { limitResets: null, limitResetsUnknownSince: "2026-01-04T23:59:00.000Z" } },
      ]);
      const twins = yield* readRows({ "t3/a.json": unchecked, "t3/b.json": counted });
      expect(twins).toMatchObject([{ outcome: { asOf: "2026-01-04T23:59:00.000Z", limitResets: 1 } }]);
      expect(twins[0]?.outcome).not.toHaveProperty("limitResetsUnknownSince");
    })
  );

  it.effect("prefers the newest Cursor reading and keeps the plan only the collector names", () =>
    Effect.gen(function* () {
      const read = (capturedAt: string) =>
        readRows({ "t3/cursor.json": cursorFile, "snapshots/cursor.json": cursorSnapshot(capturedAt) });
      const older = yield* read("2026-01-04T20:00:00Z");
      expect(older).toHaveLength(1);
      expect(older).toMatchObject([
        {
          account: { origin: "t3" },
          outcome: { plan: "Ultra", borrowedAt: { plan: "2026-01-04T20:00:00.000Z" }, windows: { length: 3 } },
        },
      ]);
      const newer = yield* read("2026-01-04T23:59:30Z");
      expect(newer).toMatchObject([{ outcome: { plan: "Ultra", windows: [{ usedPercent: 50 }] } }]);
      expect(A.map(newer, (usage) => usage.outcome)[0]).not.toHaveProperty("borrowedAt");
    })
  );

  it.effect("names no plan when T3 Code could not tell which one it is", () =>
    Effect.gen(function* () {
      const file = Str.replace("ChatGPT Pro 500 Subscription", "ChatGPT Subscription")(codexFile);
      const rows = yield* withFiles({ "t3/codex.json": file }, pollAccounts);
      const plans = A.map(rows, ({ outcome }) => (outcome._tag === "Ok" ? O.getOrNull(outcome.plan) : outcome._tag));
      expect(plans).toEqual([null]);
    })
  );

  it.effect("shows an unreadable ChatGPT connection only when nothing else reads its account", () =>
    Effect.gen(function* () {
      const alone = yield* withFiles({ "t3/connection.json": connectionFile }, pollAccounts);
      expect(A.map(alone, shownBy)).toEqual(["no usage data for a ChatGPT connection"]);
      const files = {
        "auth/codex.json": codexLogin,
        "t3/connection.json": connectionFile,
        "t3/codex.json": codexFile,
      };
      const live = yield* withFiles(files, pollAccounts);
      expect(A.map(live, shownBy)).toEqual([[20]]);
      const offline = yield* withFiles(files, pollAccounts, 500);
      expect(A.map(offline, shownBy)).toEqual([[71, 10]]);
    })
  );

  it.effect("asks for a sign-in when the proxy's Codex login is rejected and T3 Code has no current reading", () =>
    Effect.gen(function* () {
      const readAt = (at: string) => Str.replace("2026-01-04T23:59:00Z", at)(codexFile);
      const stale = readAt("2026-01-04T20:00:00Z");
      const shownWith = (file: string) =>
        withFiles({ "auth/codex.json": codexLogin, "t3/codex.json": file }, pollAccounts, 401).pipe(
          Effect.map(A.map(shownBy))
        );
      const atTheBound = yield* shownWith(readAt("2026-01-04T23:53:00.000Z"));
      expect(atTheBound).toEqual([[71, 10]]);
      const pastTheBound = yield* shownWith(readAt("2026-01-04T23:52:59.999Z"));
      expect(pastTheBound).toEqual(["needs login"]);
      const resetSince = yield* shownWith(Str.replace("2026-01-05T02:00:00Z", "2026-01-04T23:59:30Z")(codexFile));
      expect(resetSince).toEqual(["needs login"]);
      const connection = yield* shownWith(connectionFile);
      expect(connection).toEqual(["needs login"]);
      const old = yield* shownWith(stale);
      expect(old).toEqual(["needs login"]);
      const fresh = yield* shownWith(codexFile);
      expect(fresh).toEqual([[71, 10]]);
    })
  );

  it.effect("keeps Codex accounts apart when they share an email but not an account id", () =>
    Effect.gen(function* () {
      const t3Of = (id: string) => Str.replace(mailbox, `${mailbox},"organizationId":${id}`)(codexFile);
      const second = Str.replace("acct-1", "acct-2")(codexLogin);
      const shownWith = (files: Readonly<Record<string, string>>, status: number) =>
        withFiles({ "auth/codex.json": codexLogin, ...files }, pollAccounts, status).pipe(Effect.map(A.map(shownBy)));
      const same = yield* shownWith({ "t3/codex.json": t3Of('"acct-1"') }, 401);
      expect(same).toEqual([[71, 10]]);
      const unnamed = yield* shownWith({ "t3/codex.json": t3Of("null") }, 401);
      expect(unnamed).toEqual([[71, 10]]);
      const other = yield* shownWith({ "t3/codex.json": t3Of('"acct-2"') }, 401);
      expect(other).toHaveLength(2);
      expect(other).toEqual(expect.arrayContaining(["needs login", [71, 10]]));
      const ambiguous = yield* shownWith({ "auth/codex-2.json": second, "t3/codex.json": codexFile }, 401);
      expect(ambiguous).toHaveLength(3);
      expect(ambiguous).toEqual(expect.arrayContaining(["needs login", "needs login", [71, 10]]));
    })
  );

  it.effect("keeps two Codex accounts with one email apart through repeated failed reads", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const polls = yield* withFiles(
        { "t3/a.json": readBy("acct-1", "10"), "t3/b.json": readBy("acct-2", "90") },
        Effect.gen(function* () {
          const first = yield* loadAccountsReport(O.none());
          const sources = R.map(rowsOf(first), ({ source }) => source);
          yield* Effect.forEach(R.values(sources), (source) => fs.writeFileString(source, unnamedFile), {
            concurrency: 1,
          });
          const second = yield* loadAccountsReport(O.some(first));
          const third = yield* loadAccountsReport(O.some(second));
          yield* fs.writeFileString(sources["acct-1"] ?? "", readBy("acct-1", "12"));
          const fourth = yield* loadAccountsReport(O.some(third));
          return A.map([first, second, third, fourth], rowsOf);
        })
      );
      const [first, second, third, fourth] = polls;
      expect(first).toMatchObject({ "acct-1": { shown: [10, 10] }, "acct-2": { shown: [90, 10] } });
      expect(second).toEqual(first);
      expect(third).toEqual(first);
      expect(fourth).toEqual({ ...first, "acct-1": { ...first?.["acct-1"], shown: [12, 10] } });
    })
  );

  it.effect("stores the reading of an account an open board has not seen yet, when its file fails next", () =>
    Effect.gen(function* () {
      const stored = yield* storedAfter([
        [openBoard, { "t3/1.json": Str.replace(mailbox, `${mailbox},"organizationId":"acct-1"`)(unnamedFile) }],
        [oneShot, { "t3/2.json": readBy("acct-2", "90") }],
        [openBoard, { "t3/2.json": unnamedFile }],
      ]);
      assertSome(stored, [["me@example.com", "acct-2", "2.json", [90, 10]]]);
    })
  );

  it.effect("stores the account a file named last, though an open board still remembers the one before", () =>
    Effect.gen(function* () {
      const stored = yield* storedAfter([
        [openBoard, { "t3/1.json": readBy("acct-1", "10") }],
        [oneShot, { "t3/1.json": readBy("acct-2", "90") }],
        [openBoard, { "t3/1.json": unnamedFile }],
      ]);
      assertSome(stored, [["me@example.com", "acct-2", "1.json", [90, 10]]]);
    })
  );

  it.effect("stores no reading under an account its file named only after the reading was taken", () =>
    Effect.gen(function* () {
      const unreadSecond = Str.replace(mailbox, `${mailbox},"organizationId":"acct-2"`)(unnamedFile);
      const storedWith = (overlap: typeof storesAfter | typeof stillPollsDuring) =>
        storedAfter([
          [openBoard, { "t3/1.json": readBy("acct-1", "10") }],
          [openBoard, { "t3/1.json": codexFile }, overlap, [oneShot, { "t3/1.json": unreadSecond }]],
        ]);
      const onlyTheNewOwner = [["me@example.com", "acct-2", "1.json", "T3 Code could not read its usage"]];
      const afterALateStore = yield* storedWith(storesAfter);
      assertSome(afterALateStore, onlyTheNewOwner);
      const afterASlowPoll = yield* storedWith(stillPollsDuring);
      assertSome(afterASlowPoll, onlyTheNewOwner);
      const nextToAnUnreadTwin = yield* storedAfter([
        [openBoard, { "t3/2.json": codexFile }],
        [oneShot, { "t3/1.json": unreadSecond, "t3/2.json": unreadSecond }],
      ]);
      assertSome(nextToAnUnreadTwin, onlyTheNewOwner);
    })
  );

  it.effect("stores a reading without an id for the account its file named before", () =>
    Effect.gen(function* () {
      const stored = yield* storedAfter([
        [oneShot, { "t3/1.json": readBy("acct-2", "90") }],
        [openBoard, { "t3/1.json": codexFile }],
      ]);
      assertSome(stored, [["me@example.com", "acct-2", "1.json", [71, 10]]]);
    })
  );

  it.effect("keeps an account T3 Code named when its file and a collector's newer reading go at once", () =>
    Effect.gen(function* () {
      const file = { "t3/1.json": readBy("acct-1", "10") };
      const both = { ...file, "snapshots/codex.json": collectorFile };
      const kept = [["me@example.com", "likely acct-1", "codex.json", [50]]];
      const afterOneProcess = yield* storedAfter([
        [oneShot, both],
        [oneShot, {}],
      ]);
      assertSome(afterOneProcess, kept);
      const afterTwo = yield* storedAfter([
        [openBoard, file],
        [oneShot, both],
        [openBoard, {}],
      ]);
      assertSome(afterTwo, kept);
    })
  );

  it.effect("never files a collector's reading under the account a failing T3 file names later", () =>
    Effect.gen(function* () {
      const stored = yield* storedAfter([
        [openBoard, { "t3/1.json": unnamedFile, "snapshots/codex.json": collectorFile }],
        [openBoard, { "t3/1.json": unnamedFile }],
        [openBoard, { "t3/1.json": readBy("acct-1", "10") }],
      ]);
      assertSome(stored, [["me@example.com", "acct-1", "1.json", [10, 10]]]);
    })
  );

  it.effect("keeps a Cursor account T3 Code still knows after the collector's file went first", () =>
    Effect.gen(function* () {
      const failing = t3File("cursor", mailbox, "", `,"unavailable":{"reason":"error","message":"Demo"}`);
      const collector = { "snapshots/cursor.json": cursorSnapshot("2026-01-04T23:59:30Z") };
      const started = [[openBoard, { "t3/cursor.json": failing, ...collector }]] as const;
      const withoutEither = yield* storedAfter([...started, [openBoard, { "t3/cursor.json": failing }], [oneShot, {}]]);
      assertSome(withoutEither, [["me@example.com", "no id", "cursor.json", [50]]]);
      const goneAtOnce = yield* storedAfter([...started, [openBoard, {}]]);
      assertSome(goneAtOnce, [["me@example.com", "no id", "cursor.json", [50]]]);
      const moved = Str.replace("me@example.com", "you@example.com")(cursorFile);
      const afterTheMove = yield* storedAfter([...started, [openBoard, { "t3/cursor.json": moved }]]);
      assertSome(afterTheMove, [["you@example.com", "no id", "cursor.json", [0, 4, 3]]]);
    })
  );

  it.effect("stores no account whose T3 file moved to another email, though that read failed", () =>
    Effect.gen(function* () {
      const old = Str.replace("me@example.com", "old@example.com")(readBy("acct-0", "40"));
      const stored = yield* storedAfter([
        [openBoard, { "t3/a.json": old }],
        [openBoard, { "t3/a.json": unnamedFile, "auth/codex.json": codexLogin }],
      ]);
      assertSome(stored, [["me@example.com", "acct-1", "codex.json", [20]]]);
    })
  );

  it.effect("gives a collector's Codex snapshot to nobody after one of two T3 files disappears", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const polls = yield* withFiles(
        { "t3/a.json": readBy("acct-1", "10"), "t3/b.json": readBy("acct-2", "90") },
        Effect.gen(function* () {
          const first = yield* loadAccountsReport(O.none());
          const gone = rowsOf(first)["acct-2"]?.source ?? "";
          const snapshots = path.join(path.dirname(path.dirname(gone)), "snapshots");
          yield* fs.remove(gone);
          yield* fs.makeDirectory(snapshots);
          yield* fs.writeFileString(path.join(snapshots, "codex.json"), collectorFile);
          const second = yield* loadAccountsReport(O.some(first));
          const third = yield* loadAccountsReport(O.some(second));
          return A.map([first, second, third], (report) => R.map(rowsOf(report), ({ shown }) => shown));
        })
      );
      const [first, ...later] = polls;
      expect(first).toEqual({ "acct-1": [10, 10], "acct-2": [90, 10] });
      expect(later).toEqual(A.makeBy(2, () => ({ ...first, "no id": [50] })));
    })
  );

  it.effect("still asks for a rejected account's sign-in when a new T3 file without an id shares its email", () =>
    Effect.gen(function* () {
      const login = { "auth/codex.json": codexLogin };
      const first = yield* withFiles({ ...login, "t3/b.json": readBy("acct-2", "90") }, loadAccountsReport(O.none()));
      const second = yield* withFiles({ ...login, "t3/new.json": codexFile }, loadAccountsReport(O.some(first)), 401);
      expect(R.map(rowsOf(first), ({ shown }) => shown)).toEqual({ "acct-1": [20], "acct-2": [90, 10] });
      expect(R.map(rowsOf(second), ({ shown }) => shown)).toEqual({
        "acct-1": "needs login",
        "acct-2": [90, 10],
        "no id": [71, 10],
      });
    })
  );

  it.effect("marks the Codex account the CLI's login file names, not every account with its email", () =>
    Effect.gen(function* () {
      const second = Str.replace("acct-1", "acct-2")(codexLogin);
      const markedWith = (accountId: string) =>
        withFiles(
          {
            ".codex/auth.json": `{"tokens":{"id_token":"${idToken}"${accountId}}}`,
            "auth/codex.json": codexLogin,
            "auth/codex-2.json": second,
          },
          loadAccountsReport(O.none())
        ).pipe(
          Effect.map((report) =>
            A.flatMap(report.groups, (group) =>
              A.flatMap(group.rows, (row) => (row.signedIn ? [row.usage.account.accountId] : []))
            )
          )
        );
      const named = yield* markedWith(`,"account_id":"acct-2"`);
      expect(named).toEqual(["acct-2"]);
      const unknown = yield* markedWith(`,"account_id":null`);
      expect(unknown).toEqual([]);
      const absent = yield* markedWith("");
      expect(absent).toEqual([]);
    })
  );

  it.effect("keeps a live Codex reading over an older file when the next poll fails", () =>
    Effect.gen(function* () {
      const files = { "auth/codex.json": codexLogin, "t3/codex.json": codexFile };
      const shown = yield* shownAfter(files, files, 500);
      expect(shown).toEqual([[20]]);
    })
  );

  it.effect("keeps the last Antigravity reading when T3 Code's file fails or goes, though the CLI is signed in", () =>
    Effect.gen(function* () {
      const login = { ".gemini/antigravity-cli/antigravity-oauth-token": antigravityLogin };
      const read = { ...login, "t3/antigravity.json": antigravityFile };
      const failing = t3File("antigravity", mailbox, "", `,"unavailable":{"reason":"error","message":"Demo"}`);
      const afterFailure = yield* shownAfter(read, { ...login, "t3/antigravity.json": failing });
      expect(afterFailure).toEqual([[4, 1, 100, 30]]);
      const afterRemoval = yield* shownAfter(read, login);
      expect(afterRemoval).toEqual([[4, 1, 100, 30]]);
      const neverRead = yield* shownAfter(login, { ...login, "t3/antigravity.json": failing });
      expect(neverRead).toEqual(["T3 Code could not read its usage"]);
    })
  );

  it.effect("treats a file with no window it knows as a failed read, so the last good reading stays", () =>
    Effect.gen(function* () {
      const blank = t3File("cursor", mailbox, `{"id":"future","kind":"monthly","label":"New","usedPercent":1}`);
      const unread = yield* readRows({ "t3/cursor.json": blank });
      expect(unread).toMatchObject([
        { outcome: { _tag: "Failed", reason: "read-failed", detail: "T3 Code read no usage windows" } },
      ]);
      const first = yield* withFiles({ "t3/cursor.json": cursorFile }, loadAccountsReport(O.none()));
      const second = yield* withFiles({ "t3/cursor.json": blank }, loadAccountsReport(O.some(first)));
      const rows = A.flatMap(second.groups, (group) => group.rows);
      expect(A.map(rows, (row) => [row.usage.outcome._tag, row.availability])).toEqual([["Ok", "ready"]]);
    })
  );
});
