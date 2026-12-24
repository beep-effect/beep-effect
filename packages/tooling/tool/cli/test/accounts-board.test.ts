import chalk from "@beep/chalk";
import { Fmt } from "@beep/cli-kit/Fmt";
import {
  AccountRef,
  AccountsBoardLayout,
  AccountsStatusReport,
  AccountUsage,
  AccountUsageOutcome,
  CreditBalance,
  groupAccounts,
  rankAccounts,
  renderAccountsBoard,
  SignedInLogin,
  T3Refresh,
  UsageWindow,
  waitingForText,
} from "@beep/repo-cli/test/Accounts";
import { describe, expect, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as Str from "effect/String";
import type { UnreadableReason } from "@beep/repo-cli/test/Accounts";

const now = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");
const at = (minutes: number) => DateTime.add(now, { minutes });

const window = (kind: UsageWindow["kind"], usedPercent: number, resetsIn: number, scope?: string) =>
  UsageWindow.make({ kind, usedPercent, scope: O.fromUndefinedOr(scope), resetsAt: O.some(at(resetsIn)) });
const week = (usedPercent: number) => window("weekly", usedPercent, 3000);
const session = (usedPercent: number) => window("session", usedPercent, 90);
const fable = (usedPercent: number) => window("weekly-scoped", usedPercent, 3000, "Fable");

type Notes = Pick<AccountUsage, "collectorOnly" | "lastFailure"> & Pick<AccountRef, "origin" | "otherSources">;

const reading = (
  provider: string,
  label: string,
  windows: ReadonlyArray<UsageWindow>,
  minutesAgo = 0,
  { origin, otherSources, ...notes }: Notes = {}
) =>
  AccountUsage.make({
    account: AccountRef.make({
      provider,
      label,
      source: `/auth/${provider}-${label}.json`,
      ...(origin === undefined ? {} : { origin }),
      ...(otherSources === undefined ? {} : { otherSources }),
    }),
    outcome: AccountUsageOutcome.cases.Ok.make({
      identity: O.some(label),
      plan: O.some("Claude Max Subscription"),
      windows,
      credits: [
        CreditBalance.make({ label: "credits", unit: "usd", remaining: 40, limit: O.none(), expiresAt: O.none() }),
      ],
      limitResets: O.some(1),
      asOf: O.some(at(-minutesAgo)),
    }),
    ...notes,
  });

const reportOf = (usages: ReadonlyArray<AccountUsage>, t3Refresh?: T3Refresh) =>
  AccountsStatusReport.make({
    schemaVersion: "accounts-status/v3",
    generatedAt: now,
    groups: groupAccounts(rankAccounts(usages, now), [SignedInLogin.make({ provider: "claude", label: "ada" })]),
    ...(t3Refresh === undefined ? {} : { t3Refresh }),
  });

const linesOf = (report: AccountsStatusReport, width = 100) =>
  Str.split(
    renderAccountsBoard(report, AccountsBoardLayout.make({ width, color: false, status: "updated now" })),
    "\n"
  );

const inColor = (report: AccountsStatusReport): string => {
  const { level } = chalk;
  chalk.level = 3;
  const board = renderAccountsBoard(report, AccountsBoardLayout.make({ width: 100, color: true, status: "now" }));
  chalk.level = level;
  return board;
};

const everyPanel = [
  reading("claude", "ada", [session(12), week(31), fable(44)]),
  reading("claude", "grace.of.the.team@example.com", [session(40), week(55), fable(15)], 11),
  reading("codex", "linus@example.com", [session(5), week(83)]),
  reading("cursor", "ada", [window("cycle", 71, 9000), session(1)]),
  reading("antigravity", "ada", [week(1), session(4)]),
];

describe("accounts table", () => {
  it("keeps a name with line breaks and control codes on the account's own line", () => {
    const lines = linesOf(reportOf([reading("claude", "ada\r\nlovelace\u001b[2J", [week(31)])]));
    const named = A.filter(lines, Str.includes("ada lovelace "));
    expect(A.filter(named, Str.includes("69%"))).toHaveLength(1);
    for (const line of named) expect(line).toMatch(/^[│╭].*[│╮]$/);
    expect(A.some(lines, Str.includes("\u001b"))).toBe(false);
  });

  it("shows outside text with line breaks and control codes exactly like the same text without them", () => {
    const boardOf = (written: (text: string) => string) => {
      const account = (provider: string, name: string, notes: Partial<AccountRef> = {}) =>
        AccountRef.make({ provider, label: written(name), source: `/auth/${provider}-${name}.json`, ...notes });
      const ok = (ref: AccountRef, plan: string, windows: ReadonlyArray<UsageWindow>, minutesAgo = 0) =>
        AccountUsage.make({
          account: ref,
          outcome: AccountUsageOutcome.cases.Ok.make({
            identity: O.some(ref.label),
            plan: O.some(written(plan)),
            windows,
            credits: [
              CreditBalance.make({
                label: written("bonus credits"),
                unit: "usd",
                remaining: 40,
                limit: O.none(),
                expiresAt: O.some(at(600)),
              }),
            ],
            limitResets: O.some(1),
            resetDetails: { nextExpiresAt: at(600), options: [{ label: written("Weekly reset"), availableCount: 1 }] },
            asOf: O.some(at(-minutesAgo)),
          }),
          ...(minutesAgo === 0 ? {} : { lastFailure: written("HTTP 503 try later") }),
        });
      const scoped = window("weekly-scoped", 44, 3000, written("Big model"));
      const long = window("weekly-scoped", 30, 3000, written("A model with a long name"));
      const usages = [
        ok(account("claude", "ada lovelace", { origin: "t3" }), "Some plan", [week(31), scoped, long], 9),
        ok(account("codex", "one name", { accountId: written("a b c d") }), "First plan", [week(5)]),
        ok(account("codex", "one name", { accountId: written("e f g h") }), "First plan", [week(6)]),
        ok(account("cursor", "grace hopper"), "Pro plan", [window("cycle", 71, 9000)]),
        ok(account("kimi", "idle one"), "Free plan", []),
        AccountUsage.make({
          account: account("muse", "no login"),
          outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: written("sign in again") }),
        }),
      ];
      const refused = T3Refresh.make({ askedAt: now, failure: written("it said no") });
      return linesOf(
        AccountsStatusReport.make({
          ...reportOf(usages, refused),
          apiCredits: [{ label: written("Shared key"), status: "measured", remaining: 3 }],
        }),
        120
      );
    };
    const clean = boardOf((text) => text);
    for (const text of [
      "ada lovelace",
      "BIG MODEL",
      "A model with a long name",
      "one name (First plan, a b c",
      "bonus credits",
      "(Weekly)",
      "HTTP 503 try later",
      "── grace hopper ─",
      "plan Free plan",
      "sign in again",
      "it said no",
      "Shared key",
    ])
      expect(A.join(clean, "\n")).toContain(text);
    expect(boardOf((text) => `${Str.replaceAll(" ", "\r\n")(text)}\u001b[2J\u0007`)).toEqual(clean);
  });

  it.each([64, 80, 100, 120])("puts each figure in one column across every panel at %i columns", (width) => {
    const lines = linesOf(reportOf(everyPanel), width);
    const headers = A.filter(lines, Str.includes("ACCOUNT"));
    expect(headers).toHaveLength(4);
    const endsOf = (heading: string) =>
      A.dedupe(
        A.getSomes(
          A.map(headers, (line) => O.map(Str.indexOf(heading)(line), (start) => start + Str.length(heading) - 1))
        )
      );
    const [sessionEnd = 0, ...otherSessionEnds] = endsOf("SESSION");
    const [readEnd = 0, ...otherReadEnds] = endsOf("READ");
    expect([otherSessionEnds, otherReadEnds, endsOf("RESETS").length]).toEqual([[], [], 1]);
    const rows = A.filter(lines, (line) => /\d%/.test(line) && !Str.includes("quota left")(line));
    expect(rows).toHaveLength(everyPanel.length);
    for (const row of rows) {
      expect(row[sessionEnd]).toBe("%");
      expect(row[readEnd]).toMatch(/[wd]/);
      expect(row[readEnd + 1]).toBe(" ");
    }
    expect(A.dedupe(A.map(A.drop(lines, 2), Fmt.width))).toEqual([width]);
  });

  it("gives an account one line when nothing needs doing, and leaves its plan, credits and spare resets out", () => {
    const lines = linesOf(reportOf([everyPanel[0], everyPanel[2]] as ReadonlyArray<AccountUsage>));
    expect(lines).toHaveLength(2 + 2 * 4);
    expect(A.join(lines, "\n")).not.toMatch(/ ! |Max|credits|limit reset/);
  });

  it("keeps an old reading in its place, dimmed, with its age in amber", () => {
    const [row = ""] = A.filter(Str.split(inColor(reportOf(everyPanel)), "\n"), Str.includes("grace"));
    const dim = "\u001b[38;2;167;181;172m";
    const amber = "\u001b[38;2;245;200;75m";
    expect(row).toContain(`${dim} 45%`);
    expect(row).toContain(`${dim}    60%`);
    expect(row).toContain(`${dim}  85%`);
    expect(row).toContain(`${amber}11m old`);
    expect(Fmt.stripControls(row)).not.toContain("▶");
  });

  it("draws an old reading's bar differently where there is no color to dim it", () => {
    const barIn = (minutesAgo: number) =>
      A.findFirst(linesOf(reportOf([reading("claude", "grace", [week(50)], minutesAgo)])), (line) =>
        /│.*grace/.test(line)
      ).pipe(
        O.map(Str.replace(/[^█▒░]/gu, "")),
        O.getOrElse(() => "")
      );
    expect(barIn(1)).toMatch(/^█+░+$/);
    expect(barIn(30)).toBe(Str.replaceAll("█", "▒")(barIn(1)));
    expect(inColor(reportOf([reading("claude", "grace", [week(50)], 30)]))).not.toContain("▒");
  });

  it("shows no reading time for a reading that has none, instead of calling it new", () => {
    const { outcome, ...rest } = reading("claude", "grace", [week(50)]);
    const undated = AccountUsage.make({
      ...rest,
      outcome: AccountUsageOutcome.match(outcome, {
        Ok: (ok) => AccountUsageOutcome.cases.Ok.make({ ...ok, asOf: O.none() }),
        NeedsLogin: (needsLogin) => needsLogin,
        Failed: (failed) => failed,
      }),
    });
    expect(A.join(linesOf(reportOf([undated])), "\n")).toMatch(/grace.* - +│/);
  });

  it("names an old account's missing live source and how to add one, but only once the reading is old", () => {
    const noteOf = (provider: string, minutesAgo: number) =>
      A.join(linesOf(reportOf([reading(provider, "ada", [week(20)], minutesAgo, { collectorOnly: true })])), "\n");
    expect(noteOf("claude", 60)).toContain("! no live source here: add this account to T3 Code with usage access");
    expect(noteOf("kimi", 60)).toContain("! no live source here: sign this account in to the proxy");
    expect(noteOf("grok-bot", 60)).toContain("! no live source: its collector file has not been updated");
    expect(noteOf("claude", 2)).not.toContain("no live source");
  });

  it("gives the reason of a failed read once the reading kept in its place is old", () => {
    const noteOf = (minutesAgo: number) =>
      A.join(linesOf(reportOf([reading("codex", "ada", [week(20)], minutesAgo, { lastFailure: "HTTP 503" })])), "\n");
    expect(noteOf(9)).toContain("! last read failed: HTTP 503");
    expect(noteOf(2)).not.toContain("last read failed");
  });

  it("says why T3 Code did not refresh while a reading it could renew is old and has no reason of its own", () => {
    const board = (minutesAgo: number, notes: Notes, provider = "cursor", askedAt = now) => {
      const refused = T3Refresh.make({ askedAt, failure: "it is not running" });
      return A.join(linesOf(reportOf([reading(provider, "ada", [week(20)], minutesAgo, notes)], refused)), "\n");
    };
    const otherSources = ["/t3/ada.json"];
    const said = " Asked T3 Code about SuperGrok Heavy Cursor: it is not running";
    expect(board(9, { origin: "t3" }, "cursor", DateTime.subtract(now, { seconds: 59 }))).toContain(said);
    expect(board(9, { origin: "t3" }, "cursor", at(-3))).toContain(
      " Asked T3 Code 3m ago about SuperGrok Heavy Cursor: it is not running"
    );
    expect(board(9, { origin: "t3" })).toContain(said);
    expect(board(9, { origin: "t3", lastFailure: "HTTP 503" })).toContain(said);
    expect(board(9, { otherSources })).toContain(said);
    expect(board(2, { origin: "t3" })).not.toContain("Asked T3 Code");
    expect(board(2, { otherSources })).not.toContain("Asked T3 Code");
    expect(board(9, {})).not.toContain("Asked T3 Code");
    expect(board(9, { otherSources, collectorOnly: true })).not.toContain("Asked T3 Code");
    expect(board(9, { otherSources, lastFailure: "HTTP 503" })).not.toContain("Asked T3 Code");
    expect(board(9, { otherSources }, "kimi")).not.toContain("Asked T3 Code");
  });

  it("names only the rows that are old when it is drawn, three at most", () => {
    const refused = T3Refresh.make({ askedAt: now, failure: "it answered without a newer reading" });
    const names = ["ada", "grace", "linus", "alan"];
    const saidFor = (oldRows: number) =>
      A.findFirst(
        linesOf(
          reportOf(
            A.map(names, (name, index) =>
              reading("claude", name, [week(20)], index < oldRows ? 9 : 1, { origin: "t3" })
            ),
            refused
          ),
          120
        ),
        Str.includes("Asked T3 Code")
      );
    assertNone(saidFor(0));
    expect(O.getOrThrow(saidFor(1))).toBe(" Asked T3 Code about Claude ada: it answered without a newer reading");
    expect(O.getOrThrow(saidFor(3))).toMatch(/about Claude \w+, Claude \w+, Claude \w+: it/);
    expect(O.getOrThrow(saidFor(3))).not.toContain("alan");
    expect(O.getOrThrow(saidFor(4))).toMatch(/about Claude \w+, Claude \w+, Claude \w+ and 1 more: it/);
  });

  it("does not blame T3 Code for a sign-in without usage, nor for a reading it took since it was asked", () => {
    const boardAsked = (minutesAgo: number, ...rows: ReadonlyArray<AccountUsage>) =>
      A.join(
        linesOf(
          reportOf(
            [reading("claude", "fresh", [week(20)], 1, { origin: "t3" }), ...rows],
            T3Refresh.make({ askedAt: at(-minutesAgo), failure: "it answered without a newer reading" })
          )
        ),
        "\n"
      );
    const unread = (label: string, reason?: UnreadableReason) =>
      AccountUsage.make({
        account: AccountRef.make({ provider: "claude", label, source: `/t3/${label}.json`, origin: "t3" }),
        outcome: AccountUsageOutcome.cases.Failed.make({
          detail: "no usage",
          ...(reason === undefined ? {} : { reason }),
        }),
      });
    const withoutUsage = [unread("token", "unsupported"), unread("scope", "needs-usage-access")];
    expect(boardAsked(3, ...withoutUsage)).not.toContain("Asked T3 Code");
    expect(boardAsked(3, ...withoutUsage, unread("ada"))).toContain("Asked T3 Code 3m ago about Claude ada: ");
    expect(boardAsked(3, unread("ada", "read-failed"))).toContain("Asked T3 Code 3m ago about Claude ada: ");

    const resetSince = reading("claude", "grace", [window("session", 90, -1), week(20)], 2, { origin: "t3" });
    expect(boardAsked(3, resetSince)).toContain("a limit has reset since this reading");
    expect(boardAsked(3, resetSince)).not.toContain("Asked T3 Code");
    expect(boardAsked(2, resetSince)).not.toContain("Asked T3 Code");
    expect(boardAsked(1, resetSince)).toContain("Asked T3 Code 1m ago about Claude grace: ");
  });

  it("shows a model limit that has no room for a column on a line of its own", () => {
    const scoped = [week(1), window("session", 80, 90, "Claude and GPT"), window("weekly-scoped", 30, 90, "Gemini")];
    const lines = linesOf(reportOf([reading("antigravity", "ada", scoped)]));
    expect(A.some(lines, (line) => /SESSION +GEMINI +RESETS/.test(line))).toBe(true);
    expect(A.some(lines, (line) => /│ {5}Claude and GPT session 20% left +│/.test(line))).toBe(true);
  });

  it("keeps the keys on the title line and drops whole status parts that do not fit", () => {
    const titleAt = (width: number) =>
      Str.split(
        renderAccountsBoard(
          reportOf([]),
          AccountsBoardLayout.make({
            width,
            color: false,
            status: "updated 14:02:11 · next poll in 48s · Claude again in 3m",
            keys: "r refresh · q quit",
          })
        ),
        "\n"
      )[0];
    expect(titleAt(100)).toMatch(
      /^ Accounts {2}updated 14:02:11 · next poll in 48s · Claude again in 3m +r refresh · q quit$/
    );
    expect(titleAt(64)).toMatch(/^ Accounts {2}updated 14:02:11 +r refresh · q quit$/);
  });

  it("keeps a status with line breaks and control codes on the title line", () => {
    const layout = AccountsBoardLayout.make({ width: 100, color: false, status: "poll failed: disk\r\ngone\u001b[2J" });
    const [title, legend] = Str.split(renderAccountsBoard(reportOf(everyPanel), layout), "\n");
    expect(title).toBe(" Accounts  poll failed: disk gone");
    expect(legend).toContain("use next");
  });
});

describe("accounts screen colors", () => {
  const channel = (value: number) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([red, green, blue]: readonly [number, number, number]) =>
    0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
  const background = luminance([0x10, 0x15, 0x13]);
  const contrast = (ink: readonly [number, number, number]) => (luminance(ink) + 0.05) / (background + 0.05);

  it("keeps every text at 4.5:1 or more on the screen's own background, and frames at 3:1", () => {
    const board = inColor(
      reportOf([
        ...everyPanel,
        reading("claude", "spent", [session(100), week(10)]),
        reading("codex", "gone", [week(100)]),
        AccountUsage.make({
          account: AccountRef.make({ provider: "codex", label: "out", source: "/auth/out.json" }),
          outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
        }),
      ])
    );
    const inked = A.fromIterable(Str.matchAll(/\u001b\[38;2;(\d+);(\d+);(\d+)m([^\u001b]*)/gu)(board));
    const contrastOf = (texts: (text: string) => boolean) =>
      A.map(
        A.filter(inked, ([, , , , text = ""]) => texts(text)),
        ([, red, green, blue]) => contrast([Number(red), Number(green), Number(blue)])
      );
    const isBar = (text: string) => /^━*$/.test(text);
    const isFrame = (text: string) => /^[│╭╮╰╯─]+$/.test(text);
    expect(Math.min(...contrastOf((text) => !isBar(text) && !isFrame(text)))).toBeGreaterThanOrEqual(4.5);
    expect(Math.min(...contrastOf(isFrame))).toBeGreaterThanOrEqual(3);
  });
});

describe("refresh status", () => {
  it("counts the logins of each provider still waited for", () => {
    expect(waitingForText(["codex", "claude", "codex", "t3"])).toBe("waiting for Codex ×2, Claude, T3 Code");
    expect(waitingForText(["someone"])).toBe("waiting for someone");
    expect(waitingForText([])).toBe("");
  });
});
