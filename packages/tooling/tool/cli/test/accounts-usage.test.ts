import chalk from "@beep/chalk";
import { Fmt } from "@beep/cli-kit/Fmt";
import { TestTerminal } from "@beep/cli-kit/testing";
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { accountsCommand } from "@beep/repo-cli";
import {
  AccountGroup,
  AccountQuotas,
  AccountRanking,
  AccountRef,
  AccountsBoardLayout,
  AccountsError,
  AccountsStatusReport,
  AccountsStatusReportJson,
  AccountsUsage,
  AccountUsage,
  AccountUsageOutcome,
  accountPlan,
  accountQuotaHandler,
  accountQuotaListener,
  accountSection,
  accountsServeCommand,
  accountsViewport,
  ClaudeUsageBodyJson,
  CodexCliAuth,
  CodexUsageBodyJson,
  CreditBalance,
  claudeCreditBalances,
  claudeUsageOutcome,
  claudeUsageWindows,
  codexCreditBalances,
  codexLimitResets,
  codexSignedInEmail,
  codexUsageOutcome,
  codexUsageWindows,
  dedupeAccountUsages,
  filesNaming,
  grokUsageOutcome,
  grokUsageWindows,
  groupAccounts,
  JunieAccessOptionsBody,
  JunieAuthTestBody,
  JunieAuthTestBodyJson,
  JunieExchangeBody,
  JunieQuotaBody,
  JunieQuotaBodyJson,
  JunieRefillBody,
  JunieRefreshBody,
  JunieRefreshBodyJson,
  JunieStoredCredential,
  JunieStoredCredentialJson,
  junieRefreshOutcome,
  junieUsageOutcome,
  KimiProfileBody,
  KimiUsageBody,
  KimiUsageBodyJson,
  kimiApiBase,
  kimiCreditBalances,
  kimiProfileIdentity,
  kimiUsageOutcome,
  kimiUsageWindows,
  layerAccountsUsageLive,
  loadAccountsReport,
  MuseKeyBodyJson,
  museUsageOutcome,
  museUsageWindows,
  pollAccounts,
  rankAccount,
  rankAccounts,
  recentReading,
  renderAccountsBoard,
  renderHours,
  rerankAccountsReport,
  retainLastGood,
  SignedInLogin,
  UsageWindow,
  watchAccounts,
  windowResetSince,
} from "@beep/repo-cli/test/Accounts";
import { readAccountHeadroomSnapshot } from "@beep/repo-cli/test/Palantiri";
import { fcRuns } from "@beep/test-utils";
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertFailure, assertNone, assertSome, assertSuccess, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Headers from "effect/http/Headers";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as UrlParams from "effect/http/UrlParams";
import * as Layer from "effect/Layer";
import * as MutableRef from "effect/MutableRef";
import * as NetAddress from "effect/net/NetAddress";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as Tracer from "effect/Tracer";
import * as TestClock from "effect/testing/TestClock";
import type { KeyInput } from "@beep/cli-kit/testing";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";

const now = DateTime.makeUnsafe("2026-01-05T00:00:00.000Z");
const inHours = (hours: number) => O.some(DateTime.makeUnsafe(DateTime.toEpochMillis(now) + hours * 3_600_000));

const account = (label: string, provider = "claude") =>
  AccountRef.make({ provider, label, source: `/auth/${provider}-${label}.json` });

const weekly = (usedPercent: number, resetsAt: O.Option<DateTime.Utc>) =>
  UsageWindow.make({ kind: "weekly", scope: O.none(), usedPercent, resetsAt });
const session = (usedPercent: number) =>
  UsageWindow.make({ kind: "session", scope: O.none(), usedPercent, resetsAt: inHours(2) });

const ok = (
  label: string,
  windows: ReadonlyArray<UsageWindow>,
  provider = "claude",
  asOf: O.Option<DateTime.Utc> = O.none()
) =>
  AccountUsage.make({
    account: account(label, provider),
    outcome: AccountUsageOutcome.cases.Ok.make({
      identity: O.some(label),
      plan: O.none(),
      windows,
      credits: [],
      limitResets: O.none(),
      asOf,
    }),
  });

const fromT3 = (usage: AccountUsage) =>
  AccountUsage.make({
    ...usage,
    account: AccountRef.make({ ...usage.account, source: `/t3/${usage.account.label}.json`, origin: "t3" }),
  });

const unreadable = (label: string, reason: "unsupported" | "needs-usage-access" | "read-failed") =>
  fromT3(
    AccountUsage.make({
      account: account(label),
      outcome: AccountUsageOutcome.cases.Failed.make({ detail: "usage unreadable", reason }),
    })
  );

const failed = (label: string, provider = "claude") =>
  AccountUsage.make({
    account: account(label, provider),
    outcome: AccountUsageOutcome.cases.Failed.make({ detail: "offline" }),
  });

const plainBoard = (report: AccountsStatusReport, width = 100) =>
  renderAccountsBoard(report, AccountsBoardLayout.make({ width, color: false, status: "updated now" }));

const reportOf = (usages: ReadonlyArray<AccountUsage>, signedIn: ReadonlyArray<SignedInLogin> = []) =>
  AccountsStatusReport.make({
    schemaVersion: "accounts-status/v3",
    generatedAt: now,
    groups: groupAccounts(rankAccounts(usages, now), signedIn),
  });

const linesOf = (text: string) => Str.split("\n")(text);

const claudeBody = `{
  "five_hour": {"utilization": 1, "resets_at": null},
  "limits": [
    {"kind":"session","group":"session","percent":40,"resets_at":"2026-01-05T05:00:00.150710+00:00","scope":null},
    {"kind":"weekly_all","group":"weekly","percent":86,"resets_at":"2026-01-08T03:00:00+00:00","scope":null},
    {"kind":"weekly_scoped","group":"weekly","percent":98,"resets_at":"2026-01-08T03:00:00+00:00","scope":{"model":{"id":null,"display_name":"Fable"},"surface":null}},
    {"kind":"something_new","group":"other","percent":5,"resets_at":null,"scope":null}
  ]
}`;

const codexBody = `{"plan_type":"pro","email":"work@example.com","rate_limit":{"primary_window":{"used_percent":38,"limit_window_seconds":604800,"reset_after_seconds":10,"reset_at":1767916800},"secondary_window":null}}`;

// The live shape on 2026-10-29 for a Pro member: no seven-day limit, no wallet.
const kimiBody = `{"limits":[{"window":{"duration":300,"timeUnit":"TIME_UNIT_MINUTE"},"detail":{"limit":"100","used":"1","remaining":"99","resetTime":"2026-01-05T05:00:00.653687Z"}}],"usages":{"limit_5h":{"used_ratio":0.0104,"reset_time":"2026-01-05T05:00:00Z"},"limit_month_total":{"used_ratio":"0.0006","reset_time":"2026-01-31T00:00:00Z"},"limit_month_code":{"used_ratio":0.0006,"reset_time":"2026-01-31T00:00:00Z"}}}`;

const kimiProfile = `{"user_id":"u_1","nickname":"Someone","status":"USER_STATUS_NORMAL","region":"REGION_OVERSEA","user_level":25,"user_level_name":"Pro","email":"kimi@example.com"}`;

describe("account usage wire mapping", () => {
  it.effect("reads Claude's normalized limits and skips kinds it does not know", () =>
    Effect.gen(function* () {
      const decoded1 = yield* ClaudeUsageBodyJson.decode(claudeBody);
      const windows = claudeUsageWindows(decoded1);
      expect(A.map(windows, (window) => [window.kind, window.usedPercent, O.getOrNull(window.scope)])).toEqual([
        ["session", 40, null],
        ["weekly", 86, null],
        ["weekly-scoped", 98, "Fable"],
      ]);
    })
  );

  it.effect("falls back to Claude's older window fields when the list is absent", () =>
    Effect.gen(function* () {
      const body = yield* ClaudeUsageBodyJson.decode(
        `{"five_hour":{"utilization":12,"resets_at":null},"seven_day":{"utilization":50,"resets_at":"2026-01-08T03:00:00+00:00"}}`
      );
      expect(A.map(claudeUsageWindows(body), (window) => [window.kind, window.usedPercent])).toEqual([
        ["session", 12],
        ["weekly", 50],
      ]);
    })
  );

  it.effect("classifies a Codex window by its duration, not its slot", () =>
    Effect.gen(function* () {
      const decoded2 = yield* CodexUsageBodyJson.decode(codexBody);
      const windows = codexUsageWindows(decoded2);
      expect(A.map(windows, (window) => [window.kind, window.usedPercent])).toEqual([["weekly", 38]]);
      assertSome(
        O.map(
          O.flatMap(A.head(windows), (window) => window.resetsAt),
          DateTime.formatIso
        ),
        "2026-01-09T00:00:00.000Z"
      );
    })
  );

  it("turns a rejected or expired login into a re-login outcome", () => {
    const identity = O.some("me@example.com");
    const expired = `{"error":{"type":"authentication_error","message":"OAuth access token has expired."}}`;
    expect(claudeUsageOutcome({ identity, status: 200, body: expired })._tag).toBe("NeedsLogin");
    expect(claudeUsageOutcome({ identity, status: 401, body: "" })._tag).toBe("NeedsLogin");
    expect(codexUsageOutcome({ identity, status: 401, body: "" })._tag).toBe("NeedsLogin");
  });

  it("names a Claude rate limit as the shared per-account limit, whether by status or by body", () => {
    const identity = O.none<string>();
    const limited = `{"error":{"type":"rate_limit_error","message":"Rate limited. Please try again later."}}`;
    const byStatus = claudeUsageOutcome({ identity, status: 429, body: limited });
    const byBody = claudeUsageOutcome({ identity, status: 200, body: limited });
    expect(byStatus).toEqual(byBody);
    expect(byStatus._tag).toBe("Failed");
    if (byStatus._tag === "Failed") expect(byStatus.detail).toContain("every Claude Code session on this account");
  });

  it("reports other errors and unreadable bodies as failures", () => {
    const identity = O.none<string>();
    expect(
      claudeUsageOutcome({ identity, status: 200, body: `{"error":{"type":"overloaded_error","message":"slow down"}}` })
    ).toEqual(AccountUsageOutcome.cases.Failed.make({ detail: "slow down" }));
    expect(claudeUsageOutcome({ identity, status: 502, body: "<html>" })._tag).toBe("Failed");
    expect(
      claudeUsageOutcome({
        identity,
        status: 200,
        body: '{"error":{"type":"overloaded_error","message":"slow\\r\\ndown\\u001b[2J"}}',
      })
    ).toEqual(AccountUsageOutcome.cases.Failed.make({ detail: "slow down" }));
    expect(codexUsageOutcome({ identity, status: 500, body: "{}" })._tag).toBe("Failed");
    expect(codexUsageOutcome({ identity, status: 200, body: "not json" })._tag).toBe("Failed");
  });

  it("carries the plan and windows of a good Codex response", () => {
    const outcome = codexUsageOutcome({ identity: O.some("work@example.com"), status: 200, body: codexBody });
    expect(outcome._tag === "Ok" ? [O.getOrNull(outcome.plan), A.length(outcome.windows)] : []).toEqual(["pro", 1]);
  });
});

// A gRPC-web frame holding a credits config: 8% used (float32) and a billing
// period that ends at Unix second 1791630240.
const grokReply = new Uint8Array([
  0x00, 0x00, 0x00, 0x00, 0x0f, 0x0a, 0x0d, 0x0d, 0x00, 0x00, 0x00, 0x41, 0x2a, 0x06, 0x08, 0xa0, 0xb7, 0xa8, 0xd6,
  0x06,
]);

describe("credits, resets, and the Muse and Grok providers", () => {
  it("reads every Claude dollar pool and labels the known one", () => {
    const pools = claudeCreditBalances(
      `{"seven_day":null,"iguana_necktie":{"utilization":1.4,"resets_at":"2026-11-05T07:59:00+00:00","limit_dollars":250,"used_dollars":3.5,"remaining_dollars":246.5},"harbor_lantern":{"resets_at":null,"limit_dollars":100,"remaining_dollars":98.4}}`
    );
    expect(A.map(pools, (pool) => [pool.label, pool.unit, pool.remaining, O.getOrNull(pool.limit)])).toEqual([
      ["cloud session credits", "usd", 246.5, 250],
      ["harbor_lantern", "usd", 98.4, 100],
    ]);
    expect(claudeCreditBalances("not json")).toEqual([]);
  });

  it.effect("reads a Codex credit balance and its unused limit resets", () =>
    Effect.gen(function* () {
      const body = yield* CodexUsageBodyJson.decode(
        `{"credits":{"has_credits":true,"balance":"62286.98"},"rate_limit_reset_credits":{"available_count":1,"applicable_available_count":0}}`
      );
      expect(A.map(codexCreditBalances(body), (credit) => [credit.unit, credit.remaining])).toEqual([
        ["credits", 62286.98],
      ]);
      assertSome(codexLimitResets(body), 1);
      const none = yield* CodexUsageBodyJson.decode(`{"credits":{"has_credits":false,"balance":"0"}}`);
      expect(codexCreditBalances(none)).toEqual([]);
    })
  );

  it.effect("reads Muse windows when Meta reports them and none while idle", () =>
    Effect.gen(function* () {
      const active = yield* MuseKeyBodyJson.decode(
        `{"subs_tier_name":"Muse Code Everyday Usage","subs_usage":{"window":{"used_percent":6,"window_duration_mins":300,"resets_at":1767916800},"weekly":{"used_percent":17,"resets_at":1767916800}}}`
      );
      expect(A.map(museUsageWindows(active), (window) => [window.kind, window.usedPercent])).toEqual([
        ["session", 6],
        ["weekly", 17],
      ]);
      const idle = museUsageOutcome({ identity: O.none(), status: 200, body: `{"subs_tier_name":"Tier"}` });
      expect(idle._tag === "Ok" ? [O.getOrNull(idle.plan), A.length(idle.windows)] : []).toEqual(["Tier", 0]);
      expect(museUsageOutcome({ identity: O.none(), status: 401, body: "" })._tag).toBe("NeedsLogin");
      expect(museUsageOutcome({ identity: O.none(), status: 200, body: "<html>" })._tag).toBe("Failed");
    })
  );

  it.effect("reads Kimi's five-hour, legacy weekly, and monthly limits as windows", () =>
    Effect.gen(function* () {
      const body = yield* KimiUsageBodyJson.decode(kimiBody);
      expect(
        A.map(kimiUsageWindows(body), (window) => [
          window.kind,
          Math.round(window.usedPercent * 100) / 100,
          O.getOrNull(window.scope),
          O.getOrNull(O.map(window.resetsAt, DateTime.formatIso)),
        ])
      ).toEqual([
        ["session", 1.04, null, "2026-01-05T05:00:00.000Z"],
        ["cycle", 0.06, null, "2026-01-31T00:00:00.000Z"],
        ["cycle-scoped", 0.06, "coding", "2026-01-31T00:00:00.000Z"],
      ]);
      const legacy = yield* KimiUsageBodyJson.decode(
        `{"usages":{"limit_7d":{"used_ratio":0.5,"reset_time":""},"limit_5h":{"used_ratio":1}}}`
      );
      expect(
        A.map(kimiUsageWindows(legacy), (window) => [window.kind, window.usedPercent, O.isNone(window.resetsAt)])
      ).toEqual([
        ["session", 100, true],
        ["weekly", 50, true],
      ]);
      expect(kimiUsageWindows(KimiUsageBody.make({}))).toEqual([]);
    })
  );

  it.effect("reads the Kimi extra-usage wallet in its own currency units", () =>
    Effect.gen(function* () {
      const wallet = yield* KimiUsageBodyJson.decode(
        `{"usages":{},"boosterWallet":{"balance":{"type":"BOOSTER","amount":"2500000000","amountLeft":1000000000},"monthlyChargeLimitEnabled":false,"monthlyChargeLimit":{"priceInCents":0,"currency":"CNY"},"monthlyUsed":{"priceInCents":1500,"currency":"CNY"}}}`
      );
      expect(
        A.map(kimiCreditBalances(wallet), (credit) => [
          credit.label,
          credit.unit,
          credit.remaining,
          O.getOrNull(credit.limit),
        ])
      ).toEqual([["extra usage (CNY)", "credits", 10, 25]]);
      const dollars = yield* KimiUsageBodyJson.decode(
        `{"boosterWallet":{"balance":{"type":"BOOSTER","amount":500000000},"monthlyUsed":{"currency":"USD"}}}`
      );
      expect(A.map(kimiCreditBalances(dollars), (credit) => [credit.label, credit.unit, credit.remaining])).toEqual([
        ["extra usage", "usd", 0],
      ]);
      expect(
        kimiCreditBalances(KimiUsageBody.make({ boosterWallet: { balance: { type: "GIFT", amount: 5 } } }))
      ).toEqual([]);
      const unlabelled = yield* KimiUsageBodyJson.decode(
        `{"boosterWallet":{"balance":{"type":"BOOSTER","amount":100000000,"amountLeft":"50000000"},"monthlyChargeLimit":{"currency":""}}}`
      );
      expect(A.map(kimiCreditBalances(unlabelled), (credit) => [credit.label, credit.unit, credit.remaining])).toEqual([
        ["extra usage", "usd", 0.5],
      ]);
      const unreadableReset = yield* KimiUsageBodyJson.decode(
        `{"usages":{"limit_5h":{"used_ratio":0.5,"reset_time":"soon"}}}`
      );
      expect(A.map(kimiUsageWindows(unreadableReset), (window) => O.isNone(window.resetsAt))).toEqual([true]);
    })
  );

  it("completes the proxy's Kimi API root with the version segment", () => {
    expect(kimiApiBase("https://api.kimi.com/coding")).toBe("https://api.kimi.com/coding/v1");
    expect(kimiApiBase("https://api.kimi.ai/coding/v1/")).toBe("https://api.kimi.ai/coding/v1");
    expect(kimiApiBase("")).toBe("https://api.kimi.ai/coding/v1");
    expect(kimiApiBase(undefined)).toBe("https://api.kimi.ai/coding/v1");
  });

  it("builds the Kimi outcome from the usages and the profile beside it", () => {
    const identity = O.some("kimi-1761717000000");
    const outcome = kimiUsageOutcome({ identity, status: 200, body: kimiBody }, O.some(kimiProfile));
    expect(outcome._tag).toBe("Ok");
    if (outcome._tag !== "Ok") return;
    assertSome(outcome.identity, "kimi@example.com");
    assertSome(outcome.plan, "Pro");
    expect(A.length(outcome.windows)).toBe(3);
    const usage = AccountUsage.make({
      account: AccountRef.make({ provider: "kimi", label: "kimi-1761717000000", source: "synthetic" }),
      outcome,
    });
    const ranked = rankAccount(usage, now);
    expect(ranked.availability).toBe("ready");
    expect(O.getOrElse(ranked.weeklyRemainingPercent, () => 0)).toBeCloseTo(99.94);
    expect(plainBoard(reportOf([usage]))).toMatch(/Kimi Code[\s\S]*kimi@example\.com +[█░]+ +100%/);
    const unread = kimiUsageOutcome({ identity, status: 200, body: kimiBody }, O.some("<html>"));
    expect(unread._tag === "Ok" ? [O.getOrNull(unread.identity), O.getOrNull(unread.plan)] : []).toEqual([
      "kimi-1761717000000",
      null,
    ]);
    assertSome(kimiProfileIdentity(KimiProfileBody.make({ email: O.none(), nickname: "Someone" })), "Someone");
    const oddEmail = kimiUsageOutcome(
      { identity, status: 200, body: kimiBody },
      O.some(`{"user_id":"u_1","nickname":"Someone","user_level_name":"Plus","email":"not a label"}`)
    );
    expect(oddEmail._tag === "Ok" ? [O.getOrNull(oddEmail.identity), O.getOrNull(oddEmail.plan)] : []).toEqual([
      "Someone",
      "Plus",
    ]);
    expect(kimiUsageOutcome({ identity, status: 401, body: "" }, O.none())._tag).toBe("NeedsLogin");
    expect(kimiUsageOutcome({ identity, status: 200, body: "not json" }, O.none())._tag).toBe("Failed");
  });

  it("names a Kimi row after its login file until a poll reads the profile", () => {
    const kimiRow = (label: string, outcome: AccountUsageOutcome) =>
      AccountUsage.make({ account: AccountRef.make({ provider: "kimi", label, source: "synthetic" }), outcome });
    const board = plainBoard(
      reportOf([
        kimiRow("kimi-1761717000000", kimiUsageOutcome({ identity: O.none(), status: 401, body: "" }, O.none())),
        kimiRow(
          "kimi-ai-1761717000001",
          kimiUsageOutcome({ identity: O.none(), status: 200, body: "not json" }, O.none())
        ),
        kimiRow("kimi-1761717000002", kimiUsageOutcome({ identity: O.none(), status: 200, body: kimiBody }, O.none())),
      ])
    );
    expect(board).toContain("kimi-1761717000000");
    expect(board).toContain("kimi-ai-1761717000001");
    expect(board).toContain("kimi-1761717000002");
    expect(board).toContain("needs login");
    expect(board).toContain("unreadable");
  });

  it("decodes the Grok weekly pool from a gRPC-web protobuf reply", () => {
    const windows = O.getOrElse(grokUsageWindows(grokReply), () => A.empty<UsageWindow>());
    expect(
      A.map(windows, (window) => [
        window.kind,
        window.usedPercent,
        O.getOrNull(O.map(window.resetsAt, DateTime.toEpochMillis)),
      ])
    ).toEqual([["weekly", 8, 1_791_630_240_000]]);
    expect(grokUsageOutcome({ identity: O.none(), status: 200, body: grokReply })._tag).toBe("Ok");
    expect(grokUsageOutcome({ identity: O.none(), status: 200, body: new Uint8Array([1, 2, 3]) })._tag).toBe("Failed");
    expect(grokUsageOutcome({ identity: O.none(), status: 403, body: new Uint8Array(0) })._tag).toBe("NeedsLogin");
  });

  it("treats a missing used-percent field as an untouched pool", () => {
    const untouched = new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x02, 0x0a, 0x00]);
    const windows = O.getOrElse(grokUsageWindows(untouched), () => A.empty<UsageWindow>());
    expect(A.map(windows, (window) => [window.usedPercent, O.isNone(window.resetsAt)])).toEqual([[0, true]]);
  });

  it("hides an unreadable duplicate login behind a readable one", () => {
    const dead = AccountUsage.make({
      account: account("twin"),
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
    });
    const live = ok("twin", [weekly(10, inHours(5))]);
    const alone = AccountUsage.make({
      account: account("solo"),
      outcome: AccountUsageOutcome.cases.Failed.make({ detail: "offline" }),
    });
    expect(
      A.map(dedupeAccountUsages([dead, live, alone, live]), (usage) => [usage.account.label, usage.outcome._tag])
    ).toEqual([
      ["twin", "Ok"],
      ["solo", "Failed"],
    ]);
    expect(A.length(dedupeAccountUsages([dead, dead]))).toBe(1);
  });
});

describe("account ranking", () => {
  it("puts the quota most at risk of expiring unused first", () => {
    const rows = rankAccounts(
      [
        ok("plenty-of-time", [weekly(50, inHours(100))]),
        ok("expiring-soon", [weekly(50, inHours(10))]),
        ok("nearly-spent", [weekly(99, inHours(10))]),
      ],
      now
    );
    expect(A.map(rows, (row) => row.usage.account.label)).toEqual(["expiring-soon", "plenty-of-time", "nearly-spent"]);
    expect(A.map(rows, (row) => O.getOrNull(row.burnRate))).toEqual([5, 0.5, 0.1]);
  });

  it("orders ready, session-capped, exhausted, then unreadable accounts", () => {
    const needsLogin = AccountUsage.make({
      account: account("signed-out"),
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "no stored login" }),
    });
    const rows = rankAccounts(
      [
        needsLogin,
        ok("exhausted", [weekly(100, inHours(1))]),
        ok("capped", [session(100), weekly(10, inHours(1))]),
        ok("ready", [session(99), weekly(90, inHours(100))]),
      ],
      now
    );
    expect(A.map(rows, (row) => [row.usage.account.label, row.availability])).toEqual([
      ["ready", "ready"],
      ["capped", "session-capped"],
      ["exhausted", "weekly-exhausted"],
      ["signed-out", "unavailable"],
    ]);
  });

  it("gives a week that has not started the full seven days", () => {
    const rows = rankAccounts([ok("fresh", [weekly(0, O.none())])], now);
    expect(A.map(rows, (row) => O.getOrNull(row.hoursUntilWeeklyReset))).toEqual([168]);
  });

  it("supports the data-last form", () => {
    expect(rankAccounts(now)([])).toEqual([]);
  });

  const labelsRanked = (usages: ReadonlyArray<AccountUsage>) =>
    A.map(rankAccounts(usages, now), (row) => row.usage.account.label);
  const onPlan = (label: string, plan: string, windows: ReadonlyArray<UsageWindow>, provider = "codex") => {
    const usage = ok(label, windows, provider);
    return AccountUsage.make({
      ...usage,
      outcome:
        usage.outcome._tag === "Ok"
          ? AccountUsageOutcome.cases.Ok.make({ ...usage.outcome, plan: O.some(plan) })
          : usage.outcome,
    });
  };

  it("spends a week that is running down before an untouched one", () => {
    const untouched = (provider: string, resetsAt: O.Option<DateTime.Utc>) =>
      ok("untouched", [weekly(0, resetsAt)], provider);
    expect(labelsRanked([untouched("codex", inHours(20)), ok("running", [weekly(9, inHours(160))], "codex")])).toEqual([
      "running",
      "untouched",
    ]);
    expect(labelsRanked([untouched("claude", O.none()), ok("running", [weekly(9, inHours(160))])])).toEqual([
      "running",
      "untouched",
    ]);
  });

  it("counts an unused Claude week as running down, because it resets at a fixed time", () => {
    expect(labelsRanked([ok("used", [weekly(9, inHours(160))]), ok("unused", [weekly(0, inHours(20))])])).toEqual([
      "unused",
      "used",
    ]);
  });

  it("weighs the weekly percent left by the size of the plan", () => {
    const small = onPlan("small", "plus", [weekly(9, inHours(163))]);
    const large = onPlan("large", "promax", [weekly(80, inHours(65))]);
    expect(labelsRanked([small, large])).toEqual(["large", "small"]);
    expect(labelsRanked([onPlan("free", "free", [weekly(9, inHours(163))]), small])).toEqual(["small", "free"]);
    const rows = rankAccounts([small, large], now);
    expect(A.map(rows, (row) => O.getOrNull(row.burnRate))).toEqual([20 / 65, 91 / 163]);
  });

  it("counts a plan of unknown size as the largest one its provider has here", () => {
    const large = onPlan("large", "ChatGPT Pro 500 Subscription", [weekly(50, inHours(100))]);
    const unnamed = ok("unnamed", [weekly(40, inHours(100))], "codex");
    const small = onPlan("small", "plus", [weekly(0.5, inHours(10))]);
    expect(labelsRanked([small, large, unnamed])).toEqual(["unnamed", "large", "small"]);
    expect(labelsRanked([small, unnamed])).toEqual(["small", "unnamed"]);
    const go = onPlan("go", "go", [weekly(10, inHours(48))]);
    expect(labelsRanked([ok("unnamed", [weekly(50, inHours(48))], "codex"), go])).toEqual(["go", "unnamed"]);
  });

  it("leaves accounts with no weekly rate in label order, whatever the size of their plans", () => {
    const idle = [onPlan("small", "plus", []), onPlan("big", "promax", []), ok("unnamed", [], "codex")];
    expect(labelsRanked(idle)).toEqual(["big", "small", "unnamed"]);
    const old = A.map(["promax", "plus", "free"], (plan) =>
      AccountUsage.make({ ...onPlan(`on-${plan}`, plan, [weekly(9, inHours(9))]), polledAt: inHours(-1) })
    );
    expect(labelsRanked(old)).toEqual(["on-free", "on-plus", "on-promax"]);
    expect(labelsRanked([...old, ok("no-plan", [weekly(9, inHours(9))], "codex", inHours(-1))])[0]).toBe("no-plan");
  });

  it("caps an account on its own session window only, not on a model-scoped one", () => {
    const scoped = UsageWindow.make({ ...session(100), scope: O.some("Claude and GPT") });
    const row = rankAccount(ok("g", [weekly(1, inHours(9)), scoped, session(4)], "antigravity"), now);
    expect(row.availability).toBe("ready");
    const board = plainBoard(reportOf([row.usage]));
    expect(board).toMatch(/99% +96% /);
    expect(board).toContain("Claude and GPT session 0% left");
  });

  it("ranks a reading as unknown, never as used up or ready, once a window has reset since it was taken", () => {
    const row = rankAccount(ok("bot", [weekly(100, inHours(-1)), session(100)], "grok-bot", inHours(-72)), now);
    expect([row.estimated, row.availability, O.getOrNull(row.weeklyRemainingPercent)]).toEqual([true, "unknown", null]);
    expect(O.getOrNull(row.reading)).toMatchObject({ _tag: "Stale", reason: "window-reset" });
    expect(O.getOrNull(row.dataAgeHours)).toBe(72);
    expect(row.usage.outcome).toMatchObject({ windows: [{ usedPercent: 100 }, { usedPercent: 100 }] });
    const recent = rankAccount(ok("just-reset", [weekly(100, inHours(-0.01))], "claude", inHours(-0.02)), now);
    expect(recent.availability).toBe("unknown");
    const fresh = rankAccount(ok("live", [weekly(44, inHours(-1))]), now);
    expect([fresh.estimated, fresh.availability, O.getOrNull(fresh.reading)?._tag]).toEqual([false, "ready", "Read"]);
  });

  it("ranks a full reading as used up only while it is within the seven-minute limit", () => {
    const full = (asOf: O.Option<DateTime.Utc>) =>
      rankAccount(ok("full", [weekly(100, inHours(9))], "codex", asOf), now);
    const limit = O.some(DateTime.subtract(now, { minutes: 7 }));
    const past = O.some(DateTime.subtract(now, { minutes: 7, milliseconds: 1 }));
    expect(full(limit).availability).toBe("weekly-exhausted");
    expect(full(past).availability).toBe("unknown");
    expect(O.getOrNull(full(past).reading)).toMatchObject({ _tag: "Stale", reason: "too-old" });
    expect(O.getOrNull(full(past).dataAgeHours)).toBeCloseTo(7 / 60);
    const polled = AccountUsage.make({ ...ok("polled", [weekly(100, inHours(9))]), polledAt: past });
    expect(rankAccount(polled, now).availability).toBe("unknown");
  });

  it("ranks unknown quota after ready accounts and before accounts known to be used up", () => {
    const rows = rankAccounts(
      [
        ok("spent", [weekly(100, inHours(9))]),
        ok("stale", [weekly(100, inHours(9))], "claude", inHours(-1)),
        unreadable("setup-token", "unsupported"),
        failed("offline"),
        ok("ready", [weekly(50, inHours(9))]),
      ],
      now
    );
    expect(A.map(rows, (row) => [row.usage.account.label, row.availability])).toEqual([
      ["ready", "ready"],
      ["offline", "unknown"],
      ["setup-token", "unknown"],
      ["stale", "unknown"],
      ["spent", "weekly-exhausted"],
    ]);
    expect(A.map(A.take(A.drop(rows, 1), 2), (row) => O.getOrNull(row.reading))).toEqual([
      { _tag: "Unreadable", reason: "read-failed" },
      { _tag: "Unreadable", reason: "unsupported" },
    ]);
  });

  it("judges a borrowed window by its own reading time", () => {
    const window = weekly(10, inHours(-1));
    const at = (hours: number) => DateTime.makeUnsafe(DateTime.toEpochMillis(now) + hours * 3_600_000);
    expect(windowResetSince(window, at(-2), now)).toBe(true);
    expect(windowResetSince(at(-0.5), now)(window)).toBe(false);
    expect(windowResetSince(UsageWindow.make({ ...window, borrowedAt: at(-2) }), at(-0.5), now)).toBe(true);
    expect(windowResetSince(weekly(10, O.none()), at(-2), now)).toBe(false);
  });

  it("ranks a cached report again as of now, keeping the signed-in mark", () => {
    const report = reportOf(
      [ok("me", [weekly(100, inHours(9))])],
      [SignedInLogin.make({ provider: "claude", label: "me" })]
    );
    const rowsAt = (minutes: number) =>
      A.map(
        A.flatMap(rerankAccountsReport(DateTime.add(now, { minutes }))(report).groups, (group) => group.rows),
        (row) => [row.availability, row.signedIn]
      );
    expect(rowsAt(6)).toEqual([["weekly-exhausted", true]]);
    expect(rowsAt(8)).toEqual([["unknown", true]]);
  });
});

describe("provider panels", () => {
  it("places each provider in its panel", () => {
    expect(A.map(["claude", "codex", "grok", "cursor", "grok-bot", "muse", "kimi", "someone"], accountSection)).toEqual(
      ["claude", "codex", "supergrok", "supergrok", "supergrok", "muse", "kimi", "other"]
    );
  });

  it("groups ranked rows by panel in a fixed order and marks the signed-in account", () => {
    const groups = groupAccounts(
      rankAccounts(
        [
          ok("cursor@example.com", [weekly(10, inHours(5))], "cursor"),
          ok("b@example.com", [weekly(10, inHours(5))], "codex"),
          ok("a@example.com", [weekly(10, inHours(50))]),
          ok("z@example.com", [weekly(10, inHours(5))]),
        ],
        now
      ),
      [SignedInLogin.make({ provider: "claude", label: "a@example.com" })]
    );
    expect(
      A.map(groups, (group) => [group.section, A.map(group.rows, (row) => [row.usage.account.label, row.signedIn])])
    ).toEqual([
      [
        "claude",
        [
          ["z@example.com", false],
          ["a@example.com", true],
        ],
      ],
      ["codex", [["b@example.com", false]]],
      ["supergrok", [["cursor@example.com", false]]],
    ]);
    expect(groupAccounts([])([])).toEqual([]);
  });
});

describe("last good reading", () => {
  const previousAt = DateTime.makeUnsafe("2026-01-04T23:00:00.000Z");

  it("keeps an account's last good reading when its newest poll fails, stamped with its age", () => {
    const kept = retainLastGood([failed("me"), ok("other", [])], [ok("me", [weekly(20, inHours(5))])], previousAt, now);
    const readings = A.map(kept, (usage): readonly [DateTime.Utc | null, number] =>
      AccountUsageOutcome.match(usage.outcome, {
        Ok: ({ asOf, windows }): readonly [DateTime.Utc | null, number] => [O.getOrNull(asOf), A.length(windows)],
        NeedsLogin: (): readonly [DateTime.Utc | null, number] => [null, 0],
        Failed: (): readonly [DateTime.Utc | null, number] => [null, -1],
      })
    );
    expect(readings).toEqual([
      [previousAt, 1],
      [null, 0],
    ]);
    expect(A.map(kept, (usage) => usage.account.label)).toEqual(["me", "other"]);
  });

  it("shows a rejected login at once instead of an older ready reading", () => {
    const rejected = AccountUsage.make({
      account: account("me"),
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "the provider rejected the stored login" }),
    });
    const kept = retainLastGood([rejected], [ok("me", [weekly(20, inHours(5))])], previousAt, now);
    expect(A.map(kept, (usage) => usage.outcome._tag)).toEqual(["NeedsLogin"]);
  });

  it("keeps the previous reading when its source fails and only an older one answers", () => {
    const at = (minutes: number) => O.some(DateTime.subtract(now, { minutes }));
    const live = AccountUsage.make({ ...ok("me", [weekly(90, inHours(5))], "codex"), polledAt: at(1) });
    const older = fromT3(ok("me", [weekly(20, inHours(5))], "codex", at(200)));
    const newer = fromT3(ok("me", [weekly(91, inHours(5))], "codex", at(0)));
    const shownAfter = (twin: AccountUsage) =>
      A.map(
        retainLastGood(dedupeAccountUsages([failed("me", "codex"), twin], now), [live], previousAt, now),
        (usage) =>
          usage.outcome._tag === "Ok"
            ? [A.map(usage.outcome.windows, (window) => window.usedPercent), usage.outcome.asOf]
            : []
      );
    expect(shownAfter(older)).toEqual([[[90], at(1)]]);
    expect(shownAfter(newer)).toEqual([[[91], at(0)]]);
  });

  it("keeps an older stamp, and leaves a failure with no earlier reading as it is", () => {
    const older = DateTime.makeUnsafe("2026-01-04T20:00:00.000Z");
    const kept = retainLastGood([ok("x", [])], previousAt, now)([failed("me"), failed("new")]);
    expect(A.map(kept, (usage) => usage.outcome._tag)).toEqual(["Failed", "Failed"]);
    const stamped = retainLastGood([failed("me")], [ok("me", [], "claude", O.some(older))], previousAt, now);
    expect(
      A.map(stamped, (usage) =>
        AccountUsageOutcome.match(usage.outcome, {
          Ok: ({ asOf }) => O.getOrNull(asOf),
          NeedsLogin: () => null,
          Failed: () => null,
        })
      )
    ).toEqual([older]);
  });
});

describe("Codex accounts that share an email", () => {
  const email = "me@example.com";
  const previousAt = DateTime.subtract(now, { minutes: 1 });
  const from = (usage: AccountUsage, source: string, accountId?: string) =>
    AccountUsage.make({
      ...usage,
      account: AccountRef.make({ ...usage.account, source, ...(accountId === undefined ? {} : { accountId }) }),
    });
  const read = (usedPercent: number, minutesAgo: number) =>
    ok(email, [weekly(usedPercent, inHours(50))], "codex", O.some(DateTime.subtract(now, { minutes: minutesAgo })));
  const first = from(read(10, 2), "/auth/1.json", "acct-1");
  const second = from(read(20, 2), "/auth/2.json", "acct-2");
  const broken = from(failed(email, "codex"), "/t3/3.json");
  const inT3 = (usage: AccountUsage) =>
    AccountUsage.make({ ...usage, account: AccountRef.make({ ...usage.account, origin: "t3" }) });
  const shown = (rows: ReadonlyArray<AccountUsage>) =>
    A.map(rows, ({ account: { accountId, likelyAccountId }, outcome }) => [
      accountId ?? (likelyAccountId === undefined ? undefined : `${likelyAccountId}?`),
      outcome._tag === "Ok" ? A.map(outcome.windows, (window) => window.usedPercent) : outcome._tag,
    ]);
  const signedInTo = (accountId?: string) => [
    SignedInLogin.make({ provider: "codex", label: email, ...(accountId === undefined ? {} : { accountId }) }),
  ];
  const marked = (report: AccountsStatusReport) =>
    A.flatMap(report.groups, (group) =>
      A.flatMap(group.rows, (row) => (row.signedIn ? [row.usage.account.accountId ?? "no id"] : []))
    );

  it("never gives a row without an account id the quota of one of several accounts", () => {
    for (const unnamed of [broken, from(read(30, 60), "/t3/3.json")]) {
      const next = dedupeAccountUsages([first, second, unnamed], now);
      expect(shown(next)).toEqual(shown([first, second, unnamed]));
      expect(shown(retainLastGood(next, [first, second], previousAt, now))).toEqual(shown(next));
      expect(shown(retainLastGood(next, [second, first], previousAt, now))).toEqual(shown(next));
    }
    expect(shown(retainLastGood([broken], [first, second], previousAt, now))).toEqual([[undefined, "Failed"]]);
  });

  it("gives each account back its own last reading", () => {
    const next = [from(failed(email, "codex"), "/auth/2.json", "acct-2"), from(read(5, 60), "/auth/1.json", "acct-1")];
    expect(shown(retainLastGood(next, [first, second], previousAt, now))).toEqual([
      ["acct-2", [20]],
      ["acct-1", [10]],
    ]);
  });

  it("notes the only known account id on the row it keeps, as a likely one", () => {
    const newer = from(read(15, 1), "/t3/1.json");
    expect(shown(dedupeAccountUsages([newer, first], now))).toEqual([["acct-1?", [15]]]);
    expect(shown(dedupeAccountUsages([newer], now, [first]))).toEqual([["acct-1?", [15]]]);
    const kept = retainLastGood([broken], [first], previousAt, now);
    expect(shown(kept)).toEqual([["acct-1", [10]]]);
    const next = [from(failed(email, "codex"), "/auth/2.json", "acct-2"), broken];
    expect(shown(retainLastGood(next, kept, previousAt, now))).toEqual(shown(next));
  });

  it("gives a snapshot without an id to nobody after one account's file disappears", () => {
    const previous = [inT3(first), inT3(second)];
    const snapshot = from(read(90, 0), "/collector/codex.json");
    const next = dedupeAccountUsages([inT3(first), snapshot], now, previous);
    expect(shown(next)).toEqual([
      ["acct-1", [10]],
      [undefined, [90]],
    ]);
    expect(dedupeAccountUsages(now, previous)([inT3(first), snapshot])).toEqual(next);
    const kept = retainLastGood(next, previous, previousAt, now);
    expect(shown(kept)).toEqual([...shown(next), ["acct-2", [20]]]);
    expect(shown(retainLastGood(dedupeAccountUsages([snapshot], now, kept), kept, previousAt, now))).toEqual([
      [undefined, [90]],
      ["acct-1", [10]],
      ["acct-2", [20]],
    ]);
  });

  it("takes a reading without an id back from the only account once a second one appears", () => {
    const snapshot = from(read(90, 0), "/collector/codex.json");
    const inferred = dedupeAccountUsages([inT3(first), snapshot], now);
    expect(shown(inferred)).toEqual([["acct-1?", [90]]]);
    const polled = (rows: ReadonlyArray<AccountUsage>, last: ReadonlyArray<AccountUsage>) =>
      retainLastGood(dedupeAccountUsages(rows, now, last), last, previousAt, now);
    const named = [inT3(first), inT3(second)];
    expect(shown(polled([...named, snapshot], inferred))).toEqual(shown([first, second, snapshot]));
    expect(shown(polled(named, inferred)), "the snapshot is gone").toEqual(shown([first, second]));
    const unread = inT3(from(failed(email, "codex"), "/auth/1.json"));
    const guessed = polled([unread], inferred);
    expect(shown(guessed)).toEqual([["acct-1?", [90]]]);
    for (const last of [inferred, guessed]) {
      expect(shown(polled([unread, inT3(second)], last)), "the file named its account before").toEqual([
        ["acct-1", "Failed"],
        ["acct-2", [20]],
      ]);
    }
  });

  it("remembers which account a T3 file named although the proxy's reading was newer", () => {
    const inFiles = A.map([first, second], (usage, index) => inT3(from(usage, `/t3/${index}.json`)));
    const proxied = [from(read(11, 0), "/auth/1.json", "acct-1"), from(read(21, 0), "/auth/2.json", "acct-2")];
    const both = dedupeAccountUsages([...proxied, ...inFiles], now);
    expect(shown(both)).toEqual(shown(proxied));
    const unread = A.map(inFiles, ({ account: { source } }) => inT3(from(failed(email, "codex"), source)));
    expect(shown(dedupeAccountUsages([...proxied, ...unread], now, both))).toEqual(shown(proxied));
  });

  const after = (last: ReadonlyArray<AccountUsage>, ...rows: ReadonlyArray<AccountUsage>) =>
    retainLastGood(rows, last, previousAt, now);
  const listed = (rows: ReadonlyArray<AccountUsage>) =>
    A.map(rows, ({ account }) => [account.accountId ?? account.likelyAccountId, filesNaming(account)]);
  const unreadFile = inT3(from(failed(email, "codex"), "/t3/1.json"));

  it("lists a T3 file only for the account it named last, so a failed read costs neither account its reading", () => {
    const newer = inT3(from(read(11, 1), "/t3/3.json", "acct-1"));
    const both = after([], newer, inT3(from(first, "/t3/1.json")));
    expect(listed(both)).toEqual([["acct-1", ["/t3/3.json", "/t3/1.json"]]]);
    const moved = after(both, inT3(from(second, "/t3/1.json")));
    expect(listed(moved)).toEqual([
      ["acct-2", ["/t3/1.json"]],
      ["acct-1", ["/t3/3.json"]],
    ]);
    const unread = after(moved, unreadFile);
    expect(shown(unread)).toEqual([
      ["acct-2", [20]],
      ["acct-1", [11]],
    ]);
    expect(shown(after(unread, unreadFile))).toEqual(shown(unread));
  });

  it("drops an account once its T3 file names another one, whichever reading of the other one is newer", () => {
    const last = [inT3(from(first, "/t3/1.json"))];
    const inFile = inT3(from(second, "/t3/1.json"));
    for (const minutesAgo of [0, 5]) {
      const moved = after(last, from(read(21, minutesAgo), "/auth/2.json", "acct-2"), inFile);
      expect(shown(moved)).toEqual([["acct-2", [minutesAgo === 0 ? 21 : 20]]]);
      const unread = after(moved, from(failed(email, "codex"), "/auth/2.json", "acct-2"), unreadFile);
      expect(shown(unread), "the file still stands for the account it named last").toEqual(shown(moved));
    }
  });

  it("remembers the account of a T3 file whose reading lost to the last poll's newer one", () => {
    const held = after([from(read(90, 1), "/collector/codex.json")], inT3(from(first, "/t3/1.json")));
    expect(shown(held)).toEqual([["acct-1?", [90]]]);
    expect(listed(held)).toEqual([["acct-1", ["/t3/1.json"]]]);
    const unread = after(held, unreadFile, inT3(second));
    expect(shown(unread)).toEqual([
      ["acct-1", "Failed"],
      ["acct-2", [20]],
    ]);
    expect(shown(after(unread, unreadFile, inT3(second)))).toEqual(shown(unread));
  });

  it("keeps the newest of several readings of one account, whatever the order of their rows", () => {
    const own = inT3(from(read(60, 1), "/t3/1.json", "acct-1"));
    const older = from(read(5, 5), "/collector/codex.json");
    expect(shown(after([older, own], unreadFile))).toEqual([["acct-1", [60]]]);
    expect(shown(after([own, older], unreadFile))).toEqual([["acct-1", [60]]]);
  });

  it("does not keep one account twice when the last report no longer knows a second one", () => {
    expect(shown(after([first], from(read(11, 0), "/auth/1.json", "acct-1"), broken))).toEqual([["acct-1", [11]]]);
  });

  it("asks for a rejected account's sign-in unless another source has a current reading", () => {
    const rejected = AccountUsage.make({
      ...first,
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
    });
    const beside = (minutesAgo: number) =>
      shown(dedupeAccountUsages([rejected, from(read(30, minutesAgo), "/collector/codex.json")], now));
    expect(beside(1)).toEqual([["acct-1?", [30]]]);
    expect(beside(60)).toEqual([["acct-1", "NeedsLogin"]]);
    const asked = (usage: AccountUsage, minutesAgo: number) =>
      AccountUsage.make({
        ...from(usage, "/auth/1b.json", "acct-1"),
        polledAt: O.some(DateTime.subtract(now, { minutes: minutesAgo })),
      });
    const justReset = asked(ok(email, [weekly(30, inHours(-1))], "codex"), 0);
    expect(shown(dedupeAccountUsages([rejected, justReset], now)), "its other login answered").toEqual([
      ["acct-1", [30]],
    ]);
    const kept = after([first], rejected, asked(failed(email, "codex"), 0));
    expect(shown(kept), "its other login only failed").toEqual([["acct-1", [10]]]);
    expect(shown(retainLastGood(kept, [first], previousAt, DateTime.add(now, { hours: 1 }))), "stored later").toEqual(
      shown(kept)
    );
  });

  it("shows one row for an account whose logins all fail to answer", () => {
    const logins = A.map(["/auth/1.json", "/auth/1b.json"], (source) => from(failed(email, "codex"), source, "acct-1"));
    expect(shown(after([], ...logins))).toEqual([["acct-1", "Failed"]]);
    expect(shown(after([first], ...logins))).toEqual([["acct-1", [10]]]);
  });

  it("keeps an account whose file goes missing while another file fails before it was ever read", () => {
    const previous = [inT3(second)];
    const polled = (row: AccountUsage, last: ReadonlyArray<AccountUsage>) =>
      retainLastGood(dedupeAccountUsages([inT3(row)], now, last), last, previousAt, now);
    const kept = polled(broken, previous);
    expect(shown(kept)).toEqual([["acct-2", [20]]]);
    expect(shown(polled(from(read(12, 0), "/t3/3.json", "acct-1"), kept))).toEqual([
      ["acct-1", [12]],
      ["acct-2", [20]],
    ]);
  });

  it("does not lose a reading that stood in for a file whose account was not known yet", () => {
    const kept = retainLastGood([broken], [fromT3(second)], previousAt, now);
    expect(shown(kept)).toEqual([["acct-2", [20]]]);
    const named = from(read(12, 0), "/t3/3.json", "acct-1");
    expect(shown(retainLastGood([named], kept, previousAt, now))).toEqual([
      ["acct-1", [12]],
      ["acct-2", [20]],
    ]);
  });

  it("keeps each T3 file's own account when its read fails and names no id", () => {
    const previous = [inT3(from(read(10, 2), "/t3/1.json", "acct-1")), inT3(from(read(20, 2), "/t3/2.json", "acct-2"))];
    const unread = (source: string) => from(failed(email, "codex"), source);
    const both = retainLastGood([unread("/t3/2.json"), unread("/t3/1.json")], previous, previousAt, now);
    expect(shown(both)).toEqual([
      ["acct-2", [20]],
      ["acct-1", [10]],
    ]);
    const oneGone = retainLastGood([unread("/t3/2.json")], previous, previousAt, now);
    expect(shown(oneGone)).toEqual([
      ["acct-2", [20]],
      ["acct-1", [10]],
    ]);
  });

  it("keeps the unread row that names its account over one that does not", () => {
    const named = fromT3(from(failed(email, "codex"), "/t3/1.json", "acct-1"));
    const unnamed = fromT3(broken);
    expect(A.map(dedupeAccountUsages([unnamed, named], now), (usage) => usage.account)).toEqual([named.account]);
  });

  it("keeps every T3 account that goes missing while a row without an id remains", () => {
    const previous = [fromT3(first), fromT3(second)];
    const kept = retainLastGood([broken], previous, previousAt, now);
    expect(shown(kept)).toEqual([
      [undefined, "Failed"],
      ["acct-1", [10]],
      ["acct-2", [20]],
    ]);
  });

  it("marks only the account the CLI uses, and none when that is unknown", () => {
    const used = from(ok(email, [weekly(100, inHours(50))], "codex"), "/auth/1.json", "acct-1");
    const rows = [used, second, broken];
    const report = reportOf(rows, signedInTo("acct-1"));
    expect(marked(report)).toEqual(["acct-1"]);
    expect(marked(rerankAccountsReport(report, DateTime.add(now, { minutes: 1 })))).toEqual(["acct-1"]);
    expect(marked(reportOf(rows, signedInTo("acct-2")))).toEqual(["acct-2"]);
    expect(marked(reportOf(rows, signedInTo("acct-3")))).toEqual([]);
    expect(marked(reportOf(rows, signedInTo()))).toEqual([]);
    expect(marked(reportOf([used], signedInTo("acct-2")))).toEqual([]);
    expect(marked(reportOf([used], signedInTo()))).toEqual(["acct-1"]);
    expect(marked(reportOf([broken], signedInTo("acct-1")))).toEqual(["no id"]);
    expect(marked(reportOf([broken, second], signedInTo("acct-2")))).toEqual(["acct-2"]);
    expect(marked(reportOf([broken, second], signedInTo())), "two rows are two accounts").toEqual([]);
  });

  const planned = (usage: AccountUsage, plan: string) =>
    usage.outcome._tag === "Ok"
      ? AccountUsage.make({ ...usage, outcome: { ...usage.outcome, plan: O.some(plan) } })
      : usage;

  it("shortens the email, never what tells two accounts with that email apart, when the title is too long", () => {
    const titleOf = (label: string, plans: readonly [string, string], width: number) => {
      const under = (usage: AccountUsage) =>
        AccountUsage.make({ ...usage, account: AccountRef.make({ ...usage.account, label }) });
      const used = from(ok(label, [weekly(100, inHours(50))], "codex"), "/auth/1.json", "acct-1");
      const free = under(from(read(20, 2), "/auth/2.json", "e3541b00-0000-4000-8000-000000000000"));
      const signedIn = [SignedInLogin.make({ provider: "codex", label, accountId: "acct-1" })];
      const board = plainBoard(reportOf([planned(used, plans[0]), planned(free, plans[1])], signedIn), width);
      expect(A.every(linesOf(board), (line) => Fmt.width(line) <= width)).toBe(true);
      return O.getOrElse(A.findFirst(linesOf(board), Str.includes("switch to")), () => "");
    };
    const long = "developer.team@example.com";
    const longer = `a.very.long.mailbox.name.${long}`;
    expect(titleOf(long, ["pro", "pro"], 80)).toContain(`switch to ${long} (Pro 200, e3541b…) ─`);
    expect(titleOf(long, ["pro", "pro"], 64)).toContain(`switch to ${long} (e3541b…) ─`);
    expect(titleOf(longer, ["pro", "pro"], 64)).toMatch(/ switch to a\.very\.long\.mailbox\.\S*… \(e3541b…\) ─/);
    expect(titleOf(longer, ["plus", "pro"], 64)).toMatch(/ switch to a\.very\.long\.mailbox\.\S*… \(Pro 200\) ─/);
  });

  it("names the plan beside an email that several accounts share", () => {
    const used = planned(from(ok(email, [weekly(100, inHours(50))], "codex"), "/auth/1.json", "acct-1"), "plus");
    const ready = planned(second, "pro");
    expect(plainBoard(reportOf([used, ready], signedInTo("acct-1")))).toContain(`switch to ${email} (Pro 200)`);
    expect(plainBoard(reportOf([used, ready], signedInTo("acct-2")))).toContain(`stay on ${email} (Pro 200)`);
    expect(plainBoard(reportOf([ready], signedInTo("acct-2")))).toContain(`stay on ${email} ─`);
    const id = "e3541b00-0000-4000-8000-000000000000";
    const twin = planned(from(read(20, 2), "/auth/3.json", id), "pro");
    const alsoPro = planned(used, "pro");
    expect(plainBoard(reportOf([alsoPro, twin], signedInTo(id)))).toContain(`stay on ${email} (Pro 200, e3541b…) ─`);
    expect(plainBoard(reportOf([used, twin], signedInTo(id)))).toContain(`stay on ${email} (Pro 200) ─`);
    const noId = planned(from(read(20, 2), "/t3/3.json"), "pro");
    expect(plainBoard(reportOf([alsoPro, noId], signedInTo("acct-1")))).toContain(`switch to ${email} (Pro 200) ─`);
    const noPlan = [
      from(ok(email, [weekly(100, inHours(50))], "codex"), "/auth/1.json", "acct-1"),
      from(read(20, 2), "/auth/3.json", id),
    ];
    expect(plainBoard(reportOf(noPlan, signedInTo("acct-1")))).toContain(`switch to ${email} (e3541b…) ─`);
  });

  it("adds the account id whenever the plans may be the same", () => {
    const free = from(read(20, 2), "/auth/3.json", "e3541b00-0000-4000-8000-000000000000");
    const used = from(ok(email, [weekly(100, inHours(50))], "codex"), "/auth/1.json", "acct-1");
    const rejected = AccountUsage.make({
      ...used,
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
    });
    const titled = (rows: ReadonlyArray<AccountUsage>) => plainBoard(reportOf(rows, signedInTo("acct-1")));
    expect(titled([rejected, planned(free, "pro")])).toContain(`switch to ${email} (Pro 200, e3541b…) ─`);
    expect(titled([planned(used, "pro"), free])).toContain(`switch to ${email} (e3541b…) ─`);
    const business = planned(free, "ChatGPT Business Subscription");
    expect(titled([planned(used, "team"), business])).toContain(`switch to ${email} (Business, e3541b…) ─`);
    expect(titled([planned(used, "plus"), business])).toContain(`switch to ${email} (Business, e3541b…) ─`);
    expect(titled([planned(used, "plus"), planned(free, "pro")])).toContain(`switch to ${email} (Pro 200) ─`);
  });

  it("names the provider in the panel for providers without one of their own", () => {
    const board = plainBoard(reportOf([ok(email, [weekly(5, inHours(9))], "foo"), ok(email, [], "bar")]));
    expect(board).toMatch(/Other[^\n]* use foo ─/);
    expect(board).toMatch(/foo +[█░]+ +95%/);
  });

  it("repeats a name in full below its row when the row has no room for all of it", () => {
    const provider = "openrouter-team-gateway";
    const logins = [ok("alice@example.com", [weekly(5, inHours(9))], provider), ok("bob@example.com", [], provider)];
    const board = plainBoard(reportOf(logins), 64);
    expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
    expect(board).toMatch(/▶ openrouter-team-g\S*… +95%[^\n]*\n│ {5}openrouter-team-gateway alice@example\.com/);
    expect(board).toMatch(/│ {3}openrouter-team-g\S*… +ready[^\n]*\n│ {5}openrouter-team-gateway bob@example\.com/);
    expect(plainBoard(reportOf([ok(email, [])]), 64)).not.toMatch(/│ {5}me@example\.com/);
    const long = "somebody.with.name@example-company.com";
    expect(plainBoard(reportOf([failed(long, "codex")]))).toMatch(
      /somebody\.with\.name@example-company\.com +unreadable +offline +│/
    );
    expect(plainBoard(reportOf([failed(long, "codex")]), 64)).toMatch(
      /somebody\.with\.name@\S*… +unreadable +offline +│\n│ {5}somebody\.with\.name@example-company\.com +│/
    );
  });
});

describe("details of accounts whose quota is unknown", () => {
  it("wraps a long failure reason instead of dropping it", () => {
    const detail = `the provider refused: ${Str.repeat("why ", 30)}end`;
    const usage = AccountUsage.make({
      account: account("refused", "codex"),
      outcome: AccountUsageOutcome.cases.Failed.make({ detail }),
    });
    const board = plainBoard(reportOf([usage]), 64);
    expect(board).toContain("the provider refused");
    expect(board).toContain("end");
    expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
    const { level } = chalk;
    chalk.level = 3;
    const colored = renderAccountsBoard(
      reportOf([usage]),
      AccountsBoardLayout.make({ width: 64, color: true, status: "" })
    );
    chalk.level = level;
    const reasonLines = A.filter(linesOf(colored), Str.includes("why"));
    expect(reasonLines.length).toBeGreaterThan(1);
    for (const line of reasonLines) {
      expect(Str.split(line, /the provider|why/)[0], "each wrapped line starts with its own ink").toMatch(
        /\[[\d;]+m *$/
      );
      expect(Fmt.stripControls(line), "a line breaks between words").toMatch(/(why|end) +│$/);
    }
  });

  it("keeps last-read figures in their columns with their age, counting down only to the week's own reset", () => {
    const full = UsageWindow.make({ kind: "session", scope: O.none(), usedPercent: 100, resetsAt: inHours(-0.01) });
    const board = plainBoard(reportOf([ok("stale", [full, weekly(30, inHours(5))], "codex", inHours(-0.02))]));
    expect(board).toMatch(/stale +▒+░+ +70% +0% +5h 0m +1m old/);
    expect(board).toContain("! a limit has reset since this reading");
    expect(board).not.toContain("back in");
  });

  it("drops a borrowed session window from a redraw once it is over seven minutes old", () => {
    const borrowed = UsageWindow.make({ ...session(100), borrowedAt: DateTime.subtract(now, { minutes: 4 }) });
    const usage = AccountUsage.make({ ...ok("me", [weekly(10, inHours(9)), borrowed]), polledAt: O.some(now) });
    const at = (minutes: number) =>
      A.map(
        A.flatMap(
          rerankAccountsReport(reportOf([usage]), DateTime.add(now, { minutes })).groups,
          (group) => group.rows
        ),
        (row) => row.availability
      );
    expect(at(0)).toEqual(["session-capped"]);
    expect(at(4)).toEqual(["ready"]);
    expect(at(8)).toEqual(["unknown"]);
  });
});

describe("a rejected Codex login beside a T3 Code reading", () => {
  const reading = fromT3(
    ok("me", [weekly(20, inHours(5))], "codex", O.some(DateTime.subtract(now, { minutes: 6, seconds: 59 })))
  );
  const shownWhen = Effect.fnUntraced(function* (pollSeconds: number, signInSeconds: number) {
    yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
    const service = AccountsUsage.of({
      accounts: Effect.succeed([account("me", "codex")]),
      poll: Effect.fn("AccountsUsage.poll")((login) =>
        TestClock.adjust(Duration.seconds(pollSeconds)).pipe(
          Effect.as(
            AccountUsage.make({
              account: login,
              outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
            })
          )
        )
      ),
      snapshots: Effect.succeed([reading]),
      signedIn: TestClock.adjust(Duration.seconds(signInSeconds)).pipe(Effect.as([])),
    });
    const report = yield* loadAccountsReport(O.none()).pipe(Effect.provideService(AccountsUsage, service));
    return A.flatMap(report.groups, (group) =>
      A.map(group.rows, (row) => [row.usage.outcome._tag, row.availability] as const)
    );
  });

  it.effect("asks for the sign-in when the reading expires before the report is ready", () =>
    Effect.gen(function* () {
      const inTime = yield* shownWhen(0, 0);
      expect(inTime).toEqual([["Ok", "ready"]]);
      const slowPoll = yield* shownWhen(2, 0);
      expect(slowPoll).toEqual([["NeedsLogin", "unavailable"]]);
      const slowSignInLookup = yield* shownWhen(0, 2);
      expect(slowSignInLookup).toEqual([["NeedsLogin", "unavailable"]]);
    })
  );
});

describe("accounts only T3 Code knows", () => {
  const previousAt = DateTime.makeUnsafe("2026-01-04T23:00:00.000Z");
  const known = fromT3(ok("t3-only", [weekly(20, inHours(5))], "claude", O.some(previousAt)));

  it("keeps the last good reading when the account goes missing from the newest poll", () => {
    const kept = retainLastGood([ok("other", [])], [known], previousAt, now);
    expect(A.map(kept, (usage) => usage.account.label)).toEqual(["other", "t3-only"]);
    expect(kept[1]).toEqual(known);
    expect(rankAccount(A.getUnsafe(kept, 1), now).availability).toBe("unknown");
  });

  it("drops it after a week, when it has no reading, when its file names another account, or when it is not T3's", () => {
    const ancient = fromT3(ok("ancient", [], "claude", O.some(DateTime.subtract(now, { days: 7 }))));
    const renamed = AccountUsage.make({
      ...ok("renamed", []),
      account: AccountRef.make({ ...known.account, label: "renamed" }),
    });
    expect(
      retainLastGood([], [ancient, unreadable("never-read", "unsupported"), ok("proxy", [])], previousAt, now)
    ).toEqual([]);
    expect(retainLastGood([], [known], previousAt, DateTime.add(now, { days: 10 }))).toEqual([]);
    expect(retainLastGood([renamed], [known], previousAt, now)).toEqual([renamed]);
    expect(retainLastGood([known], [known], previousAt, now)).toEqual([known]);
    const newer = ok("renamed", [], "claude", O.some(now));
    const inProxy = AccountUsage.make({
      ...newer,
      account: AccountRef.make({ ...newer.account, source: "/auth/renamed.json" }),
    });
    const merged = retainLastGood([inProxy, renamed], [known], previousAt, now);
    expect(A.map(merged, (usage) => usage.account.label)).toEqual(["renamed"]);
    expect(retainLastGood(merged, [known], previousAt, now), "the stored snapshot agrees").toEqual(merged);
  });

  it.effect("keeps an account whose T3 file goes missing while another account's reading is reused", () =>
    Effect.gen(function* () {
      const inFile = (label: string, minutesAgo: number) =>
        AccountUsage.make({
          ...ok(label, [weekly(50, inHours(50))], "claude", O.some(DateTime.subtract(now, { minutes: minutesAgo }))),
          account: AccountRef.make({ provider: "claude", label, source: "/t3/1.json", origin: "t3" }),
        });
      const pollAt = Effect.fnUntraced(function* (
        minutes: number,
        last: O.Option<AccountsStatusReport>,
        snapshots: ReadonlyArray<AccountUsage>
      ) {
        yield* DateTime.add(now, { minutes }).pipe(DateTime.toEpochMillis, TestClock.setTime);
        const service = AccountsUsage.of({
          accounts: Effect.succeed([account("first")]),
          poll: Effect.fn("AccountsUsage.poll")((login) =>
            Effect.succeed(AccountUsage.make({ ...ok("first", [weekly(10, inHours(50))]), account: login }))
          ),
          snapshots: Effect.succeed(snapshots),
          signedIn: Effect.succeed([]),
        });
        return yield* loadAccountsReport(last).pipe(Effect.provideService(AccountsUsage, service));
      });
      const shownIn = (report: AccountsStatusReport) =>
        A.flatMap(report.groups, (group) =>
          A.map(group.rows, ({ usage }) => [usage.account.label, filesNaming(usage.account)])
        );
      const login = account("first").source;
      const both = yield* pollAt(0, O.none(), [inFile("first", 6)]);
      expect(shownIn(both)).toEqual([["first", [login, "/t3/1.json"]]]);
      const moved = yield* pollAt(1, O.some(both), [inFile("second", 0)]);
      expect(A.sort(shownIn(moved), Order.mapInput(Order.String, String))).toEqual([
        ["first", [login]],
        ["second", ["/t3/1.json"]],
      ]);
      const gone = yield* pollAt(2, O.some(moved), []);
      expect(A.sort(shownIn(gone), Order.mapInput(Order.String, String))).toEqual([
        ["first", [login]],
        ["second", ["/t3/1.json"]],
      ]);
    })
  );

  it("keeps the last reading through a failed read but shows a sign-in that reports no usage at once", () => {
    const tagsOf = (next: AccountUsage) =>
      A.map(retainLastGood([next], [known], previousAt, now), (usage) => usage.outcome._tag);
    expect(tagsOf(unreadable("t3-only", "read-failed"))).toEqual(["Ok"]);
    expect(tagsOf(unreadable("t3-only", "unsupported"))).toEqual(["Failed"]);
    expect(tagsOf(unreadable("t3-only", "needs-usage-access"))).toEqual(["Failed"]);
  });

  it("shows one row for an account nobody can read, and never lets a rejected proxy login stand for it", () => {
    const token = unreadable("me", "unsupported");
    const rejected = AccountUsage.make({
      account: account("me"),
      outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
    });
    expect(A.map(dedupeAccountUsages([rejected, token]), (usage) => usage.account.origin)).toEqual(["t3"]);
    expect(A.map(dedupeAccountUsages([failed("me"), token]), (usage) => usage.outcome)).toEqual([failed("me").outcome]);
    expect(A.map(dedupeAccountUsages([token, ok("me", [])]), (usage) => usage.outcome._tag)).toEqual(["Ok"]);
  });
});

describe("limit-reset counts", () => {
  const at = (minutes: number) => DateTime.add(now, { minutes });
  const resetsIn = (kind: UsageWindow["kind"], minutes: number) =>
    UsageWindow.make({ kind, scope: O.none(), usedPercent: 5, resetsAt: O.some(at(minutes)) });
  const counted = (
    count: number,
    asOf: DateTime.Utc,
    windows: ReadonlyArray<UsageWindow> = [],
    borrowed?: DateTime.Utc
  ) =>
    AccountUsage.make({
      account: account("me"),
      outcome: AccountUsageOutcome.cases.Ok.make({
        identity: O.none(),
        plan: O.none(),
        windows,
        credits: [],
        limitResets: O.some(count),
        resetDetails: { options: [{ label: "Weekly reset", availableCount: count }] },
        ...(borrowed === undefined ? {} : { borrowedAt: { limitResets: borrowed } }),
        asOf: O.some(asOf),
      }),
    });
  const merged = (windows: ReadonlyArray<UsageWindow>, older: AccountUsage) =>
    A.getUnsafe(dedupeAccountUsages([ok("me", windows, "claude", O.some(at(-1))), older], now), 0);

  it("withholds a count read before the current window started, and says it is unknown", () => {
    const fiveHours = 300;
    const week = 7 * 24 * 60;
    for (const window of [
      resetsIn("session", fiveHours - 2),
      resetsIn("weekly", week - 2),
      resetsIn("weekly-scoped", week - 2),
    ]) {
      const usage = merged([window], counted(1, at(-3)));
      assertNone(limitResetsOf(usage));
      expect(usage.outcome).toMatchObject({ limitResetsUnknownSince: at(-3) });
      expect(usage.outcome).not.toHaveProperty("resetDetails");
      const board = plainBoard(reportOf([usage]));
      expect(board).not.toContain("limit reset");
    }
    const borrowed = merged([resetsIn("session", fiveHours - 3)], counted(1, at(-2), [], at(-4)));
    assertNone(limitResetsOf(borrowed));
    expect(borrowed.outcome).toMatchObject({ limitResetsUnknownSince: at(-4) });
  });

  it("borrows a count read inside the current window, or when no window start is known", () => {
    for (const window of [
      resetsIn("session", 200),
      resetsIn("cycle", 5),
      resetsIn("cycle-scoped", 5),
      weekly(5, O.none()),
    ]) {
      const usage = merged([window], counted(1, at(-3)));
      assertSome(limitResetsOf(usage), 1);
      expect(usage.outcome).toMatchObject({ resetDetails: { options: [{ availableCount: 1 }] } });
      expect(usage.outcome).not.toHaveProperty("limitResetsUnknownSince");
    }
  });

  it("withholds the count of a reading whose own window has since reset", () => {
    const row = rankAccount(counted(2, at(-3), [resetsIn("session", -1)]), now);
    assertNone(limitResetsOf(row.usage));
    expect(row.usage.outcome).toMatchObject({ limitResetsUnknownSince: at(-3) });
    expect(row.usage.outcome).not.toHaveProperty("resetDetails");
    const borrowed = rankAccount(counted(2, at(-3), [resetsIn("session", -1)], at(-4)), now);
    expect(borrowed.usage.outcome).toMatchObject({ limitResetsUnknownSince: at(-4) });
    const old = rankAccount(counted(2, at(-30), [resetsIn("session", 9)]), now);
    assertSome(limitResetsOf(old.usage), 2);
  });

  const holding = (options: ReadonlyArray<readonly [string, number]>, nextExpiresAt?: DateTime.Utc, used = 5) => {
    const usage = counted(0, now, [weekly(used, inHours(5))]);
    return AccountUsage.make({
      ...usage,
      outcome: AccountUsageOutcome.cases.Ok.make({
        identity: O.none(),
        plan: O.none(),
        windows: [weekly(used, inHours(5))],
        credits: [],
        limitResets: O.some(A.reduce(options, 0, (total, [, count]) => total + count)),
        resetDetails: {
          options: A.map(options, ([label, availableCount]) => ({ label, availableCount })),
          ...(nextExpiresAt === undefined ? {} : { nextExpiresAt }),
        },
        asOf: O.some(now),
      }),
    });
  };

  it("omits a count of zero and pluralises the rest", () => {
    const boardOf = (count: number) => plainBoard(reportOf([holding([["Weekly reset", count]], undefined, 100)]));
    expect(boardOf(0)).not.toContain("limit reset");
    expect(boardOf(1)).toContain("1 limit reset unused (Weekly)");
    expect(boardOf(2)).toContain("2 limit resets unused (2 Weekly)");
  });

  it("names the kinds and the first expiry, and never breaks either inside a narrow board", () => {
    const boardOf = (hours: number, ...options: ReadonlyArray<readonly [string, number]>) =>
      plainBoard(reportOf([holding(options, DateTime.add(now, { hours }))]));
    expect(boardOf(25, ["Weekly reset", 1])).toContain("! 1 limit reset unused (Weekly) · reset expires in 1d 1h");
    expect(boardOf(25, ["Fable reset", 1], ["Full reset", 1], ["Weekly reset", 0])).toContain(
      "! 2 limit resets unused (Fable, Full) · first reset expires in 1d 1h"
    );
    const two = holding(
      [
        ["Weekly reset", 1],
        ["Session reset", 1],
      ],
      DateTime.add(now, { hours: 28 })
    );
    const narrow = linesOf(plainBoard(reportOf([two]), 64));
    expect(A.some(narrow, Str.includes("2 limit resets unused (Weekly, Session)"))).toBe(true);
    expect(A.some(narrow, Str.includes("first reset expires in 1d 4h"))).toBe(true);
  });

  it("mentions a limit reset only while it is worth using: about to expire, or the account is used up", () => {
    const boardOf = (used: number, hours?: number) =>
      plainBoard(
        reportOf([holding([["Weekly reset", 1]], hours === undefined ? undefined : DateTime.add(now, { hours }), used)])
      );
    for (const quiet of [boardOf(5), boardOf(5, 48), boardOf(5, 200), boardOf(5, -1)])
      expect(quiet).not.toContain("limit reset");
    expect(boardOf(5, 47)).toContain("1 limit reset unused (Weekly) · reset expires in 1d 23h");
    expect(boardOf(100, 200)).toContain("1 limit reset unused (Weekly) · reset expires in 8d 8h");
    expect(boardOf(100)).toMatch(/1 limit reset unused \(Weekly\) +│/);
  });

  it("stops offering a used-up account a reset that has expired, and says when only the first of several has", () => {
    const boardOf = (count: number, minutes: number) =>
      plainBoard(reportOf([holding([["Weekly reset", count]], DateTime.add(now, { minutes }), 100)]));
    for (const minutes of [0, -60]) {
      expect(boardOf(1, minutes)).not.toContain("limit reset");
      expect(boardOf(2, minutes)).toContain("2 limit resets unused (2 Weekly) · first reset expired");
    }
    expect(boardOf(1, 1)).toContain("1 limit reset unused (Weekly) · reset expires in");
    const withKinds = (...minutes: ReadonlyArray<number>) => {
      const { outcome, ...rest } = holding(
        A.map(minutes, (_, index) => [`Kind ${index}`, 1]),
        DateTime.add(now, { minutes: Math.min(...minutes) }),
        100
      );
      const dated = {
        nextExpiresAt: DateTime.add(now, { minutes: Math.min(...minutes) }),
        options: A.map(minutes, (minute, index) => ({
          label: `Kind ${index}`,
          availableCount: 1,
          expiresAt: DateTime.add(now, { minutes: minute }),
        })),
      };
      return plainBoard(
        reportOf([AccountUsage.make({ ...rest, outcome: { ...outcome, resetDetails: dated } as AccountUsageOutcome })])
      );
    };
    expect(withKinds(-3, 0)).not.toContain("limit reset");
    expect(withKinds(-3, 5)).toContain("2 limit resets unused (Kind 0, Kind 1) · first reset expired");
  });
});

describe("subscription plan names", () => {
  it("gives every spelling of a known plan one name and size", () => {
    for (const plan of ["promax", "Pro 500", "ChatGPT Pro 500 Subscription"]) {
      expect(accountPlan("codex", plan).name).toBe("Pro 500");
      assertSome(accountPlan("codex", plan).weeklySize, 50);
    }
    expect(accountPlan("claude", "Claude Ultra Subscription").name).toBe("Ultra");
    assertSome(accountPlan("Claude Max Subscription")("claude").weeklySize, 5);
  });

  it("keeps the text of a plan it does not know, with no size", () => {
    expect(accountPlan("claude", "Claude Team Subscription").name).toBe("Team");
    assertNone(accountPlan("claude", "Claude Team Subscription").weeklySize);
    expect(accountPlan("cursor", "Ultra").name).toBe("Ultra");
    assertNone(accountPlan("cursor", "Ultra").weeklySize);
  });
});

describe("signed-in CLI logins", () => {
  const token = (claims: string) =>
    CodexCliAuth.make({
      tokens: {
        id_token: Redacted.make(`header.${Buffer.from(claims).toString("base64url")}.sig`, { label: "id_token" }),
      },
    });

  it("reads the email claim of the Codex ID token", () => {
    assertSome(codexSignedInEmail(token(`{"email":"me@example.com","sub":"x"}`)), "me@example.com");
    assertNone(codexSignedInEmail(token(`{"sub":"x"}`)));
    assertNone(
      codexSignedInEmail(CodexCliAuth.make({ tokens: { id_token: Redacted.make("not-a-jwt", { label: "id_token" }) } }))
    );
  });
});

describe("accounts board rendering", () => {
  it("renders spans in their two largest units, or minutes under an hour", () => {
    expect(A.map([136.5, 3.25, 0, 24, 0.5], renderHours)).toEqual(["5d 16h", "3h 15m", "0m", "1d 0h", "30m"]);
  });

  it("draws one panel per provider with every percentage as quota left", () => {
    const board = plainBoard(
      reportOf(
        [
          ok("me@example.com", [
            session(42),
            weekly(86, inHours(136.5)),
            UsageWindow.make({ kind: "weekly-scoped", scope: O.some("Fable"), usedPercent: 98, resetsAt: O.none() }),
          ]),
          ok("other@example.com", [session(100), weekly(10, inHours(50))]),
          failed("work", "codex"),
        ],
        [SignedInLogin.make({ provider: "claude", label: "other@example.com" })]
      )
    );
    const lines = linesOf(board);
    expect(lines[0]).toBe(" Accounts  updated now");
    expect(board).toContain("Claude");
    expect(board).toContain("switch to me@example.com");
    expect(board).toMatch(/ACCOUNT +WEEK LEFT +SESSION +FABLE +RESETS +READ/);
    expect(board).toMatch(/▶ me@example\.com +█+░+ +14% +58% +2% +5d 16h +- +│/);
    expect(board).toMatch(/other@example\.com +● +█+░+ +90% +0% +- +2d 2h +- +│/);
    expect(board).toContain("! session full, back in 2h 0m");
    expect(board).toContain("Codex");
    expect(board).toContain("unreadable");
    expect(board).toContain("offline");
    expect(A.every(lines, (line) => line.length <= 100)).toBe(true);
  });

  it("says when to stay, and when no account in a panel is ready", () => {
    expect(
      plainBoard(
        reportOf(
          [ok("me@example.com", [weekly(10, inHours(5))])],
          [SignedInLogin.make({ provider: "claude", label: "me@example.com" })]
        )
      )
    ).toContain("stay on me@example.com");
    expect(plainBoard(reportOf([ok("me@example.com", [weekly(10, inHours(5))])]))).toContain("use me@example.com");
    expect(
      plainBoard(
        reportOf([ok("spent", [weekly(100, inHours(1))]), ok("capped", [session(100), weekly(1, inHours(9))])])
      )
    ).toContain("none ready · first back in 1h 0m");
    expect(
      plainBoard(
        reportOf([
          AccountUsage.make({
            account: account("signed-out"),
            outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "rejected" }),
          }),
        ])
      )
    ).toContain("none ready ─");
    expect(
      plainBoard(reportOf([unreadable("token", "unsupported"), ok("spent", [weekly(100, inHours(1))])]))
    ).toContain("none ready · 1 unknown · first back in 1h 0m");
  });

  it("keeps every panel hint inside a 64-column board", () => {
    const long = `${Str.repeat("long-", 20)}@example.com`;
    const fits = (board: string) => A.every(linesOf(board), (line) => Fmt.width(line) <= 64);
    const spent = ok("spent", [weekly(100, inHours(1))]);
    const mixed = plainBoard(reportOf([unreadable("token", "unsupported"), spent]), 64);
    expect(mixed).toContain("none ready · 1 unknown · first back in 1h 0m");
    expect(fits(mixed)).toBe(true);
    const ready = ok(long, [weekly(10, inHours(5))]);
    const signedIn = (label: string) => [SignedInLogin.make({ provider: "claude", label })];
    expect(fits(plainBoard(reportOf([ready]), 64))).toBe(true);
    expect(fits(plainBoard(reportOf([ready], signedIn(long)), 64))).toBe(true);
    expect(fits(plainBoard(reportOf([ready, spent], signedIn("spent")), 64))).toBe(true);
    expect(fits(plainBoard(reportOf([ok(long, [weekly(10, inHours(5))], "grok")]), 64))).toBe(true);
  });

  it("names SuperGrok tools by product and marks a stale reading unknown with its age", () => {
    const board = plainBoard(
      reportOf([
        ok("me@example.com", [weekly(55, inHours(20))], "grok"),
        ok("me@example.com", [weekly(44, inHours(-1))], "grok-bot", inHours(-72)),
        ok("me@example.com", [], "muse"),
      ])
    );
    expect(board).toContain("SuperGrok Heavy");
    expect(board).toMatch(/Grok Build +█+░+ +45% +- +20h 0m +- +│/);
    expect(board).toMatch(/Grok Bot +▒+░+ +56% +- +passed +3d old/);
    expect(board).toContain("! a limit has reset since this reading");
    expect(board).toContain("Muse");
    expect(board).toContain("no usage reported (idle)");
  });

  it("shows credits and unused limit resets once the account is used up, and never the plan", () => {
    const board = (usedPercent: number, creditsExpireAt: string) =>
      plainBoard(
        AccountsStatusReport.make({
          schemaVersion: "accounts-status/v3",
          generatedAt: now,
          groups: groupAccounts(
            [
              rankAccount(
                AccountUsage.make({
                  account: account("me@example.com", "codex"),
                  outcome: AccountUsageOutcome.cases.Ok.make({
                    identity: O.some("me@example.com"),
                    plan: O.some("pro"),
                    windows: [weekly(usedPercent, inHours(10))],
                    credits: [
                      CreditBalance.make({
                        label: "cloud session credits",
                        unit: "usd",
                        remaining: 246.5,
                        limit: O.some(250),
                        expiresAt: O.some(DateTime.makeUnsafe(creditsExpireAt)),
                      }),
                      CreditBalance.make({
                        label: "credits",
                        unit: "credits",
                        remaining: 62286.98,
                        limit: O.none(),
                        expiresAt: O.none(),
                      }),
                    ],
                    limitResets: O.some(2),
                    asOf: O.none(),
                  }),
                }),
                now
              ),
            ],
            []
          ),
        }),
        120
      );
    const later = "2026-11-05T07:59:00.000Z";
    expect(board(100, later)).toContain(
      "! 2 limit resets unused · $247 of $250 cloud session credits (expire Nov 5) · 62287 credits"
    );
    expect(board(40, later)).not.toMatch(/credits|limit reset/);
    expect(board(40, "2026-01-08T07:59:00.000Z")).toMatch(/! \$247 of \$250 cloud session credits \(expire Jan 8\) +│/);
    expect(board(100, later)).not.toContain("Pro 200");
  });

  it("labels a stale Claude session with no reset time and keeps a missing scope distinguishable", () => {
    const windows = [
      UsageWindow.make({ kind: "session", usedPercent: 100, scope: O.none(), resetsAt: O.none() }),
      weekly(30, inHours(5)),
      UsageWindow.make({ kind: "weekly-scoped", usedPercent: 15, scope: O.none(), resetsAt: O.none() }),
    ];
    const board = plainBoard(reportOf([ok("demo", windows, "claude", inHours(-1))]), 64);
    expect(board).toMatch(/demo +▒+░+ +70% +0% +5h 0m +1h old/);
    expect(board).toContain("weekly-scoped was 85% left");
    expect(board).not.toContain("session full");
    const recent = plainBoard(reportOf([ok("demo", windows, "claude", inHours(-0.05))]), 64);
    expect(recent).toMatch(/! session full +│/);
    expect(recent).toContain("weekly-scoped 85% left");
    expect(recent).toContain("3m ago");
    expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
  });

  it("shows only the age and plan of a reading over a week old, beside its status", () => {
    const old = ok("me@example.com", [weekly(44, inHours(-900)), session(9)], "codex", inHours(-1000));
    const board = (plan: O.Option<string>) =>
      plainBoard(
        reportOf([
          AccountUsage.make({
            ...old,
            outcome:
              old.outcome._tag === "Ok" ? AccountUsageOutcome.cases.Ok.make({ ...old.outcome, plan }) : old.outcome,
          }),
        ])
      );
    expect(board(O.none())).toMatch(/me@example\.com +unknown +last read 41d ago +│/);
    expect(board(O.some("promax"))).toMatch(/unknown +last read 41d ago · plan Pro 500 +│/);
    expect(board(O.some("promax"))).not.toMatch(/\d%|a limit has reset/);
  });

  it("tells two logins of one SuperGrok tool apart and titles the panel with the address", () => {
    const board = plainBoard(
      reportOf([
        ok("cursor", [weekly(5, inHours(20))], "cursor"),
        ok("me@example.com", [weekly(5, inHours(200))], "cursor"),
        ok("me@example.com", [weekly(5, inHours(200))], "grok"),
      ])
    );
    expect(board).toMatch(/SuperGrok Heavy ─+ me@example\.com ─╮/);
    expect(board).toContain("  Cursor cursor ");
    expect(board).toContain("  Cursor me@example.com ");
    expect(board).toMatch(/ {2}Grok Build {3}/);
  });

  it("puts the reason for a missing reading beside the status when it fits, and below when it does not", () => {
    const board = (width: number) => plainBoard(reportOf([unreadable("me@example.com", "unsupported")]), width);
    expect(board(80)).toMatch(/me@example\.com +unreadable +usage unreadable +│/);
    const long = AccountUsage.make({
      account: account("me@example.com"),
      outcome: AccountUsageOutcome.cases.Failed.make({ detail: Str.repeat("reason ", 9) }),
    });
    expect(plainBoard(reportOf([long]), 80)).toMatch(/unreadable +│\n│ +reason/);
  });

  it("leaves out an empty balance that has no limit, unless it is all the account reports", () => {
    const empty = CreditBalance.make({
      label: "prepaid",
      unit: "usd",
      remaining: 0,
      limit: O.none(),
      expiresAt: O.none(),
    });
    const holding = (windows: ReadonlyArray<UsageWindow>, credit: CreditBalance) =>
      plainBoard(
        reportOf([
          AccountUsage.make({
            account: account("me@example.com"),
            outcome: AccountUsageOutcome.cases.Ok.make({
              identity: O.none(),
              plan: O.none(),
              windows,
              credits: [credit],
              limitResets: O.none(),
              asOf: O.none(),
            }),
          }),
        ])
      );
    const week = [weekly(5, inHours(5))];
    expect(holding(week, empty)).not.toContain("prepaid");
    expect(holding([], empty)).toContain("$0 prepaid");
    const spent = [weekly(100, inHours(5))];
    expect(holding(spent, empty)).not.toContain("prepaid");
    expect(holding(spent, CreditBalance.make({ ...empty, limit: O.some(50) }))).toContain("$0 of $50 prepaid");
  });

  it("displays a standalone prepaid balance without inventing a plan amount", () => {
    const report = AccountsStatusReport.make({
      generatedAt: now,
      groups: [],
      apiCredits: [{ label: "Prepaid", status: "measured", remaining: 15.5 }],
    });
    expect(plainBoard(report, 64)).toContain("Prepaid · $15.50 left");
  });

  it("wraps every detail of every provider inside the panel, an overlong one included", () => {
    const row = ok(
      "demo",
      [
        session(30),
        weekly(40, inHours(8)),
        UsageWindow.make({
          kind: "weekly-scoped",
          scope: O.some(`optional-${Str.repeat("x", 80)}`),
          usedPercent: 15,
          resetsAt: O.none(),
        }),
      ],
      "codex"
    );
    const board = plainBoard(reportOf([row]), 64);
    expect(board).toMatch(/demo +[█░]* +60% +70%/);
    expect(board).toContain("optional-");
    expect(board).toMatch(/x 85% left +│/);
    expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
  });

  it("wraps wide Claude details and stale API credits without losing the observation time", () => {
    const usage = AccountUsage.make({
      account: account("demo"),
      outcome: AccountUsageOutcome.cases.Ok.make({
        identity: O.none(),
        plan: O.none(),
        windows: [weekly(100, inHours(10))],
        credits: [
          CreditBalance.make({
            label: `${Str.repeat("界", 60)} tail`,
            unit: "usd",
            remaining: 40,
            limit: O.none(),
            expiresAt: O.none(),
          }),
        ],
        limitResets: O.none(),
        asOf: O.none(),
      }),
    });
    const report = AccountsStatusReport.make({
      ...reportOf([usage]),
      apiCredits: [
        {
          label: `Anthropic Console ${Str.repeat("x", 75)}`,
          amount: 200,
          remaining: 50,
          status: "admin access unavailable",
          expiresAt: DateTime.add(now, { hours: 10 }),
          asOf: now,
        },
      ],
    });
    const board = plainBoard(report, 64);
    expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
    expect(board).toContain("tail");
    expect(board).toContain("admin access unavailable");
    expect(board).toContain(`last good ${DateTime.formatIso(now)}`);
  });

  it("keeps every line inside the board at the minimum width with a long label", () => {
    const board = plainBoard(
      reportOf(
        [
          ok("abcdefghijklmnopqrstuvwxyz@example.com", [session(10), weekly(30, inHours(20))]),
          ok("short@example.com", [weekly(10, inHours(5))]),
        ],
        [SignedInLogin.make({ provider: "claude", label: "abcdefghijklmnopqrstuvwxyz@example.com" })]
      ),
      64
    );
    const lines = linesOf(board);
    expect(A.every(lines, (line) => line.length <= 64)).toBe(true);
    expect(
      A.every(
        A.filter(lines, (line) => /^[╭│╰]/.test(line)),
        (line) => line.length === 64
      )
    ).toBe(true);
    expect(board).toContain("abcdefghijklmnopqrstuv… ●");
  });

  it("fits wide and emoji labels by display width, so every frame line stays 64 columns", () => {
    const wide = "研究開発チームの共有アカウント@example.com";
    const emoji = "🙂🙂 team@example.com";
    const board = plainBoard(reportOf([ok(wide, [weekly(30, inHours(20))]), ok(emoji, [weekly(10, inHours(5))])]), 64);
    const lines = linesOf(board);
    expect(A.every(lines, (line) => Fmt.width(line) <= 64)).toBe(true);
    expect(
      A.every(
        A.filter(lines, (line) => /^[╭│╰]/.test(line)),
        (line) => Fmt.width(line) === 64
      )
    ).toBe(true);
    expect(board).toContain("│ ▶ 🙂🙂 team@example.com       90%");
    expect(board).toContain("│   研究開発チームの共有ア…     70%");
  });

  it("prints a hint when no account is registered, and colors on request", () => {
    expect(plainBoard(reportOf([]))).toMatch(/no accounts: .* add a snapshot file$/);
    const { level } = chalk;
    const inColor = (chalkLevel: typeof level) => {
      chalk.level = chalkLevel;
      const board = renderAccountsBoard(
        reportOf([ok("me@example.com", [session(95), weekly(90, inHours(5))])]),
        AccountsBoardLayout.make({ width: 40, color: true, status: "" })
      );
      chalk.level = level;
      return board;
    };
    const colored = inColor(3);
    expect(colored).toContain("━");
    expect(inColor(0), "without color the empty part of a bar needs a shape of its own").toContain("░");
    expect(Fmt.stripControls(colored)).toMatch(/me@example\.com +━+ +10% +5% /);
  });
});

const respond = (request: HttpClientRequest.HttpClientRequest, body: string, status = 200) =>
  HttpClientResponse.fromWeb(request, new Response(body, { status }));

const testCrypto = Layer.mergeAll(
  Layer.succeed(
    SecureRandom.SecureRandom,
    SecureRandom.make((size) => new Uint8Array(size))
  ),
  Layer.mock(Digest.Digest)({ digest: (_algorithm, data) => Effect.succeed(data) })
);
const inheritedPlatform = Layer.mergeAll(NodeServices.layer, testCrypto);

const runLive = Effect.fn("runLive")(function* <A, E>(
  files: Readonly<Record<string, string>>,
  client: HttpClient.HttpClient,
  program: Effect.Effect<A, E, AccountsUsage>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "accounts-usage-test-" });
  yield* fs.makeDirectory(path.join(root, "snapshots"));
  yield* Effect.forEach(
    R.toEntries(files),
    ([name, content]) =>
      fs
        .makeDirectory(path.dirname(path.join(root, name)), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(path.join(root, name), content, { mode: 0o600 }))),
    { concurrency: 1, discard: true }
  );
  const withoutT3 = ScriptedSpawner.make(() => ScriptedSpawner.notFound("t3")).layer;
  return yield* Layer.build(layerAccountsUsageLive.pipe(Layer.provide(withoutT3))).pipe(
    Effect.flatMap((context) => Effect.provideContext(program, context)),
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({
        env: { BEEP_ACCOUNTS_AUTH_DIR: root, BEEP_ACCOUNTS_SNAPSHOT_DIR: path.join(root, "snapshots"), HOME: root },
      })
    )
  );
});

const authFiles = {
  "claude-me.json": `{"type":"claude","email":"me@example.com","access_token":"claude-token","disabled":false}`,
  "codex-work.json": `{"type":"codex","email":"work@example.com","access_token":"codex-token","account_id":"acct-1"}`,
  "claude-off.json": `{"type":"claude","email":"off@example.com","access_token":"off-token","disabled":true}`,
  "xai-me.json": `{"type":"xai","email":"me@example.com","access_token":"xai-token"}`,
  "meta-me.json": `{"type":"meta","email":"me@example.com","access_token":"muse-key","dca_token":"muse-device"}`,
  "kimi-1761717000000.json": `{"type":"kimi","access_token":"kimi-token","base_url":"https://api.kimi.com/coding","domain":"kimi.com"}`,
  "config.yaml": "port: 8317",
  "broken.json": "{",
};

it.layer(inheritedPlatform, { timeout: "30 seconds" })("live account poller", (it) => {
  it.effect("lists every supported login and polls each with its own token", () =>
    Effect.gen(function* () {
      const seen = yield* Ref.make(A.empty<ReadonlyArray<string | undefined>>());
      const answer = (request: HttpClientRequest.HttpClientRequest) => {
        if (Str.includes("anthropic")(request.url)) return respond(request, claudeBody);
        if (Str.includes("chatgpt")(request.url)) return respond(request, codexBody);
        if (Str.includes("meta.ai")(request.url)) return respond(request, `{"subs_tier_name":"Tier"}`);
        if (Str.endsWith("/usages")(request.url)) return respond(request, kimiBody);
        if (Str.endsWith("/me")(request.url)) return respond(request, kimiProfile);
        return HttpClientResponse.fromWeb(request, new Response(grokReply, { status: 200 }));
      };
      const client = HttpClient.make((request) =>
        Ref.update(
          seen,
          A.append([
            request.method,
            request.url,
            request.headers.authorization,
            request.headers["anthropic-beta"] ?? request.headers["chatgpt-account-id"] ?? request.headers["x-grpc-web"],
          ])
        ).pipe(Effect.as(answer(request)))
      );
      const usages = yield* runLive(authFiles, client, pollAccounts);
      expect(A.map(usages, (usage) => [usage.account.provider, usage.account.label, usage.outcome._tag])).toEqual([
        ["claude", "me@example.com", "Ok"],
        ["codex", "work@example.com", "Ok"],
        ["grok", "me@example.com", "Ok"],
        ["kimi", "kimi-1761717000000", "Ok"],
        ["muse", "me@example.com", "Ok"],
      ]);
      const kimi = A.findFirst(usages, (usage) => usage.account.provider === "kimi");
      assertSome(
        O.map(kimi, (usage) => (usage.outcome._tag === "Ok" ? O.getOrNull(usage.outcome.identity) : null)),
        "kimi@example.com"
      );
      const got = yield* Ref.get(seen);
      expect(
        A.sort(
          got,
          Order.mapInput(Order.String, (entry: ReadonlyArray<string | undefined>) => String(entry[1]))
        )
      ).toEqual([
        ["GET", "https://api.anthropic.com/api/oauth/usage", "Bearer claude-token", "oauth-2025-04-20"],
        ["GET", "https://api.kimi.com/coding/v1/me", "Bearer kimi-token", undefined],
        ["GET", "https://api.kimi.com/coding/v1/usages", "Bearer kimi-token", undefined],
        ["POST", "https://api.meta.ai/muse-code/key", "Bearer muse-device", undefined],
        ["GET", "https://chatgpt.com/backend-api/wham/usage", "Bearer codex-token", "acct-1"],
        ["POST", "https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig", "Bearer xai-token", "1"],
      ]);
    })
  );

  it.layer(TestClock.layer())("own TestClock", (it) => {
    it.effect("keeps the Kimi usages when the profile request fails or never answers", () =>
      Effect.gen(function* () {
        const hung = yield* Deferred.make<void>();
        const client = HttpClient.make((request) =>
          Str.endsWith("/usages")(request.url)
            ? Effect.succeed(respond(request, kimiBody))
            : Str.endsWith("/me")(request.url) && Str.includes("Bearer kimi-token")(request.headers.authorization ?? "")
              ? Deferred.succeed(hung, undefined).pipe(Effect.andThen(Effect.never))
              : Effect.succeed(respond(request, "busy", 503))
        );
        // The profile timeout runs on the test clock: the hung /me is dropped at eight seconds.
        const polling = yield* runLive(
          {
            "kimi-1761717000000.json": authFiles["kimi-1761717000000.json"],
            "kimi-ai-1761717000001.json": `{"type":"kimi-ai","access_token":"kimi-other","base_url":"https://api.kimi.ai/coding/v1"}`,
          },
          client,
          pollAccounts
        ).pipe(Effect.forkChild);
        yield* Deferred.await(hung);
        yield* TestClock.adjust("8 seconds");
        const usages = yield* Fiber.join(polling);
        expect(A.map(usages, (usage) => [usage.account.label, usage.outcome._tag])).toEqual([
          ["kimi-1761717000000", "Ok"],
          ["kimi-ai-1761717000001", "Ok"],
        ]);
        for (const usage of usages) {
          const outcome = usage.outcome;
          if (outcome._tag !== "Ok") continue;
          assertNone(outcome.identity);
          assertNone(outcome.plan);
          expect(A.length(outcome.windows)).toBe(3);
        }
      })
    );
  });

  it.effect("turns a transport failure into that account's outcome", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) =>
        Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, description: "offline" }),
          })
        )
      );
      const usages = yield* runLive({ "claude-me.json": authFiles["claude-me.json"] }, client, pollAccounts);
      expect(A.map(usages, (usage) => usage.outcome._tag)).toEqual(["Failed"]);
    })
  );

  it.effect("reads which account each CLI is signed in to, and builds the panel report", () =>
    Effect.gen(function* () {
      const idToken = `h.${Buffer.from(`{"email":"work@example.com"}`).toString("base64url")}.s`;
      const client = HttpClient.make((request) =>
        Effect.succeed(
          Str.includes("anthropic")(request.url) ? respond(request, claudeBody) : respond(request, "{}", 500)
        )
      );
      const [signedIn, report, again] = yield* runLive(
        {
          "claude-me.json": authFiles["claude-me.json"],
          "codex-work.json": authFiles["codex-work.json"],
          ".claude.json": `{"oauthAccount":{"emailAddress":"me@example.com"},"projects":{}}`,
          ".codex/auth.json": `{"tokens":{"id_token":"${idToken}","access_token":"secret"}}`,
        },
        client,
        Effect.gen(function* () {
          const usage = yield* AccountsUsage;
          const first = yield* loadAccountsReport(O.none());
          return [yield* usage.signedIn, first, yield* loadAccountsReport(O.some(first))] as const;
        })
      );
      expect(A.map(signedIn, (login) => [login.provider, login.label])).toEqual([
        ["claude", "me@example.com"],
        ["codex", "work@example.com"],
      ]);
      expect(report.schemaVersion).toBe("accounts-status/v3");
      expect(
        A.map(report.groups, (group) => [
          group.section,
          A.map(group.rows, (row) => [row.usage.outcome._tag, row.signedIn]),
        ])
      ).toEqual([
        ["claude", [["Ok", true]]],
        ["codex", [["Failed", true]]],
      ]);
      expect(A.map(again.groups, (group) => A.map(group.rows, (row) => row.usage.outcome._tag))).toEqual([
        ["Ok"],
        ["Failed"],
      ]);
    })
  );

  it.effect("marks no account when the CLI config files are missing or unreadable", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => Effect.succeed(respond(request, "{}")));
      const signedIn = yield* runLive(
        { ".claude.json": "{", ".codex/auth.json": `{"tokens":{}}` },
        client,
        Effect.gen(function* () {
          return yield* (yield* AccountsUsage).signedIn;
        })
      );
      expect(signedIn).toEqual([]);
    })
  );

  it.effect("treats a missing auth directory as no accounts and a vanished login as a re-login", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => Effect.succeed(respond(request, "{}")));
      const outcome = yield* runLive(
        {},
        client,
        Effect.gen(function* () {
          const usage = yield* AccountsUsage;
          const listed = yield* usage.accounts;
          const polled = yield* usage.poll(account("gone"));
          return [A.length(listed), polled.outcome._tag];
        })
      );
      expect(outcome).toEqual([0, "NeedsLogin"]);
    })
  );
});

const billingFixtureRef = "op://TEST/costs/credential";
const billingFixtureHash = new Bun.CryptoHasher("sha256").update(billingFixtureRef).digest("hex");
const billingFixtureManifest = (entries: string) => `claudePlans: []
chatgptPlans: []
consoleCredits: []
machines: [{name: local, transport: local}]
mcpServers: {}
failover: {enabled: true, waitForReset: true, pools: []}
${entries}`;
const openaiFixtureEntry = (name: string, fields: string) => `  - name: ${name}
    instanceId: openai_${name}
    displayName: Demo
    apiKeyRef: op://TEST/project/credential
    ${fields}`;

const t3Fixture = (id: string, accountFields: string, usageFields: string) => `{
  "schemaVersion":"t3-usage-snapshot/v1","driver":"claudeAgent","instanceId":"${id}",
  "displayName":"Example","writtenAt":"2026-01-05T00:00:00Z","account":{${accountFields}},
  "usage":{"windows":[{"id":"monthly_spend","kind":"monthly","label":"Monthly","usedPercent":28}],${usageFields}},
  "prepaidCredits":[]
}`;

const claudeSources = (checkedAt: string, reset: string | undefined, earlyReset?: string) => ({
  "snapshots/statusline.json": `{
    "schemaVersion":"accounts-snapshot/v1","provider":"claude","label":"user@example.invalid",
    "capturedAt":"2026-01-04T23:59:00Z","plan":null,
    "windows":[{"kind":"session","scope":null,"usedPercent":20,"resetsAt":${earlyReset === undefined ? "null" : `"${earlyReset}"`}},
      {"kind":"weekly","scope":null,"usedPercent":35,"resetsAt":"2026-01-08T00:00:00Z"}]
  }`,
  ".t3/userdata/usage/instances/demo.json": `{
    "schemaVersion":"t3-usage-snapshot/v1","driver":"claudeAgent","instanceId":"demo",
    "displayName":"Example","writtenAt":"2026-01-05T00:00:00Z","account":{"email":"user@example.invalid","plan":"Pro"},
    "usage":{"checkedAt":"${checkedAt}","windows":[
      {"id":"five_hour","kind":"session","label":"5h","usedPercent":40},
      {"id":"seven_day","kind":"weekly","label":"All","usedPercent":50${reset === undefined ? "" : `,"resetsAt":"${reset}"`}},
      {"id":"seven_day_fable","kind":"weekly","label":"Fable","usedPercent":10${earlyReset === undefined ? "" : `,"resetsAt":"${earlyReset}"`}}],
      "resetCredits":{"availableCount":1,"options":[{"creditId":"f","label":"Fable reset","description":"Demo","availableCount":1}]}},
    "prepaidCredits":[{"id":"demo","unit":"usd","label":"Prepaid","remaining":0}]
  }`,
});

const readClaudeSources = (checkedAt: string, reset?: string, earlyReset?: string) =>
  runLive(
    claudeSources(checkedAt, reset, earlyReset),
    HttpClient.make(() => Effect.die("unexpected HTTP request")),
    loadAccountsReport(O.none())
  );

const claudeFixtureOutcome = (report: AccountsStatusReport) => {
  const rows = A.flatMap(report.groups, (group) => group.rows);
  expect(rows).toHaveLength(1);
  return S.encodeEffect(AccountUsageOutcome)(A.getUnsafe(rows, 0).usage.outcome);
};

it.layer(inheritedPlatform, { timeout: "30 seconds" })("Claude field freshness", (it) => {
  it.layer(TestClock.layer())("snapshot clock", (it) => {
    it.effect("supplements newer statusline totals with recent T3 fields from the same or an unspecified cycle", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        for (const reset of ["2026-01-08T00:00:00Z", undefined]) {
          const report = yield* readClaudeSources("2026-01-04T23:58:00Z", reset);
          const outcome = yield* claudeFixtureOutcome(report);
          expect(outcome).toMatchObject({
            _tag: "Ok",
            plan: "Pro",
            asOf: "2026-01-04T23:59:00.000Z",
            windows: [
              { kind: "session", usedPercent: 20 },
              { kind: "weekly", usedPercent: 35 },
              { kind: "weekly-scoped", scope: "Fable", usedPercent: 10 },
            ],
            credits: [{ label: "Prepaid", remaining: 0 }],
            limitResets: 1,
            resetDetails: { options: [{ label: "Fable reset", availableCount: 1 }] },
          });
          const board = plainBoard(report, 64);
          expect(board).toMatch(/LEFT +SESSION +FABLE/);
          expect(board).toMatch(/65% +80% +90%/);
          expect(board).not.toContain("$0 Prepaid");
        }
      })
    );

    it.effect("expires reset supplements on live merge, cached reuse and staged v3 reads", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const report = yield* readClaudeSources("2026-01-04T23:54:00Z", "2026-01-08T00:00:00Z", "2026-01-05T00:00:00Z");
        const row = A.getUnsafe(A.getUnsafe(report.groups, 0).rows, 0).usage;
        const recent = O.getOrThrow(recentReading([row], row.account, now));
        const before = yield* S.encodeEffect(AccountUsageOutcome)(recent.outcome);
        expect(before).toMatchObject({
          plan: "Pro",
          borrowedAt: { plan: "2026-01-04T23:54:00.000Z" },
          windows: [
            { kind: "session", usedPercent: 20, resetsAt: "2026-01-05T00:00:00.000Z" },
            { usedPercent: 35 },
            { scope: "Fable", usedPercent: 10, borrowedAt: "2026-01-04T23:54:00.000Z" },
          ],
        });
        const text = yield* AccountsStatusReportJson.encode(report);
        const later = DateTime.add(now, { minutes: 1 });
        yield* later.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const reused = O.getOrThrow(recentReading([recent], row.account, later));
        const after = yield* S.encodeEffect(AccountUsageOutcome)(reused.outcome);
        expect(after).toMatchObject({
          plan: "Pro",
          credits: [],
          limitResets: null,
          windows: [{ kind: "session", usedPercent: 20 }, { usedPercent: 35 }],
        });
        expect(after).toHaveProperty("borrowedAt", { plan: "2026-01-04T23:54:00.000Z" });
        expect(after).not.toHaveProperty("resetDetails");
        const primary = AccountUsage.make({
          ...ok(row.account.label, [session(25), weekly(40, inHours(72))]),
          polledAt: O.some(later),
        });
        const merged = A.getUnsafe(dedupeAccountUsages([primary, recent], later), 0);
        const current = yield* S.encodeEffect(AccountUsageOutcome)(merged.outcome);
        expect(current).toMatchObject({
          windows: [{ usedPercent: 25 }, { usedPercent: 40 }],
          plan: "Pro",
          borrowedAt: { plan: "2026-01-04T23:54:00.000Z" },
          credits: [],
        });
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "staged-account-" });
        yield* fs.writeFileString(path.join(root, "account-headroom.json"), text, { mode: 0o600 });
        const stored = yield* readAccountHeadroomSnapshot.pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromEnv({ env: { BEEP_PALANTIRI_STATE_ROOT: root } })
          )
        );
        const decoded = yield* stored.pipe(O.getOrThrow, claudeFixtureOutcome);
        expect(decoded).toEqual(after);
      })
    );

    it.effect("drops stale or different-cycle T3 fields, but keeps the plan name while the week resets alike", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const expired = yield* readClaudeSources("2026-01-04T23:53:00Z", "2026-01-08T00:00:00Z");
        const lastWeek = yield* readClaudeSources("2025-12-30T00:00:00Z", "2026-01-01T00:00:00.400Z");
        const otherCycle = yield* readClaudeSources("2026-01-04T23:58:00Z", "2026-01-07T00:00:00Z");
        for (const [report, plan] of [
          [expired, "Pro"],
          [lastWeek, "Pro"],
          [otherCycle, null],
        ] as const) {
          const outcome = yield* claudeFixtureOutcome(report);
          expect(outcome).toMatchObject({
            _tag: "Ok",
            windows: [{ usedPercent: 20 }, { usedPercent: 35 }],
            plan,
            credits: [],
            limitResets: null,
          });
          expect(outcome).not.toHaveProperty("resetDetails");
        }
      })
    );

    it.effect("keeps the newer T3 totals and never duplicates its model windows", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const report = yield* readClaudeSources("2026-01-05T00:00:00Z", "2026-01-08T00:00:00Z");
        const outcome = yield* claudeFixtureOutcome(report);
        expect(outcome).toMatchObject({
          _tag: "Ok",
          asOf: DateTime.formatIso(now),
          plan: "Pro",
          windows: [{ usedPercent: 40 }, { usedPercent: 50 }, { usedPercent: 10 }],
          credits: [{ remaining: 0 }],
          limitResets: 1,
        });
      })
    );

    it.effect("shows a configured Console grant separately from a configured but unreadable administrator key", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const entry = (name: string, admin: string) => `  - name: ${name}
    instanceId: console_${name}
    displayName: Demo
    defaultModel: example
    apiKeyRef: op://TEST/project/credential
    grants: [{amount: 200, grantedAt: "2026-01-04T00:00:00Z", expiresAt: "2026-01-10T00:00:00Z"}]
    ${admin}`;
        const consoleEntries = [entry("demo", ""), entry("missing", `adminKeyRef: ${billingFixtureRef}`)];
        const manifest = Str.replace(
          billingFixtureManifest(""),
          "consoleCredits: []",
          `consoleCredits:\n${A.join(consoleEntries, "\n")}`
        );
        const report = yield* runLive(
          { ".config/beep/account-pool.yaml": manifest },
          HttpClient.make(() => Effect.die("unexpected billing request")),
          loadAccountsReport(O.none())
        );
        const encoded = yield* AccountsStatusReportJson.encode(report);
        const decoded = yield* AccountsStatusReportJson.decode(encoded);
        expect(decoded.apiCredits).toMatchObject([
          { status: "configured-grant", amount: 200 },
          { status: "admin access unavailable", amount: 200 },
        ]);
        const board = plainBoard(decoded, 64);
        expect(board).toContain("$200.00 grant (configured, balance not readable)");
        expect(board).toContain("Anthropic Console missing · $200.00 configured");
        expect(board).toContain("admin access unavailable");
        expect(board).toContain("expires Jan 10");
        expect(board).not.toContain("$200.00 left");
        expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
      })
    );
  });
});

it.layer(inheritedPlatform, { timeout: "30 seconds" })("account snapshot and credit boundaries", (it) => {
  it.effect(
    "uses checkedAt for duplicate emails, keeps anonymous instance IDs and shows why a snapshot is unreadable",
    () =>
      Effect.gen(function* () {
        const base = ".t3/userdata/usage/instances";
        const email = '"email":"shared@example.invalid"';
        const checked = '"checkedAt":"2026-01-04T23:59:00Z"';
        const files = {
          [`${base}/older.json`]: t3Fixture("older", email, '"checkedAt":"2026-01-03T00:00:00Z"'),
          [`${base}/newer.json`]: t3Fixture("newer", email, checked),
          [`${base}/anonymous.json`]: t3Fixture("anonymous", "", checked),
          [`${base}/denied.json`]: t3Fixture("denied", "", `${checked},"needsUsageAccess":true`),
          [`${base}/failed.json`]: t3Fixture("failed", "", `${checked},"unavailable":{"reason":"probeFailed"}`),
          [`${base}/token.json`]: t3Fixture("token", "", `${checked},"unavailable":{"reason":"unsupported"}`),
        };
        const usages = yield* runLive(
          files,
          HttpClient.make(() => Effect.die("unexpected HTTP request")),
          pollAccounts
        );
        expect(usages).toHaveLength(5);
        for (const [label, reason] of [
          ["denied", "needs-usage-access"],
          ["failed", "read-failed"],
          ["token", "unsupported"],
        ])
          expect(usages).toContainEqual(
            expect.objectContaining({
              account: expect.objectContaining({ label, origin: "t3" }),
              outcome: expect.objectContaining({ _tag: "Failed", reason }),
            })
          );
        const board = plainBoard(reportOf(usages));
        expect(board).toMatch(/token +unreadable/);
        expect(board).toContain("no usage data, as for any setup token");
        expect(usages).toContainEqual(
          expect.objectContaining({ account: expect.objectContaining({ label: "anonymous" }) })
        );
        const shared = A.findFirst(usages, (row) => row.account.label === "shared@example.invalid");
        expect(O.getOrUndefined(shared)).toMatchObject({
          account: { source: expect.stringContaining("/newer.json") },
          outcome: { _tag: "Ok", windows: [{ kind: "cycle", usedPercent: 28 }] },
        });
      })
  );

  it.effect("keeps the statusline reading when the T3 snapshot directory cannot be listed", () =>
    Effect.gen(function* () {
      const files = {
        ".t3/userdata/usage/instances": "occupied",
        "snapshots/claude.json": `{
          "schemaVersion":"accounts-snapshot/v1","provider":"claude","label":"fallback@example.invalid",
          "capturedAt":"2026-01-04T23:50:00Z","plan":null,
          "windows":[{"kind":"weekly","scope":null,"usedPercent":35,"resetsAt":null}]
        }`,
      };
      const usages = yield* runLive(
        files,
        HttpClient.make(() => Effect.die("unexpected HTTP request")),
        pollAccounts
      );
      expect(usages).toMatchObject([
        {
          account: { label: "fallback@example.invalid" },
          outcome: { _tag: "Ok", windows: [{ kind: "weekly", usedPercent: 35 }] },
        },
      ]);
    })
  );

  it.effect("shows positive Venice cash separately and distinguishes configured Gemini credit", () =>
    Effect.gen(function* () {
      const files = {
        ".config/beep/account-pool.yaml":
          billingFixtureManifest(`venice: {keyRef: ${billingFixtureRef}, monthlyAmount: 200}
gemini: {monthlyAmount: 100}`),
        [`.config/beep/account-pool/venice-default-${billingFixtureHash}.key`]: "fixture",
      };
      const client = HttpClient.make((request) =>
        Effect.succeed(respond(request, '{"balances":{"bundledCredits":80.25,"usd":12.50}}'))
      );
      const report = yield* runLive(files, client, loadAccountsReport(O.none()));
      expect(report.apiCredits).toMatchObject([
        { status: "measured", remaining: 80.25, usd: 12.5 },
        { status: "configured", amount: 100 },
      ]);
      const board = plainBoard(report, 64);
      expect(board).toContain("$80.25 of $200.00 left");
      expect(board).toContain("USD $12.50");
      expect(board).toContain("Gemini monthly cap · configured $100.00");
    })
  );

  it.effect("reports an unavailable balance when the cache directory cannot be created and keeps configured rows", () =>
    Effect.gen(function* () {
      const files = {
        ".config/beep/account-pool.yaml":
          billingFixtureManifest(`venice: {keyRef: ${billingFixtureRef}, monthlyAmount: 200}
gemini: {monthlyAmount: 100}`),
        ".cache/beep/account-credits": "occupied",
        [`.config/beep/account-pool/venice-default-${billingFixtureHash}.key`]: "fixture",
      };
      const report = yield* runLive(
        files,
        HttpClient.make(() => Effect.die("poll without a cache lock")),
        loadAccountsReport(O.none())
      );
      expect(report.apiCredits).toMatchObject([
        { label: "Venice bundled", status: "unavailable" },
        { label: "Gemini monthly cap", status: "configured", amount: 100 },
      ]);
      const board = plainBoard(report, 64);
      expect(board).toContain("$200.00 monthly allowance (configured, balance unavailable)");
      expect(board).not.toContain("grant");
      expect(A.every(linesOf(board), (line) => Fmt.width(line) <= 64)).toBe(true);
    })
  );

  it.layer(TestClock.layer())("grant calendar", (it) => {
    it.effect(
      "distinguishes missing configuration, upcoming, expired, missing administrator and unstaged keys without HTTP",
      () =>
        Effect.gen(function* () {
          yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
          const active = 'grants: [{amount: 100, grantedAt: "2025-12-15T00:00:00Z", monthly: true}]';
          const entries = [
            openaiFixtureEntry("empty", ""),
            openaiFixtureEntry(
              "future",
              'grants: [{amount: 50, grantedAt: "2026-03-01T00:00:00Z", monthly: true}, {amount: 25, grantedAt: "2026-02-01T00:00:00Z", monthly: true}]'
            ),
            openaiFixtureEntry(
              "past",
              'grants: [{amount: 30, grantedAt: "2025-12-30T00:00:00Z", expiresAt: "2026-01-05T00:00:00Z"}]'
            ),
            openaiFixtureEntry("restricted", active),
            openaiFixtureEntry("unstaged", `adminKeyRef: ${billingFixtureRef}\n    ${active}`),
            openaiFixtureEntry("disabled", "enabled: false"),
          ];
          const files = {
            ".config/beep/account-pool.yaml": billingFixtureManifest(`openaiCredits:\n${A.join(entries, "\n")}`),
          };
          const report = yield* runLive(
            files,
            HttpClient.make(() => Effect.die("unexpected HTTP request")),
            loadAccountsReport(O.none())
          );
          expect(report.apiCredits).toMatchObject([
            { status: "grant not configured" },
            { status: "upcoming", amount: 25, expiresAt: DateTime.makeUnsafe("2026-03-01T00:00:00Z") },
            { status: "expired", remaining: 0, expiresAt: now },
            { status: "configured-grant", amount: 100, expiresAt: DateTime.makeUnsafe("2026-01-15T00:00:00Z") },
            { status: "admin access unavailable", amount: 100 },
          ]);
          expect(plainBoard(report, 64)).toContain("expired Jan 5");
        })
    );

    it.effect("does not advertise partial spend when the costs API omits its next cursor", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const entry = openaiFixtureEntry(
          "demo",
          `adminKeyRef: ${billingFixtureRef}
    grants: [{amount: 100, grantedAt: "2026-01-01T00:00:00Z", monthly: true}]`
        );
        const files = {
          ".config/beep/account-pool.yaml": billingFixtureManifest(`openaiCredits:\n${entry}`),
          [`.config/beep/account-pool/openaiadmin-demo-${billingFixtureHash}.key`]: "fixture",
        };
        let calls = 0;
        const client = HttpClient.make((request) => {
          calls++;
          return Effect.succeed(
            respond(request, '{"has_more":true,"data":[{"results":[{"amount":{"value":5,"currency":"usd"}}]}]}')
          );
        });
        yield* runLive(
          files,
          client,
          Effect.gen(function* () {
            const report = yield* loadAccountsReport(O.none());
            const cached = yield* loadAccountsReport(O.some(report));
            expect(cached.apiCredits).toMatchObject([
              {
                label: "OpenAI Platform demo",
                status: "unavailable",
                amount: 100,
                expiresAt: DateTime.makeUnsafe("2026-02-01T00:00:00Z"),
              },
            ]);
            expect(cached.apiCredits?.[0]).not.toHaveProperty("remaining");
            expect(calls).toBe(1);
          })
        );
      })
    );
  });
});

it.layer(inheritedPlatform, { timeout: "30 seconds" })("local snapshots", (it) => {
  it.layer(TestClock.layer())("cache persistence clock", (it) => {
    it.effect("keeps the measured balance and observation time if cache rename fails", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const fs = yield* FileSystem.FileSystem;
        const ref = "op://TEST/venice/credential";
        const hash = new Bun.CryptoHasher("sha256").update(ref).digest("hex");
        const files = {
          ".config/beep/account-pool.yaml": `claudePlans: []
chatgptPlans: []
consoleCredits: []
openaiCredits: []
venice: {keyRef: ${ref}, monthlyAmount: 200}
machines: [{name: local, transport: local}]
mcpServers: {}
failover: {enabled: true, waitForReset: true, pools: []}`,
          [`.config/beep/account-pool/venice-default-${hash}.key`]: "fixture",
        };
        const client = HttpClient.make((request) =>
          Effect.succeed(respond(request, '{"balances":{"bundledCredits":42,"usd":null}}'))
        );
        let attempted = false;
        const failing = FileSystem.make({
          ...fs,
          rename: (from, to) => {
            attempted = true;
            return fs.rename(`${from}.missing`, to);
          },
        });
        const report = yield* runLive(files, client, loadAccountsReport(O.none())).pipe(
          Effect.provideService(FileSystem.FileSystem, failing)
        );
        expect(attempted).toBe(true);
        expect(report.apiCredits?.[0]).toMatchObject({ status: "measured", remaining: 42, asOf: now });
      })
    );
  });
  it.layer(TestClock.layer())("billing clock", (it) => {
    it.effect("reads T3 model limits and reset options, prices paginated grants and keeps last good balances", () =>
      Effect.gen(function* () {
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const ref = "op://TEST/billing/credential";
        const hash = new Bun.CryptoHasher("sha256").update(ref).digest("hex");
        const manifest = `
claudePlans:
  - {name: alpha, instanceId: claude_alpha, displayName: Alpha, defaultModel: example, tokenRef: op://TEST/token/credential, email: alpha@example.invalid}
chatgptPlans: []
consoleCredits:
  - name: demo
    instanceId: console_demo
    displayName: Demo
    defaultModel: example
    apiKeyRef: op://TEST/project/credential
    adminKeyRef: ${ref}
    grants:
      - {amount: 200, grantedAt: "2026-01-01T00:00:00Z", expiresAt: "2026-01-07T00:00:00Z"}
openaiCredits:
  - name: demo
    instanceId: openai_demo
    displayName: Demo
    apiKeyRef: op://TEST/project/credential
    adminKeyRef: ${ref}
    grants:
      - {amount: 25, grantedAt: "2026-01-04T00:00:00Z", expiresAt: "2026-01-06T00:00:00Z"}
      - {amount: 100, grantedAt: "2025-12-01T00:00:00Z", monthly: true}
      - {amount: 75, grantedAt: "2026-01-08T00:00:00Z", monthly: true}
venice: {keyRef: ${ref}, monthlyAmount: 200}
gemini: {monthlyAmount: 100}
machines: [{name: local, transport: local}]
mcpServers: {}
failover: {enabled: true, waitForReset: true, pools: []}
`;
        const files = {
          ".config/beep/account-pool.yaml": manifest,
          [`.config/beep/account-pool/anthropicadmin-demo-${hash}.key`]: "fixture",
          [`.config/beep/account-pool/openaiadmin-demo-${hash}.key`]: "fixture",
          [`.config/beep/account-pool/venice-default-${hash}.key`]: "fixture",
          "snapshots/old.json":
            '{"schemaVersion":"accounts-snapshot/v1","provider":"claude","label":"alpha@example.invalid","capturedAt":"2026-01-04T20:00:00Z","plan":null,"windows":[]}',
          ".t3/userdata/usage/instances/claude_alpha.json": `{
 "schemaVersion":"t3-usage-snapshot/v1","writtenAt":"2026-01-05T00:00:00Z","driver":"claudeAgent","displayName":"Alpha","instanceId":"claude_alpha","account":{},
 "usage":{"checkedAt":"2026-01-04T23:59:00Z","windows":[
 {"id":"five_hour","kind":"session","label":"5h","usedPercent":30},
 {"id":"seven_day","kind":"weekly","label":"All","usedPercent":40},
 {"id":"seven_day_fable","kind":"weekly","label":"Fable","usedPercent":20},
 {"id":"future","kind":"other","label":"Unknown","usedPercent":20}],
 "resetCredits":{"availableCount":2,"nextExpiresAt":"2026-01-08T00:00:00Z","options":[
 {"creditId":"a","description":"a","label":"Weekly reset","availableCount":1},
 {"creditId":"b","description":"b","label":"Fable reset","availableCount":1}]}},
 "prepaidCredits":[{"id":"x","unit":"usd","label":"prepaid","remaining":50}]}`,
        };
        let calls = 0;
        const client = HttpClient.make((request) => {
          calls++;
          if (calls > 4) return Effect.succeed(respond(request, "{}", 403));
          if (Str.includes("anthropic")(request.url))
            return Effect.succeed(
              respond(
                request,
                calls > 1 && O.isSome(UrlParams.getFirst(request.urlParams, "page"))
                  ? '{"has_more":false,"data":[]}'
                  : '{"has_more":true,"next_page":"more","data":[{"results":[{"amount":"125.5","currency":"USD"}]}]}'
              )
            );
          if (Str.includes("openai")(request.url))
            return Effect.succeed(
              respond(request, '{"has_more":false,"data":[{"results":[{"amount":{"currency":"usd","value":0.25}}]}]}')
            );
          return Effect.succeed(respond(request, '{"balances":{"bundledCredits":135.14,"usd":-0.004}}'));
        });
        yield* runLive(
          files,
          client,
          Effect.gen(function* () {
            const report = yield* loadAccountsReport(O.none());
            const board = plainBoard(report, 100);
            for (const part of ["API credits", "$135.14 of $200.00", "configured $100.00", "$124.75 of $125.00"])
              expect(board).toContain(part);
            expect(board).toMatch(/60% +\S+ +80%/);
            assertSome(O.flatMap(claudeRowOf(report), limitResetsOf), 2);
            expect(report.groups[0]?.rows[0]?.usage.outcome).toMatchObject({
              credits: [{ label: "prepaid", remaining: 50 }],
              resetDetails: { nextExpiresAt: DateTime.makeUnsafe("2026-01-08T00:00:00Z") },
            });
            expect(report.apiCredits?.[0]).toMatchObject({
              label: "Anthropic Console demo",
              status: "measured",
              amount: 200,
            });
            expect(report.apiCredits?.[0]?.remaining).toBeCloseTo(198.745);
            expect(report.apiCredits?.[1]?.expiresAt).toEqual(DateTime.makeUnsafe("2026-01-06T00:00:00Z"));
            expect(report.groups[0]?.rows).toHaveLength(1);
            expect(report.groups[0]?.rows[0]?.usage.account.label).toBe("alpha@example.invalid");
            yield* loadAccountsReport(O.some(report));
            expect(calls).toBe(4);
            yield* TestClock.adjust("16 minutes");
            const stale = yield* loadAccountsReport(O.some(report));
            expect(stale.apiCredits?.[0]).toMatchObject({
              status: "admin access unavailable",
              remaining: expect.closeTo(198.745),
            });
            expect(stale.groups[0]?.rows[0]?.estimated).toBe(true);
            yield* TestClock.adjust("2 days");
            const expired = yield* loadAccountsReport(O.none());
            const [consoleRow, openaiRow] = expired.apiCredits ?? [];
            expect(openaiRow).toMatchObject({ amount: 100 });
            expect(openaiRow).not.toHaveProperty("remaining");
            expect(consoleRow).toMatchObject({ status: "expired", remaining: 0 });
          })
        );
      })
    );
  });
  const snapshot = `{"schemaVersion":"accounts-snapshot/v1","provider":"cursor","label":"me@example.com","capturedAt":"2026-01-04T21:00:00.000Z","plan":"Ultra","windows":[{"kind":"cycle","scope":null,"usedPercent":14,"resetsAt":"2026-01-05T10:00:00.000Z"},{"kind":"cycle-scoped","scope":"Auto","usedPercent":11,"resetsAt":null}]}`;

  it.effect("shows a snapshot file as a row and skips one it cannot read", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => Effect.succeed(respond(request, "{}")));
      const usages = yield* runLive(
        { "snapshots/cursor.json": snapshot, "snapshots/broken.json": "{", "snapshots/notes.txt": "x" },
        client,
        pollAccounts
      );
      expect(A.map(usages, (usage) => [usage.account.provider, usage.account.label, usage.outcome._tag])).toEqual([
        ["cursor", "me@example.com", "Ok"],
      ]);
      const board = plainBoard(reportOf(usages));
      expect(board).toMatch(/ACCOUNT +CYCLE LEFT +SESSION +AUTO +RESETS +READ/);
      expect(board).toMatch(/Cursor +▒+░+ +86% +- +89% +10h 0m +3h old/);
    })
  );

  it.effect("does not poll a provider that only exists as a snapshot", () =>
    Effect.gen(function* () {
      const client = HttpClient.make((request) => Effect.succeed(respond(request, "{}")));
      const outcome = yield* runLive(
        { "claude-me.json": authFiles["claude-me.json"] },
        client,
        Effect.gen(function* () {
          const usage = yield* AccountsUsage;
          const listed = yield* usage.accounts;
          const polled = yield* Effect.forEach(
            listed,
            (ref) => usage.poll(AccountRef.make({ provider: "cursor", label: ref.label, source: ref.source })),
            { concurrency: 1 }
          );
          return A.map(polled, (row) => row.outcome._tag);
        })
      );
      expect(outcome).toEqual(["Failed"]);
    })
  );
});

const runAccounts = Command.runWith(accountsCommand, { version: "0.0.0" });

const captureOutput = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const current = yield* Console.Console;
  let output = A.empty<string>();
  yield* effect.pipe(
    Effect.provideService(Console.Console, {
      ...current,
      log: (...values: ReadonlyArray<unknown>) => {
        output = A.appendAll(
          output,
          A.map(values, (value) => `${value}`)
        );
      },
    })
  );
  return A.join(output, "\n");
});

describe("accounts status command", () => {
  it.layer(inheritedPlatform, { timeout: "30 seconds" })((it) => {
    it.effect("prints the ranked report as text and as one JSON document", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "accounts-command-test-" });
        const snapshots = path.join(root, "snapshots");
        yield* fs.makeDirectory(snapshots);
        yield* fs.writeFileString(
          path.join(snapshots, "cursor.json"),
          `{"schemaVersion":"accounts-snapshot/v1","provider":"cursor","label":"me@example.com","capturedAt":"2026-01-04T21:00:00.000Z","plan":null,"windows":[{"kind":"cycle","scope":null,"usedPercent":14,"resetsAt":null}]}`
        );
        const run = (args: ReadonlyArray<string>) =>
          captureOutput(runAccounts(args)).pipe(
            Effect.provideService(
              HttpClient.HttpClient,
              HttpClient.make((request) => Effect.succeed(respond(request, "{}")))
            ),
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromEnv({
                env: {
                  BEEP_ACCOUNTS_AUTH_DIR: path.join(root, "auth"),
                  BEEP_ACCOUNTS_SNAPSHOT_DIR: snapshots,
                  HOME: root,
                },
              })
            )
          );
        const cache = path.join(root, ".local/state/beep/palantiri/account-headroom.json");
        const text = yield* run(["status"]);
        const cacheExists = yield* fs.exists(cache);
        expect(cacheExists).toBe(true);
        yield* fs.remove(cache);
        expect(text).toContain("SuperGrok Heavy");
        expect(text).toMatch(/Cursor +[█░]+ +86%/);
        const json = yield* run(["status", "--json"]);
        expect(json).toContain('"schemaVersion":"accounts-status/v3"');
        expect(json).toContain('"section":"supergrok"');
        expect(json).toContain('"provider":"cursor"');
        const staged = yield* fs.readFileString(cache).pipe(Effect.flatMap(AccountsStatusReportJson.decode));
        expect(staged.schemaVersion).toBe("accounts-status/v3");
        yield* fs.remove(cache);
        // Without a terminal the live screen prints the board once and ends.
        const live = yield* run(["--every", "30"]);
        expect(live).toContain(" Accounts  updated ");
        expect(live).toMatch(/Cursor +[█░]+ +86%/);
        const liveCacheExists = yield* fs.exists(cache);
        expect(liveCacheExists).toBe(true);
      })
    );
  });
});

describe("accounts command", () => {
  it("registers the status subcommand", () => {
    expect(accountsCommand.name).toBe("accounts");
    expect(A.flatMap(accountsCommand.subcommands, (group) => A.map(group.commands, (command) => command.name))).toEqual(
      ["status", "serve", "secrets-layout", "pool"]
    );
  });
});

// A key the screen reads: a typed character, or a key press such as Ctrl+C.
type ScreenKey = string | KeyInput.Encoded;

const runScreen = Effect.fnUntraced(function* (
  usage: Effect.Effect<ReadonlyArray<AccountUsage>, AccountsError>,
  keys: ReadonlyArray<ScreenKey>
) {
  const terminal = yield* TestTerminal.make({ columns: 90, rows: 40 });
  const build3 = yield* Layer.build(Layer.mergeAll(terminal.layer, MemoryFileSystem.layer, Path.layer));
  const screenTerminal = Context.get(build3, Terminal.Terminal);
  const fs = Context.get(build3, FileSystem.FileSystem);
  const staged = yield* Ref.make(0);
  const observedFs = FileSystem.make({
    ...fs,
    rename: Effect.fnUntraced(function* (from, to) {
      yield* fs.rename(from, to);
      yield* Ref.update(staged, (count) => count + 1);
    }),
  });
  const poller = AccountsUsage.of({
    accounts: Effect.succeed([]),
    poll: Effect.fn("AccountsUsage.poll")(function* (ref: AccountRef) {
      return failed(ref.label);
    }),
    snapshots: usage,
    signedIn: Effect.succeed([]),
  });
  const screen = yield* watchAccounts(Duration.seconds(30)).pipe(
    Effect.provideService(Terminal.Terminal, screenTerminal),
    Effect.provideService(AccountsUsage, poller),
    Effect.provideService(FileSystem.FileSystem, observedFs),
    Effect.provideService(Path.Path, Context.get(build3, Path.Path)),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { BEEP_PALANTIRI_STATE_ROOT: "/fixture/palantiri" } })
    ),
    Effect.forkChild
  );
  // Let a second of screen time pass before each key: the first poll lands,
  // and a poll asked for with `r` starts on the next tick.
  yield* Effect.forEach(
    keys,
    (key) =>
      TestClock.adjust("1 second").pipe(Effect.andThen(P.isString(key) ? terminal.type(key) : terminal.input([key]))),
    { concurrency: 1, discard: true }
  );
  yield* Fiber.join(screen);
  return {
    output: yield* terminal.output,
    staged: yield* Ref.get(staged),
    snapshot: yield* fs
      .readFileString("/fixture/palantiri/account-headroom.json")
      .pipe(Effect.option, Effect.map(O.flatMap(AccountsStatusReportJson.decodeOption))),
  };
});

describe("live accounts screen", () => {
  it.effect("draws the board, polls again on r, and restores the screen on q", () =>
    Effect.gen(function* () {
      const { output, staged, snapshot } = yield* runScreen(
        Effect.succeed([ok("me@example.com", [weekly(10, inHours(5))])]),
        ["x", "r", "q"]
      );
      expect(Str.startsWith("\u001b[?1049h")(output)).toBe(true);
      expect(Str.endsWith("\u001b[?25h\u001b[?1049l")(output)).toBe(true);
      expect(output).toContain("polling");
      expect(output).toContain("me@example.com");
      expect(output).toContain("r refresh");
      expect(staged).toBe(2); // Initial poll plus r; x/redraw does not publish.
      assertSome(
        O.map(snapshot, (report) => report.schemaVersion),
        "accounts-status/v3"
      );
    })
  );

  it.effect("keeps waiting when a poll fails, and quits on Ctrl+C or a closed input", () =>
    Effect.gen(function* () {
      const { output, staged, snapshot } = yield* runScreen(
        Effect.fail(AccountsError.make({ reason: "io", message: "disk gone" })),
        [{ name: "c", ctrl: true }]
      );
      expect(output).toContain("polling every account");
      expect(output).toContain("poll failed: disk gone · next poll");
      expect(output).toContain("no reading yet");
      expect(staged).toBe(0);
      assertNone(snapshot);
      expect(Str.endsWith("\u001b[?1049l")(output)).toBe(true);
    })
  );
});

describe("Junie direct balance", () => {
  it.effect.prop(
    "round trips Junie balance and credential wire schemas",
    [Arbitrary.schema(JunieAuthTestBody), Arbitrary.schema(JunieStoredCredential)],
    Effect.fnUntraced(function* ([balance, credential]) {
      const argument = S.toEquivalence(JunieAuthTestBody);
      const argument1 = S.decodeEffect(JunieAuthTestBody);
      const value8 = yield* S.encodeEffect(JunieAuthTestBody)(balance);
      const argument12 = yield* argument1(value8);
      assertTrue(argument(argument12, balance));
      const argument2 = S.toEquivalence(JunieStoredCredential);
      const argument3 = S.decodeEffect(JunieStoredCredential);
      const value9 = yield* S.encodeEffect(JunieStoredCredential)(credential);
      const argument33 = yield* argument3(value9);
      assertTrue(argument2(argument33, credential));
    }),
    { arbitrary: fcRuns(24) }
  );
  const body =
    '{"active":true,"authType":"","balanceLeft":880000,"balanceUnit":"CREDITS","licenseType":"AIP","meta":null}';
  it("decodes the live wire shape and keeps balance separate from cycle limits", () => {
    assertSome(
      JunieAuthTestBodyJson.decodeOption(body),
      JunieAuthTestBody.make({
        active: O.some(true),
        authType: O.some(""),
        balanceLeft: O.some(880000),
        balanceUnit: O.some("CREDITS"),
        licenseType: O.some("AIP"),
        meta: O.none(),
      })
    );
    const outcome = junieUsageOutcome({ identity: O.some("synthetic@example.com"), status: 200, body });
    expect(outcome._tag).toBe("Ok");
    if (outcome._tag !== "Ok") return;
    assertSome(outcome.plan, "JetBrains AI Pro");
    expect(outcome.windows).toEqual([]);
    expect(outcome.credits[0]?.remaining).toBe(8.8);
    assertNone(outcome.credits[0]?.limit ?? O.some(0));
    const usage = AccountUsage.make({
      account: AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" }),
      outcome,
    });
    expect(rankAccount(usage, DateTime.makeUnsafe(0)).availability).toBe("ready");
    expect(accountSection("junie")).toBe("junie");
  });
  it("retains last-good balances when JetBrains AI activity is absent or null", () => {
    const account = AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" });
    const previous = [
      AccountUsage.make({ account, outcome: junieUsageOutcome({ identity: O.none(), status: 200, body }) }),
    ];
    for (const text of ["{}", '{"active":null,"balanceLeft":null}']) {
      const outcome = junieUsageOutcome({ identity: O.none(), status: 200, body: text });
      expect(outcome).toEqual(
        AccountUsageOutcome.cases.Failed.make({ detail: "JetBrains AI activity is unavailable" })
      );
      const retained = retainLastGood(
        [AccountUsage.make({ account, outcome })],
        previous,
        DateTime.makeUnsafe(0),
        DateTime.makeUnsafe(0)
      )[0]?.outcome;
      expect(retained).toMatchObject({ _tag: "Ok", credits: [{ remaining: 8.8 }] });
      if (retained?._tag === "Ok") assertSome(retained.asOf, DateTime.makeUnsafe(0));
    }
    expect(junieUsageOutcome({ identity: O.none(), status: 200, body: '{"active":false}' })._tag).toBe("NeedsLogin");
  });
  it("treats an HTTP 407 from auth/test as a Junie login rejection", () => {
    expect(junieUsageOutcome({ identity: O.none(), status: 407, body: "" })._tag).toBe("NeedsLogin");
  });
  it("uses Junie-specific instructions for a rejected auth/test", () => {
    expect(junieUsageOutcome({ identity: O.none(), status: 401, body: "" })).toEqual(
      AccountUsageOutcome.cases.NeedsLogin.make({
        detail: "JetBrains rejected the Junie login; run `junie` and sign in again",
      })
    );
  });
  it("tells an unlicensed Junie account to sign in with the licensed one", () => {
    expect(junieUsageOutcome({ identity: O.none(), status: 200, body: '{"active":false}' })).toEqual(
      AccountUsageOutcome.cases.NeedsLogin.make({
        detail: "no active JetBrains AI license on this account; run `junie` and sign in with the licensed one",
      })
    );
  });
  it("retains last-good Junie balances for transient failures and clears inactive accounts", () => {
    const account = AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" });
    const previous = [
      AccountUsage.make({ account, outcome: junieUsageOutcome({ identity: O.none(), status: 200, body }) }),
    ];
    for (const detail of ["JetBrains AI poll timed out", "JetBrains AI request is unavailable"]) {
      const next = [AccountUsage.make({ account, outcome: AccountUsageOutcome.cases.Failed.make({ detail }) })];
      const retained = retainLastGood(next, previous, DateTime.makeUnsafe(0), DateTime.makeUnsafe(0))[0]?.outcome;
      expect(retained?._tag).toBe("Ok");
      if (retained?._tag === "Ok") assertSome(retained.asOf, DateTime.makeUnsafe(0));
    }
    const inactive = [
      AccountUsage.make({
        account,
        outcome: junieUsageOutcome({ identity: O.none(), status: 200, body: '{"active":false}' }),
      }),
    ];
    expect(retainLastGood(inactive, previous, DateTime.makeUnsafe(0), DateTime.makeUnsafe(0))).toEqual(inactive);
  });
  it("ranks nonpositive balances unavailable without fabricating a window", () => {
    const outcome = junieUsageOutcome({
      identity: O.none(),
      status: 200,
      body: '{"active":true,"balanceLeft":0,"balanceUnit":"CREDITS","licenseType":"AIP"}',
    });
    expect(outcome._tag).toBe("Ok");
    expect(
      rankAccount(
        AccountUsage.make({
          account: AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" }),
          outcome,
        }),
        DateTime.makeUnsafe(0)
      ).availability
    ).toBe("unavailable");
    const spent = AccountUsage.make({
      account: AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" }),
      outcome,
    });
    expect(plainBoard(reportOf([spent]))).toMatch(/synthetic +no credits/);
  });
  it("rejects unsupported credential envelopes", () => {
    assertNone(JunieStoredCredentialJson.decodeOption('{"simpleToken":"synthetic"}'));
    assertSome(
      JunieStoredCredentialJson.decodeOption(
        '{"jbAccount":{"access_token":"synthetic-access","refresh_token":"synthetic-refresh","expires_in":3600,"name":"Synthetic Name"}}'
      ),
      JunieStoredCredential.make({
        jbAccount: {
          access_token: Redacted.make("synthetic-access"),
          refresh_token: Redacted.make("synthetic-refresh"),
          expires_in: 3600,
          email: O.none(),
          name: O.some("Synthetic Name"),
          id_token: O.none(),
        },
      })
    );
  });
  it("keeps last-good balances for transient OAuth failures and clears definitive rejections", () => {
    const account = AccountRef.make({ provider: "junie", label: "synthetic", source: "synthetic" });
    const previous = [
      AccountUsage.make({ account, outcome: junieUsageOutcome({ identity: O.none(), status: 200, body }) }),
    ];
    for (const status of [503, 429, 403]) {
      const refresh = junieRefreshOutcome({ status, body: "" });
      assertFailure(
        refresh,
        AccountUsageOutcome.cases.Failed.make({ detail: `JetBrains OAuth refresh answered HTTP ${status}` })
      );
      const retained = retainLastGood(
        [AccountUsage.make({ account, outcome: refresh.failure })],
        previous,
        DateTime.makeUnsafe(0),
        DateTime.makeUnsafe(0)
      )[0]?.outcome;
      expect(retained).toMatchObject({ _tag: "Ok", credits: [{ remaining: 8.8 }] });
      if (retained?._tag === "Ok") assertSome(retained.asOf, DateTime.makeUnsafe(0));
    }
    for (const status of [400, 401]) {
      const refresh = junieRefreshOutcome({ status, body: "" });
      assertFailure(
        refresh,
        AccountUsageOutcome.cases.NeedsLogin.make({
          detail: `JetBrains OAuth refresh answered HTTP ${status}; run \`junie\` and sign in again`,
        })
      );
      const next = [AccountUsage.make({ account, outcome: refresh.failure })];
      expect(retainLastGood(next, previous, DateTime.makeUnsafe(0), DateTime.makeUnsafe(0))).toEqual(next);
    }
  });
  it("accepts rotated, unchanged and omitted refresh tokens", () => {
    for (const body of [
      '{"access_token":"synthetic-access","refresh_token":"synthetic-new","expires_in":3600}',
      '{"access_token":"synthetic-access","refresh_token":"synthetic-stored","expires_in":3600}',
      '{"access_token":"synthetic-access","expires_in":3600}',
    ]) {
      const decoded = JunieRefreshBodyJson.decodeOption(body);
      assertSome(
        decoded,
        JunieRefreshBody.make({
          access_token: Redacted.make("synthetic-access"),
          refresh_token: Str.includes("synthetic-new")(body)
            ? O.some(Redacted.make("synthetic-new"))
            : Str.includes("refresh_token")(body)
              ? O.some(Redacted.make("synthetic-stored"))
              : O.none(),
          expires_in: 3600,
          id_token: O.none(),
        })
      );
      assertSuccess(junieRefreshOutcome({ status: 200, body }), decoded.value);
    }
    assertFailure(
      junieRefreshOutcome({ status: 401, body: "" }),
      AccountUsageOutcome.cases.NeedsLogin.make({
        detail: "JetBrains OAuth refresh answered HTTP 401; run `junie` and sign in again",
      })
    );
  });
});

class JunieRequests extends Context.Service<JunieRequests, Ref.Ref<ReadonlyArray<ReadonlyArray<string | undefined>>>>()(
  "@beep/repo-cli/test/accounts-usage.test/JunieRequests"
) {}

class JunieGrantRefreshTokens extends Context.Service<JunieGrantRefreshTokens, Ref.Ref<ReadonlyArray<string>>>()(
  "@beep/repo-cli/test/accounts-usage.test/JunieGrantRefreshTokens"
) {}

const junieTestLayer = (
  files: Readonly<Record<string, string>>,
  rotated: boolean,
  storedStatus = 401,
  freshStatus = 200,
  oauthStatus = 200,
  detailed = false,
  optionsBody = '{"aiAccessOptions":[{"type":"LICENSE","aiAccessEnabled":true,"code":"WS","licenseId":"synthetic-ws","validThrough":"2099-01-01"},{"type":"license","aiAccessEnabled":true,"code":"AIP","licenseId":"synthetic-aip","validThrough":"2099-01-01"}]}',
  quotaStatus = 200,
  audienceRotated = false,
  delayedDetailed = false,
  overrides: {
    readonly exchangeBody?: string;
    readonly quotaBody?: string;
    readonly status?: Readonly<Record<string, (call: number) => number>>;
    readonly quotaDelay?: Duration.Duration;
    readonly quotaResponseHeaders?: Readonly<Record<string, string>>;
  } = {}
) => {
  const root = "/accounts-test";
  const requests = Layer.mergeAll(
    Layer.effect(JunieRequests, Ref.make<ReadonlyArray<ReadonlyArray<string | undefined>>>(A.empty())),
    Layer.effect(JunieGrantRefreshTokens, Ref.make<ReadonlyArray<string>>(A.empty()))
  );
  const client = Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const seen = yield* JunieRequests;
      const grantRefreshTokens = yield* JunieGrantRefreshTokens;
      const calls = yield* Ref.make(HashMap.empty<string, number>());
      const oauthBody = (request: HttpClientRequest.HttpClientRequest) => {
        const switched =
          request.body._tag === "Uint8Array" &&
          Str.includes("switch_audience")(new TextDecoder().decode(request.body.body));
        if (rotated || (audienceRotated && switched))
          return '{"access_token":"synthetic-fresh","refresh_token":"synthetic-rotated","expires_in":3600}';
        return detailed
          ? '{"access_token":"synthetic-fresh","refresh_token":"synthetic-refresh","id_token":"synthetic-id","expires_in":3600}'
          : '{"access_token":"synthetic-fresh","refresh_token":"synthetic-refresh","expires_in":3600}';
      };
      const detailedBodies = HashMap.make(
        ["https://api.jetbrains.cloud/user-management/api/ai-access-options", optionsBody],
        [
          "https://api.jetbrains.ai/auth/jetbrains-jwt/provide-access/license/v2",
          overrides.exchangeBody ?? '{"token":"synthetic-grazie"}',
        ],
        [
          "https://api.jetbrains.ai/user/v5/quota/get",
          overrides.quotaBody ??
            '{"current":{"current":{"amount":120000},"maximum":{"amount":"1000000"},"tariffQuota":{"current":{"amount":"120000"},"maximum":{"amount":1000000},"available":{"amount":"880000"}},"topUpQuota":{"available":{"amount":"10000"}}}}',
        ],
        [
          "https://api.jetbrains.ai/user/v5/quota/metadata/refill",
          '{"current":{"tariff":{"amount":{"amount":"1000000"},"period":{"millis":2592000000}},"next":1792281600000}}',
        ]
      );
      const responseBody = (request: HttpClientRequest.HttpClientRequest) => {
        if (Str.includes("oauth2")(request.url)) return oauthBody(request);
        const body = detailed ? HashMap.get(detailedBodies, request.url) : O.none<string>();
        return O.getOrElse(body, () => '{"active":true,"balanceLeft":12,"balanceUnit":"CREDITS","licenseType":"AIP"}');
      };
      const responseStatus = (request: HttpClientRequest.HttpClientRequest, call: number) => {
        const overridden = A.findFirst(R.toEntries(overrides.status ?? {}), ([fragment]) =>
          Str.includes(fragment)(request.url)
        );
        if (O.isSome(overridden)) return overridden.value[1](call);
        if (Str.includes("quota/")(request.url)) return quotaStatus;
        if (Str.includes("oauth2")(request.url)) return oauthStatus;
        if (
          Str.includes("provide-access")(request.url) &&
          request.body._tag === "Uint8Array" &&
          !Str.includes("synthetic-aip")(new TextDecoder().decode(request.body.body))
        )
          return 403;
        return request.headers.authorization === "Bearer synthetic-old" ? storedStatus : freshStatus;
      };
      return HttpClient.make((request) => {
        const reply = Effect.gen(function* () {
          yield* Ref.update(
            seen,
            A.append([
              request.method,
              request.url,
              request.headers.authorization,
              request.headers["x-accept-eap-license"],
              request.headers["x-accept-release-license"],
            ])
          );
          if (Str.includes("oauth2")(request.url) && request.body._tag === "Uint8Array") {
            const grantToken = new URLSearchParams(new TextDecoder().decode(request.body.body)).get("refresh_token");
            if (grantToken !== null) yield* Ref.update(grantRefreshTokens, A.append(grantToken));
          }
          const call = yield* Ref.modify(calls, (counts) => {
            const next = O.getOrElse(HashMap.get(counts, request.url), () => 0) + 1;
            return [next, HashMap.set(counts, request.url, next)] as const;
          });
          return HttpClientResponse.fromWeb(
            request,
            new Response(responseBody(request), {
              status: responseStatus(request, call),
              ...(Str.includes("quota/")(request.url) && overrides.quotaResponseHeaders !== undefined
                ? { headers: overrides.quotaResponseHeaders }
                : {}),
            })
          );
        });
        if (overrides.quotaDelay !== undefined && Str.includes("quota/")(request.url))
          return reply.pipe(Effect.delay(overrides.quotaDelay));
        const delay = Str.includes("quota/")(request.url)
          ? Duration.seconds(30)
          : request.headers.authorization === "Bearer synthetic-fresh"
            ? Duration.seconds(13)
            : Duration.zero;
        return delayedDetailed ? reply.pipe(Effect.delay(delay)) : reply;
      });
    })
  ).pipe(Layer.provide(requests));
  const filesystem = MemoryFileSystem.layer.pipe(
    Layer.tap((context) =>
      Effect.gen(function* () {
        const fs = Context.get(context, FileSystem.FileSystem);
        const path = yield* Path.Path;
        yield* fs.makeDirectory(`${root}/snapshots`, { recursive: true });
        yield* Effect.forEach(
          R.toEntries(files),
          ([name, content]) =>
            fs
              .makeDirectory(path.dirname(`${root}/${name}`), { recursive: true })
              .pipe(Effect.andThen(fs.writeFileString(`${root}/${name}`, content))),
          { concurrency: 1, discard: true }
        );
      })
    ),
    Layer.provide(Path.layer)
  );
  const services = Layer.mergeAll(
    filesystem,
    Path.layer,
    client,
    Layer.succeed(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({
        env: {
          HOME: root,
          BEEP_ACCOUNTS_AUTH_DIR: root,
          BEEP_ACCOUNTS_SNAPSHOT_DIR: `${root}/snapshots`,
        },
      })
    ),
    testCrypto,
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, {
      ...ChildProcessSpawner.make(() => Effect.die("Unexpected process spawn")),
      string: Effect.fnUntraced(function* () {
        return "";
      }),
    })
  );
  return layerAccountsUsageLive.pipe(Layer.provideMerge(services), Layer.provideMerge(requests));
};

describe("Junie fallback poller", () => {
  const credential = {
    ".junie/secure_credentials.json":
      '{"jb-account-stored":{"jbAccount":{"access_token":"synthetic-old","refresh_token":"synthetic-refresh","expires_in":3600,"name":"Synthetic Name"}}}',
  };
  it.layer(junieTestLayer(credential, false), { timeout: "30 seconds" })("unchanged refresh", (it) => {
    it.effect(
      "refreshes once on stored-token rejection, reuses the cache within expiry, and sends balance headers",
      () =>
        Effect.gen(function* () {
          const seen = yield* JunieRequests;
          const rows = yield* pollAccounts;
          expect(rows[0]?.outcome).toMatchObject({ _tag: "Ok" });
          expect(A.map(rows, (row) => [row.account.provider, row.account.label, row.outcome._tag])).toEqual([
            ["junie", "Synthetic Name", "Ok"],
          ]);
          const got4 = yield* Ref.get(seen);
          expect(got4).toEqual([
            ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-old", "true", "true"],
            ["POST", "https://oauth.account.jetbrains.com/oauth2/token", undefined, undefined, undefined],
            ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-fresh", "true", "true"],
          ]);
          yield* Ref.set(seen, []);
          yield* pollAccounts;
          const got5 = yield* Ref.get(seen);
          expect(got5).toEqual([
            ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-fresh", "true", "true"],
          ]);
        })
    );
  });
  it.layer(junieTestLayer(credential, false), { timeout: "30 seconds" })("removed credentials", (it) => {
    it.effect(
      "reports credentials removed between discovery and polling without making requests",
      Effect.fnUntraced(function* () {
        const usage = yield* AccountsUsage;
        const accounts = yield* usage.accounts;
        const discovered = A.head(accounts).pipe(O.getOrThrow);
        expect(discovered.provider).toBe("junie");
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove("/accounts-test/.junie/secure_credentials.json");

        const row = yield* usage.poll(discovered);
        expect(row.outcome).toEqual(
          AccountUsageOutcome.cases.Failed.make({ detail: "Junie credential storage is unavailable" })
        );
        const JunieRequests23 = yield* JunieRequests;
        const got6 = yield* Ref.get(JunieRequests23);
        expect(got6).toEqual([]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false), { timeout: "30 seconds" })("expired cached access", (it) => {
    it.effect(
      "refreshes again after the cached access token expires",
      Effect.fnUntraced(function* () {
        const seen = yield* JunieRequests;
        const first = yield* pollAccounts;
        expect(first[0]?.outcome._tag).toBe("Ok");
        yield* Ref.set(seen, []);
        yield* TestClock.adjust("3600 seconds");

        const second = yield* pollAccounts;
        expect(second[0]?.outcome._tag).toBe("Ok");
        const got7 = yield* Ref.get(seen);
        expect(got7).toEqual([
          ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-old", "true", "true"],
          ["POST", "https://oauth.account.jetbrains.com/oauth2/token", undefined, undefined, undefined],
          ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-fresh", "true", "true"],
        ]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false), { timeout: "30 seconds" })("changed stored credential", (it) => {
    it.effect("drops the cached access token when the stored refresh credential changes", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const fs = yield* FileSystem.FileSystem;
        const first = yield* pollAccounts;
        expect(first[0]?.outcome._tag).toBe("Ok");
        yield* fs.writeFileString(
          "/accounts-test/.junie/secure_credentials.json",
          '{"jb-account-stored":{"jbAccount":{"access_token":"synthetic-new-login","refresh_token":"synthetic-new-refresh","expires_in":3600,"name":"New Synthetic Name"}}}'
        );
        yield* Ref.set(seen, []);
        const second = yield* pollAccounts;
        expect(second[0]?.account.label).toBe("New Synthetic Name");
        expect(second[0]?.outcome._tag).toBe("Ok");
        const got8 = yield* Ref.get(seen);
        expect(got8).toEqual([
          ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-new-login", "true", "true"],
        ]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 200), { timeout: "30 seconds" })("stored access", (it) => {
    it.effect("uses a valid stored access token without an OAuth request", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const rows = yield* pollAccounts;
        expect(rows[0]?.outcome._tag).toBe("Ok");
        const got9 = yield* Ref.get(seen);
        expect(A.map(got9, (request) => request[0])).toEqual(["GET"]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 401, 401), { timeout: "30 seconds" })("rejected fresh access", (it) => {
    it.effect("reports a Junie login rejection after exactly one refresh", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const rows = yield* pollAccounts;
        expect(rows[0]?.outcome).toMatchObject({
          _tag: "NeedsLogin",
          detail: "JetBrains rejected the Junie login; run `junie` and sign in again",
        });
        const got10 = yield* Ref.get(seen);
        expect(A.map(got10, (request) => request[0])).toEqual(["GET", "POST", "GET"]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 407), { timeout: "30 seconds" })("expired stored access", (it) => {
    it.effect("refreshes once when JetBrains answers the stale stored token with HTTP 407", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const rows = yield* pollAccounts;
        expect(rows[0]?.outcome).toMatchObject({ _tag: "Ok" });
        const got11 = yield* Ref.get(seen);
        expect(A.map(got11, (request) => request[0])).toEqual(["GET", "POST", "GET"]);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 401, 200, 400), { timeout: "30 seconds" })("invalid grant", (it) => {
    it.effect("reports an invalid OAuth grant as NeedsLogin before requesting a refreshed balance", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const rows = yield* pollAccounts;
        expect(rows[0]?.outcome).toMatchObject({ _tag: "NeedsLogin", detail: expect.stringContaining("HTTP 400") });
        const got12 = yield* Ref.get(seen);
        expect(A.map(got12, (request) => request[0])).toEqual(["GET", "POST"]);
      })
    );
  });
  it.layer(junieTestLayer(credential, true), { timeout: "30 seconds" })("rotated refresh", (it) => {
    it.effect("reads the balance with the fresh access token and keeps refreshing from the stored token", () =>
      Effect.gen(function* () {
        const seen = yield* JunieRequests;
        const grantRefreshTokens = yield* JunieGrantRefreshTokens;
        const rows = yield* pollAccounts;
        expect(rows[0]?.outcome).toMatchObject({ _tag: "Ok" });
        const got13 = yield* Ref.get(seen);
        expect(got13).toEqual([
          ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-old", "true", "true"],
          ["POST", "https://oauth.account.jetbrains.com/oauth2/token", undefined, undefined, undefined],
          ["GET", "https://ingrazzio-cloud-prod.labs.jb.gg/auth/test", "Bearer synthetic-fresh", "true", "true"],
        ]);
        yield* TestClock.adjust("3600 seconds");
        const second = yield* pollAccounts;
        expect(second[0]?.outcome).toMatchObject({ _tag: "Ok" });
        const grants = yield* Ref.get(grantRefreshTokens);
        expect(grants).toEqual(["synthetic-refresh", "synthetic-refresh"]);
      })
    );
  });
  it.layer(
    junieTestLayer(
      {
        ".junie/secure_credentials.json": '{"jb-account-stored":{"enterpriseAccount":{}}}',
        "claude-me.json": authFiles["claude-me.json"],
      },
      false
    ),
    { timeout: "30 seconds" }
  )("unsupported credentials", (it) => {
    it.effect("shows unsupported credentials without failing other accounts", () =>
      Effect.gen(function* () {
        const rows = yield* pollAccounts;
        expect(A.map(rows, (row) => [row.account.provider, row.outcome._tag])).toEqual([
          ["claude", "Ok"],
          ["junie", "Failed"],
        ]);
      })
    );
  });
});

describe("Junie detailed cycle quota", () => {
  it.effect.prop(
    "round trips detailed Junie wire schemas",
    [
      Arbitrary.schema(JunieAccessOptionsBody),
      Arbitrary.schema(JunieExchangeBody),
      Arbitrary.schema(JunieQuotaBody),
      Arbitrary.schema(JunieRefillBody),
    ],
    Effect.fnUntraced(function* ([options, exchange, quota, refill]) {
      const argument4 = S.toEquivalence(JunieAccessOptionsBody);
      const argument5 = S.decodeEffect(JunieAccessOptionsBody);
      const value10 = yield* S.encodeEffect(JunieAccessOptionsBody)(options);
      const argument54 = yield* argument5(value10);
      assertTrue(argument4(options, argument54));
      const argument6 = S.toEquivalence(JunieExchangeBody);
      const argument7 = S.decodeEffect(JunieExchangeBody);
      const value11 = yield* S.encodeEffect(JunieExchangeBody)(exchange);
      const argument75 = yield* argument7(value11);
      assertTrue(argument6(exchange, argument75));
      const argument8 = S.toEquivalence(JunieQuotaBody);
      const argument9 = S.decodeEffect(JunieQuotaBody);
      const value12 = yield* S.encodeEffect(JunieQuotaBody)(quota);
      const argument96 = yield* argument9(value12);
      assertTrue(argument8(quota, argument96));
      const argument10 = S.toEquivalence(JunieRefillBody);
      const argument11 = S.decodeEffect(JunieRefillBody);
      const value13 = yield* S.encodeEffect(JunieRefillBody)(refill);
      const argument117 = yield* argument11(value13);
      assertTrue(argument10(refill, argument117));
    }),
    { arbitrary: fcRuns(24) }
  );
  const credential = {
    ".junie/secure_credentials.json":
      '{"jb-account-stored":{"jbAccount":{"access_token":"synthetic-old","refresh_token":"synthetic-refresh","expires_in":3600,"name":"Synthetic Name"}}}',
  };
  it.layer(
    junieTestLayer(credential, false, 401, 200, 200, true, undefined, 200, false, false, {
      quotaResponseHeaders: {
        "GrAzIe-AuThEnTiCaTe-JwT": "synthetic-response-grazie",
        "X-Custom-Secret": "synthetic-custom-secret",
        "X-Private-Token": "synthetic-regex-secret",
      },
    }),
    { timeout: "30 seconds" }
  )("quota tracing redaction", (it) => {
    it.effect("redacts JWT and inherited custom rules in real HTTP client spans", () =>
      Effect.gen(function* () {
        const recorded = MutableRef.make<ReadonlyArray<Tracer.NativeSpan>>([]);
        const tracer = Tracer.make({
          span(options) {
            const span = new Tracer.NativeSpan(options);
            MutableRef.update(recorded, A.append(span));
            return span;
          },
        });
        const inheritedNames = yield* Headers.CurrentRedactedNames;
        yield* pollAccounts.pipe(
          Effect.withTracer(tracer),
          Effect.provideService(HttpClient.TracerHeaderFilter, () => true),
          Effect.provideService(Headers.CurrentRedactedNames, [...inheritedNames, "X-Custom-Secret", /^x-private-/i])
        );
        const attributes = A.flatMap(MutableRef.get(recorded), (span) => A.fromIterable(span.attributes));
        for (const header of [
          "http.request.header.grazie-authenticate-jwt",
          "http.response.header.grazie-authenticate-jwt",
          "http.response.header.x-custom-secret",
          "http.response.header.x-private-token",
          "http.request.header.authorization",
        ]) {
          const captured = A.filter(attributes, ([name]) => name === header);
          expect(captured.length).toBeGreaterThanOrEqual(2);
          expect(A.every(captured, ([, value]) => value === "<redacted>")).toBe(true);
        }
        for (const secret of [
          "synthetic-grazie",
          "synthetic-response-grazie",
          "synthetic-custom-secret",
          "synthetic-regex-secret",
        ]) {
          expect(A.some(attributes, ([, value]) => value === secret)).toBe(false);
        }
        const CurrentRedactedNames14 = yield* Headers.CurrentRedactedNames;
        expect(CurrentRedactedNames14).toEqual(inheritedNames);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 401, 200, 200, true), { timeout: "30 seconds" })(
    "licenseType selection and cache",
    (it) => {
      it.effect(
        "selects AIP among WS+AIP, returns 12% and a reset, and exchanges once across two polls",
        Effect.fnUntraced(function* () {
          const rows = yield* pollAccounts;
          const row = A.head(rows);
          row.pipe(O.isSome, assertTrue);
          if (O.isNone(row)) return;
          const outcome = row.value.outcome;
          assertTrue(outcome._tag === "Ok");
          if (outcome._tag !== "Ok") return;
          assertSome(
            A.head(outcome.windows),
            UsageWindow.make({
              kind: "cycle",
              scope: O.none(),
              usedPercent: 12,
              resetsAt: O.some(DateTime.makeUnsafe("2026-10-18T00:00:00Z")),
            })
          );
          assertTrue(
            Equal.equals(
              A.map(outcome.credits, (credit) => credit.remaining),
              [8.8, 0.1]
            )
          );
          assertSome(
            O.flatMap(A.head(outcome.credits), (credit) => credit.limit),
            10
          );
          const rank = rankAccount(
            AccountUsage.make({ ...row.value, polledAt: O.none() }),
            DateTime.makeUnsafe("2026-10-17T00:00:00Z")
          );
          assertSome(rank.weeklyRemainingPercent, 88);
          assertSome(rank.hoursUntilWeeklyReset, 24);
          yield* pollAccounts;
          const JunieRequests15 = yield* JunieRequests;
          const seen = yield* Ref.get(JunieRequests15);
          assertTrue(
            A.filter(seen, (request) => O.exists(O.fromNullishOr(request[1]), Str.includes("provide-access")))
              .length === 1
          );
          assertTrue(
            A.filter(seen, (request) => O.exists(O.fromNullishOr(request[1]), Str.includes("oauth2"))).length === 2
          );
          assertTrue(
            A.filter(seen, (request) => O.exists(O.fromNullishOr(request[1]), Str.includes("quota/get"))).length === 2
          );
          assertTrue(
            A.some(
              seen,
              (request) =>
                O.exists(O.fromNullishOr(request[1]), Str.includes("provide-access")) &&
                request[2] === "Bearer synthetic-id"
            )
          );
        })
      );
    }
  );
  it.layer(
    junieTestLayer(credential, false, 401, 200, 200, true, undefined, 200, false, false, {
      exchangeBody: `{"token":"synthetic.${Base64Url.encode('{"exp":120}')}.signature"}`,
    }),
    { timeout: "30 seconds" }
  )("exchange token expiry", (it) => {
    it.effect(
      "renews the exchange token at its JWT expiry while preserving cycle usage",
      Effect.fnUntraced(function* () {
        yield* TestClock.setTime(0);
        const pollAccounts16 = yield* pollAccounts;
        const first = A.head(pollAccounts16).pipe(O.getOrThrow);
        expect(first.outcome).toMatchObject({ _tag: "Ok", windows: [{ kind: "cycle", usedPercent: 12 }] });
        const seen = yield* JunieRequests;
        yield* Ref.set(seen, []);
        yield* TestClock.adjust("121 seconds");

        const pollAccounts17 = yield* pollAccounts;
        const second = A.head(pollAccounts17).pipe(O.getOrThrow);
        expect(second.outcome).toMatchObject({ _tag: "Ok", windows: [{ kind: "cycle", usedPercent: 12 }] });
        const got18 = yield* Ref.get(seen);
        expect(A.filter(got18, (request) => Str.includes("provide-access")(request[1] ?? ""))).toHaveLength(1);
      })
    );
  });
  it.layer(junieTestLayer(credential, false, 401, 200, 200, true, undefined, 200, false, true), {
    timeout: "30 seconds",
  })("overall timeout", (it) => {
    it.effect(
      "preserves an accepted balance when the poll deadline interrupts cycle enrichment",
      Effect.fnUntraced(function* () {
        yield* TestClock.setTime(0);
        const poll = yield* Effect.forkChild(pollAccounts);
        yield* Duration.seconds(13).pipe(Duration.toMillis, TestClock.setTime);
        yield* Duration.seconds(20).pipe(Duration.toMillis, TestClock.setTime);
        const outcome = (yield* Fiber.join(poll))[0]?.outcome;
        assertTrue(outcome?._tag === "Ok");
        if (outcome?._tag !== "Ok") return;
        assertTrue(outcome.windows.length === 0);
        assertTrue(
          Equal.equals(
            A.map(outcome.credits, (credit) => credit.remaining),
            [0.00012]
          )
        );
      })
    );
  });
  for (const [name, options, status, rotate] of [
    [
      "ambiguous licenses",
      '{"aiAccessOptions":[{"type":"license","aiAccessEnabled":true,"licenseId":"synthetic-a"},{"type":"license","aiAccessEnabled":true,"licenseId":"synthetic-b"}]}',
      200,
      false,
    ],
    ["no licenses", '{"aiAccessOptions":[]}', 200, false],
    ["quota 404", undefined, 404, false],
    ["quota 500", undefined, 500, false],
  ] as const) {
    it.layer(junieTestLayer(credential, false, 401, 200, 200, true, options, status, rotate), {
      timeout: "30 seconds",
    })(name, (it) => {
      it.effect(
        "keeps the balance-only row",
        Effect.fnUntraced(function* () {
          const outcome = (yield* pollAccounts)[0]?.outcome;
          assertTrue(outcome?._tag === "Ok");
          if (outcome?._tag !== "Ok") return;
          assertTrue(outcome.windows.length === 0);
          assertTrue(outcome.credits[0]?.remaining === 0.00012);
        })
      );
    });
  }

  const detailedLayer = (overrides: Parameters<typeof junieTestLayer>[10], audienceRotated = false) =>
    junieTestLayer(credential, false, 401, 200, 200, true, undefined, 200, audienceRotated, false, overrides);
  const countOf = Effect.fnUntraced(function* (fragment: string) {
    const JunieRequests19 = yield* JunieRequests;
    const seen = yield* Ref.get(JunieRequests19);
    return A.filter(seen, (request) => O.exists(O.fromNullishOr(request[1]), Str.includes(fragment))).length;
  });
  const okOutcome = Effect.fnUntraced(function* () {
    const outcome = (yield* pollAccounts)[0]?.outcome;
    assertTrue(outcome?._tag === "Ok");
    return outcome?._tag === "Ok" ? O.some(outcome) : O.none();
  });

  it.layer(detailedLayer({}, true), { timeout: "30 seconds" })("audience rotation", (it) => {
    it.effect(
      "completes the cycle lookup after a switch_audience rotation without using the rotated token",
      Effect.fnUntraced(function* () {
        yield* okOutcome();
        assertTrue((yield* countOf("ai-access-options")) === 1);
        const grantRefreshTokens = yield* JunieGrantRefreshTokens;
        const grants = yield* Ref.get(grantRefreshTokens);
        assertTrue(grants.length === 2);
        assertTrue(A.every(grants, (grantToken) => grantToken === "synthetic-refresh"));
      })
    );
  });

  it.layer(detailedLayer({}), { timeout: "30 seconds" })("licence cache", (it) => {
    it.effect(
      "re-mints an expired Grazie token through provide-access alone, reusing the cached licence",
      Effect.fnUntraced(function* () {
        yield* TestClock.setTime(0);
        yield* okOutcome();
        yield* Duration.minutes(11).pipe(Duration.toMillis, TestClock.setTime);
        const second = yield* okOutcome();
        assertTrue(O.exists(second, (outcome) => outcome.windows.length === 1));
        assertTrue((yield* countOf("provide-access")) === 2);
        assertTrue((yield* countOf("ai-access-options")) === 1);
        assertTrue((yield* countOf("oauth2")) === 2);
      })
    );
  });

  it.layer(detailedLayer({ status: { "provide-access": (call) => (call === 2 ? 403 : 200) } }), {
    timeout: "30 seconds",
  })("licence cache invalidation", (it) => {
    it.effect(
      "drops the cached licence only after provide-access answers 4xx",
      Effect.fnUntraced(function* () {
        yield* TestClock.setTime(0);
        yield* okOutcome();
        yield* Duration.minutes(11).pipe(Duration.toMillis, TestClock.setTime);
        const rejected = yield* okOutcome();
        assertTrue(O.exists(rejected, (outcome) => outcome.windows.length === 0));
        assertTrue((yield* countOf("ai-access-options")) === 1);
        const recovered = yield* okOutcome();
        assertTrue(O.exists(recovered, (outcome) => outcome.windows.length === 1));
        assertTrue((yield* countOf("ai-access-options")) === 2);
        assertTrue((yield* countOf("provide-access")) === 3);
      })
    );
  });

  it.layer(detailedLayer({ status: { "quota/get": (call) => (call === 1 ? 407 : 200) } }), { timeout: "30 seconds" })(
    "quota token rejection",
    (it) => {
      it.effect(
        "drops a Grazie token that quota/get rejects and re-mints once in the same poll",
        Effect.fnUntraced(function* () {
          const outcome = yield* okOutcome();
          assertTrue(O.exists(outcome, (value) => value.windows[0]?.usedPercent === 12));
          assertTrue((yield* countOf("provide-access")) === 2);
          assertTrue((yield* countOf("quota/get")) === 2);
          assertTrue((yield* countOf("ai-access-options")) === 1);
        })
      );
    }
  );

  it.layer(
    detailedLayer({
      status: { "quota/metadata/refill": () => 500 },
      quotaBody:
        '{"current":{"until":1792195200000,"tariffQuota":{"current":{"amount":"120000"},"maximum":{"amount":1000000},"available":{"amount":"880000"}}}}',
    }),
    { timeout: "30 seconds" }
  )("refill failure with until", (it) => {
    it.effect(
      "keeps the quota reply when refill fails and resets at quota.current.until",
      Effect.fnUntraced(function* () {
        const outcome = yield* okOutcome();
        assertSome(
          O.flatMap(outcome, (value) => A.head(value.windows)),
          UsageWindow.make({
            kind: "cycle",
            scope: O.none(),
            usedPercent: 12,
            resetsAt: O.some(DateTime.makeUnsafe("2026-10-17T00:00:00Z")),
          })
        );
        assertTrue(O.exists(outcome, (value) => value.credits[0]?.remaining === 8.8));
      })
    );
  });

  it.layer(detailedLayer({ status: { "quota/metadata/refill": () => 500 } }), { timeout: "30 seconds" })(
    "refill failure without until",
    (it) => {
      it.effect(
        "keeps the cycle window without a reset when neither refill nor until is available",
        Effect.fnUntraced(function* () {
          const outcome = yield* okOutcome();
          assertSome(
            O.flatMap(outcome, (value) => A.head(value.windows)),
            UsageWindow.make({ kind: "cycle", scope: O.none(), usedPercent: 12, resetsAt: O.none() })
          );
        })
      );
    }
  );

  it.layer(
    detailedLayer({
      quotaBody:
        '{"current":{"tariffQuota":{"current":{"amount":"120000"},"maximum":{"amount":1000000}},"topUpQuota":{"available":{"amount":"10000"}}}}',
    }),
    { timeout: "30 seconds" }
  )("partial tariff", (it) => {
    it.effect(
      "keeps the original balance credit when tariffQuota.available is absent",
      Effect.fnUntraced(function* () {
        const outcome = yield* okOutcome();
        assertSome(
          O.map(outcome, (value) => value.credits),
          [
            CreditBalance.make({
              label: "JetBrains AI balance",
              unit: "credits",
              remaining: 0.00012,
              limit: O.none(),
              expiresAt: O.none(),
            }),
          ]
        );
        assertTrue(O.exists(outcome, (value) => value.windows[0]?.usedPercent === 12));
      })
    );
  });

  it("rejects empty, whitespace, hex, and exponent amount strings but accepts plain decimals", () => {
    const quota = (amount: string) => JunieQuotaBodyJson.decodeOption(`{"current":{"current":{"amount":"${amount}"}}}`);
    for (const amount of ["", "  ", "0x10", "1e5", "12abc"]) assertNone(quota(amount));
    for (const [amount, value] of [
      ["880000.5", 880000.5],
      ["-3", -3],
      ["0", 0],
    ] as const) {
      assertTrue(O.exists(quota(amount), (body) => O.exists(body.current.current, (pool) => pool.amount === value)));
    }
  });

  it.layer(
    detailedLayer({
      exchangeBody: `{"token":"synthetic-header.${Base64Url.encode('{"exp":300}')}.synthetic-signature"}`,
    }),
    { timeout: "30 seconds" }
  )("Grazie token skew", (it) => {
    it.effect(
      "re-mints the Grazie token 60 seconds before its JWT exp",
      Effect.fnUntraced(function* () {
        yield* TestClock.setTime(0);
        yield* okOutcome();
        yield* Duration.seconds(230).pipe(Duration.toMillis, TestClock.setTime);
        yield* okOutcome();
        assertTrue((yield* countOf("provide-access")) === 1);
        yield* Duration.seconds(250).pipe(Duration.toMillis, TestClock.setTime);
        yield* okOutcome();
        assertTrue((yield* countOf("provide-access")) === 2);
      })
    );
  });

  it.layer(detailedLayer({ quotaDelay: Duration.seconds(5) }), { timeout: "30 seconds" })(
    "concurrent quota calls",
    (it) => {
      it.effect(
        "runs quota/get and refill concurrently inside the 8 second detail budget",
        Effect.fnUntraced(function* () {
          yield* TestClock.setTime(0);
          const poll = yield* Effect.forkChild(pollAccounts);
          yield* Duration.seconds(9).pipe(Duration.toMillis, TestClock.setTime);
          const outcome = (yield* Fiber.join(poll))[0]?.outcome;
          assertTrue(outcome?._tag === "Ok");
          if (outcome?._tag !== "Ok") return;
          assertTrue(outcome.windows[0]?.usedPercent === 12);
          assertSome(
            O.flatMap(A.head(outcome.windows), (window) => window.resetsAt),
            DateTime.makeUnsafe("2026-10-18T00:00:00Z")
          );
        })
      );
    }
  );
});

const sixMinutesEarlier = (at: DateTime.Utc) => DateTime.subtract(at, { minutes: 6 });

const ageReport = (report: AccountsStatusReport): AccountsStatusReport =>
  AccountsStatusReport.make({
    ...report,
    generatedAt: sixMinutesEarlier(report.generatedAt),
    groups: A.map(report.groups, (group) =>
      AccountGroup.make({
        ...group,
        rows: A.map(group.rows, (row) =>
          AccountRanking.make({
            ...row,
            usage: AccountUsage.make({ ...row.usage, polledAt: O.map(row.usage.polledAt, sixMinutesEarlier) }),
          })
        ),
      })
    ),
  });

const limitResetsOf = (usage: AccountUsage) =>
  usage.outcome._tag === "Ok" ? usage.outcome.limitResets : O.none<number>();

const claudeRowOf = (report: AccountsStatusReport): O.Option<AccountUsage> =>
  A.findFirst(
    A.flatMap(report.groups, (group) => A.map(group.rows, (row) => row.usage)),
    (usage) => usage.account.provider === "claude"
  );

describe("Claude poll floor", () => {
  const account = AccountRef.make({ provider: "claude", label: "me@example.com", source: "/auth/claude-me.json" });
  const now = DateTime.makeUnsafe("2026-11-26T12:00:00Z");
  const polledAt = (minutesAgo: number) =>
    AccountUsage.make({
      account,
      outcome: AccountUsageOutcome.cases.Failed.make({ detail: "rate limited" }),
      polledAt: O.some(DateTime.subtract(now, { minutes: minutesAgo })),
    });

  it("keeps the newest failed attempt on a readable snapshot without advancing its observation time", () => {
    const asOf = O.some(DateTime.subtract(now, { minutes: 30 }));
    const snapshot = ok(account.label, [weekly(10, inHours(5))], "claude", asOf);
    const selected = dedupeAccountUsages([polledAt(1), snapshot, polledAt(8)]);
    expect(selected).toHaveLength(1);
    expect(selected[0]?.outcome).toEqual(snapshot.outcome);
    expect(selected[0]?.polledAt).toEqual(polledAt(1).polledAt);
    assertSome(
      recentReading(selected, account, now),
      AccountUsage.make({
        ...snapshot,
        account: AccountRef.make({ ...snapshot.account, otherSources: [account.source] }),
        polledAt: polledAt(1).polledAt,
        lastFailure: "rate limited",
      })
    );
    const readSince = ok(account.label, [weekly(10, inHours(5))], "claude", O.some(now));
    expect(dedupeAccountUsages([polledAt(1), readSince])[0]?.lastFailure).toBeUndefined();
  });

  it("reuses any Claude row polled inside five minutes, and nothing older", () => {
    assertSome(recentReading([polledAt(2)], account, now), polledAt(2));
    assertNone(recentReading([polledAt(6)], account, now));
    assertNone(recentReading([AccountUsage.make({ account, outcome: polledAt(2).outcome })], account, now));
  });

  it("uses a snapshot observation as the Claude poll floor until a live attempt exists", () => {
    const snapshot = ok(
      account.label,
      [weekly(20, O.none())],
      "claude",
      O.some(DateTime.subtract(now, { minutes: 3 }))
    );
    assertSome(recentReading([snapshot], account, now), snapshot);
    assertNone(recentReading([snapshot], account, DateTime.add(now, { minutes: 2 })));
  });

  it("never holds back a provider without a floor", () => {
    const codex = AccountRef.make({ provider: "codex", label: "me@example.com", source: "/auth/codex-me.json" });
    assertNone(recentReading([AccountUsage.make({ ...polledAt(1), account: codex })], codex, now));
  });
});

describe("accounts screen viewport", () => {
  it("shows a board that fits whole, with nothing to scroll", () => {
    expect(accountsViewport("title\na\nb", 10, 5)).toEqual([["title", "a", "b"], 0]);
  });

  it("pins the title, clamps the offset, and names the lines shown", () => {
    const [lines, maxScroll] = accountsViewport(6, 99)("title\na\nb\nc\nd\ne\nf\ng");
    expect(maxScroll).toBe(3);
    expect(A.take(lines, 5)).toEqual(["title", "d", "e", "f", "g"]);
    expect(lines[5]).toContain("lines 4-7 of 7");
    const [top] = accountsViewport("title\na\nb\nc\nd\ne\nf\ng", 6, -4);
    expect(A.take(top, 2)).toEqual(["title", "a"]);
  });
});

it.layer(inheritedPlatform, { timeout: "30 seconds" })("Claude rate limits and Antigravity logins", (it) => {
  it.effect("asks Anthropic once per five minutes, and a rate limit keeps the last reading", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const client = HttpClient.make((request) =>
        Ref.updateAndGet(calls, (count) => count + 1).pipe(
          Effect.map((count) =>
            count === 1
              ? respond(request, claudeBody)
              : respond(
                  request,
                  `{"error":{"type":"rate_limit_error","message":"Rate limited. Please try again later."}}`,
                  429
                )
          )
        )
      );
      const [first, reused, limited, heldBack, callCounts] = yield* runLive(
        { "claude-me.json": authFiles["claude-me.json"] },
        client,
        Effect.gen(function* () {
          const first = yield* loadAccountsReport(O.none());
          const afterFirst = yield* Ref.get(calls);
          const reused = yield* loadAccountsReport(O.some(first));
          const afterReuse = yield* Ref.get(calls);
          const limited = yield* loadAccountsReport(O.some(ageReport(first)));
          const afterLimit = yield* Ref.get(calls);
          const heldBack = yield* loadAccountsReport(O.some(limited));
          return [
            first,
            reused,
            limited,
            heldBack,
            [afterFirst, afterReuse, afterLimit, yield* Ref.get(calls)],
          ] as const;
        })
      );
      expect(callCounts).toEqual([1, 1, 2, 2]);
      assertSome(
        O.map(claudeRowOf(reused), (usage) => usage.outcome._tag),
        "Ok"
      );
      const kept = O.getOrThrow(claudeRowOf(limited));
      expect(kept.outcome._tag).toBe("Ok");
      if (kept.outcome._tag === "Ok") assertSome(kept.outcome.asOf, ageReport(first).generatedAt);
      assertTrue(kept.polledAt.pipe(O.isSome));
      assertSome(
        O.map(claudeRowOf(heldBack), (usage) => usage.outcome._tag),
        "Ok"
      );
    })
  );

  it.effect("lists the Antigravity CLI login without calling Google", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make(0);
      const client = HttpClient.make((request) =>
        Ref.update(calls, (count) => count + 1).pipe(Effect.as(respond(request, "{}", 500)))
      );
      const signedIn = yield* runLive(
        {
          ".gemini/antigravity-cli/antigravity-oauth-token": `{"token":{"access_token":"a","refresh_token":"r"},"auth_method":"consumer","id_token_email":"g@example.com"}`,
        },
        client,
        pollAccounts
      );
      const signedOut = yield* runLive(
        {
          ".gemini/antigravity-cli/antigravity-oauth-token": `{"token":{"access_token":"a"},"id_token_email":"g@example.com"}`,
        },
        client,
        pollAccounts
      );
      expect(A.map(signedIn, (usage) => [usage.account.provider, usage.account.label, usage.outcome._tag])).toEqual([
        ["antigravity", "g@example.com", "Failed"],
      ]);
      expect(A.map(signedOut, (usage) => usage.outcome._tag)).toEqual(["NeedsLogin"]);
      const ranked = rankAccount(A.getUnsafe(signedIn, 0), now);
      expect(ranked.availability).toBe("unknown");
      expect(O.getOrNull(ranked.reading)).toMatchObject({ _tag: "Unreadable", reason: "read-failed" });
      const board = plainBoard(reportOf(signedIn), 64);
      expect(board).toMatch(/g@example\.com +unreadable/);
      expect(board).toContain("signed in; T3 Code has not read its quota");
      const googleCalls = yield* Ref.get(calls);
      expect(googleCalls).toBe(0);
      expect(accountSection("antigravity")).toBe("antigravity");
    })
  );
});

describe("T3 HTTP quota source", () => {
  const credential = "fixture-for-t3-quota-source-testing-only";
  const bearer = `Bearer ${credential}`;
  it.layer(Layer.merge(inheritedPlatform, FetchHttpClient.layer), { timeout: "30 seconds" })((it) => {
    const serve = Command.runWith(accountsServeCommand, { version: "0.0.0" });
    const run = (args: ReadonlyArray<string>, env: Record<string, string>) =>
      serve(args).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })));

    it.effect("refuses invalid listener options and missing or malformed credentials", () =>
      Effect.gen(function* () {
        for (const args of [
          ["--t3", "--port", "0"],
          ["--t3", "--port", "65536"],
          ["--t3", "--max-age", "0"],
        ]) {
          const failure = yield* Effect.flip(run(args, {}));
          expect(failure).toMatchObject({ _tag: "ShowHelp", errors: [{ _tag: "InvalidValue" }] });
        }
        const noSource = yield* Effect.flip(run(["--port", "18518"], {}));
        expect(noSource).toMatchObject({ _tag: "CliReportedExit", message: expect.stringContaining("--t3") });
        for (const env of [
          {},
          { BEEP_ACCOUNTS_T3_KEY: "short" },
          { BEEP_ACCOUNTS_T3_KEY: `op://${credential}` },
          { BEEP_ACCOUNTS_T3_KEY: `"op://${credential}"` },
          { BEEP_ACCOUNTS_T3_KEY: `{{OP://${credential}}}` },
          { BEEP_ACCOUNTS_T3_KEY: `${credential} invalid` },
        ]) {
          const failure = yield* Effect.flip(run(["--t3"], env));
          expect(failure).toMatchObject({
            _tag: "CliReportedExit",
            message: expect.stringContaining("BEEP_ACCOUNTS_T3_KEY"),
          });
        }
      })
    );

    it.effect("serves only the loopback usage route and releases its listener on interruption", () =>
      Effect.gen(function* () {
        expect(accountQuotaListener).toEqual({ hostname: "127.0.0.1", idleTimeout: 10, maxRequestBodySize: 1024 });
        const hostname = "127.0.0.1";
        const address = yield* BunHttpServer.make({ hostname, port: 0 }).pipe(
          Effect.map((server) => server.address),
          Effect.scoped
        );
        if (!NetAddress.isInetAddress(address)) return yield* Effect.die("Expected a TCP address");
        const { port } = address;
        const fiber = yield* run(["--t3", "--port", String(port)], { BEEP_ACCOUNTS_T3_KEY: credential }).pipe(
          Effect.forkChild
        );
        const root = `http://${hostname}:${port}`;
        const wrongPath = yield* HttpClient.get(root).pipe(Effect.retry({ times: 20 }));
        expect(wrongPath.status).toBe(404);
        const wrongMethod = yield* HttpClient.post(`${root}/usage`);
        expect(wrongMethod.status).toBe(404);
        const oversized = yield* HttpClient.post(`${root}/usage`, { body: HttpBody.uint8Array(new Uint8Array(1025)) });
        expect(oversized.status).toBe(413);
        const missing = yield* HttpClient.get(`${root}/usage`);
        expect(missing.status).toBe(401);
        yield* Fiber.interrupt(fiber);
        const rebound = yield* BunHttpServer.make({ hostname, port });
        expect(rebound.address).toEqual(address);
      })
    );
  });
  const requestQuota = (authorization: string, quotas: typeof AccountQuotas.Service) =>
    accountQuotaHandler(quotas).pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        HttpServerRequest.fromWeb(new Request("http://127.0.0.1/usage", { headers: { authorization } }))
      ),
      Effect.map((response) => HttpServerResponse.toWeb(response))
    );
  const getQuota = Effect.fnUntraced(function* (authorization: string, maxAgeMs = 300000) {
    const layer = AccountQuotas.layer(Redacted.make(credential))(Duration.millis(maxAgeMs));
    const services = yield* Layer.build(layer);
    return yield* requestQuota(authorization, Context.get(services, AccountQuotas));
  });
  it.effect("distinguishes invalid projections and slow reads from missing snapshots", () =>
    Effect.gen(function* () {
      const authorized = () => Effect.succeed(true);
      const invalid = yield* S.decodeUnknownEffect(S.String)(42).pipe(Effect.flip);
      const error = yield* requestQuota(bearer, AccountQuotas.of({ authorized, read: Effect.fail(invalid) }));
      expect(error.status).toBe(500);
      const slow = yield* requestQuota(bearer, AccountQuotas.of({ authorized, read: Effect.never })).pipe(
        Effect.forkChild
      );
      yield* TestClock.adjust("9 seconds");
      const expired = yield* Fiber.join(slow);
      expect(expired.status).toBe(504);
    })
  );
  it.layer(Layer.merge(MemoryFileSystem.layer, Path.layer), { timeout: "30 seconds" })((it) => {
    it.effect("uses the poll time under the poll floor and rejects future data at every level", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = "/poll";
        yield* fs.makeDirectory(root);
        const load = Effect.fnUntraced(function* (report: AccountsStatusReport) {
          const text = yield* AccountsStatusReportJson.encode(report);
          yield* fs.writeFileString(`${root}/account-headroom.json`, text);
          return yield* getQuota(bearer).pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromEnv({ env: { BEEP_PALANTIRI_STATE_ROOT: root } })
            )
          );
        });
        const stamp = (seconds: number) => DateTime.makeUnsafe(DateTime.toEpochMillis(now) + seconds * 1000);
        const polled = (label: string, seconds: number, asOf = O.none<DateTime.Utc>()) =>
          AccountUsage.make({ ...ok(label, [session(20)], "codex", asOf), polledAt: O.some(stamp(seconds)) });
        const report = reportOf([
          polled("g", 0, O.some(stamp(-100))),
          polled("a", -299),
          polled("b", -301),
          polled("c", 1),
          polled("d", 0, O.some(stamp(-301))),
          polled("e", 0, O.some(stamp(1))),
          ok("f", [UsageWindow.make({ ...session(50), borrowedAt: stamp(1) })], "codex"),
        ]);
        yield* now.pipe(DateTime.toEpochMillis, TestClock.setTime);
        const upcoming = yield* load(AccountsStatusReport.make({ ...report, generatedAt: stamp(1) }));
        expect(upcoming.status).toBe(503);
        const current = yield* load(report);
        const body = yield* Effect.promise(() => current.json());
        expect(body).toMatchObject({
          accounts: [
            { id: "codex-1", ageMs: 299000, asOf: DateTime.formatIso(stamp(-299)) },
            { id: "codex-7", ageMs: 100000, asOf: DateTime.formatIso(stamp(-100)) },
          ],
        });
      })
    );
  });
  const quotaServices = Layer.mergeAll(
    MemoryFileSystem.layer,
    Path.layer,
    Layer.succeed(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { BEEP_PALANTIRI_STATE_ROOT: "/quota" } })
    )
  );
  it.layer(quotaServices, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect("rejects absent and incorrect bearer credentials before reading a missing file", () =>
      Effect.gen(function* () {
        for (const token of ["", "Basic fixture", "Bearer invalid"]) {
          const denied = yield* getQuota(token);
          expect(denied.status).toBe(401);
          const text = yield* Effect.promise(() => denied.text());
          expect(text).toBe("");
        }
        expect((yield* getQuota(bearer)).status).toBe(503);
      })
    );
    it.effect("keeps the original poll time when a cached Claude reading survives a failed retry", () =>
      Effect.gen(function* () {
        const stamp = (seconds: number) => DateTime.makeUnsafe(DateTime.toEpochMillis(now) + seconds * 1000);
        const kept = AccountUsage.make({ ...ok("cached", [session(20)]), polledAt: O.some(now) });
        const retry = AccountUsage.make({ ...failed("cached"), polledAt: O.some(stamp(360)) });
        const retained = retainLastGood([retry], [kept], stamp(290), stamp(360));
        const [row] = retained;
        assertTrue(row !== undefined && row.outcome._tag === "Ok");
        assertSome(row.polledAt, stamp(360));
        assertSome(row.outcome.asOf, now);
        const report = AccountsStatusReport.make({ ...reportOf(retained), generatedAt: stamp(360) });
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory("/quota", { recursive: true });
        const encoded = yield* AccountsStatusReportJson.encode(report);
        yield* fs.writeFileString("/quota/account-headroom.json", encoded);
        yield* stamp(370).pipe(DateTime.toEpochMillis, TestClock.setTime);
        const response = yield* getQuota(bearer);
        expect(response.status).toBe(503);
        const body = yield* Effect.promise(() => response.json());
        expect(body).toMatchObject({ ageMs: 10000, accounts: [] });
        yield* fs.remove("/quota/account-headroom.json");
      })
    );
    it.effect("maps fresh windows anonymously and drops retained readings before the file expires", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* TestClock.setTime(DateTime.toEpochMillis(now) + 1000);
        const report = reportOf([
          ok("a@example.com", [
            weekly(25, inHours(2)),
            weekly(40, O.none()),
            UsageWindow.make({ ...session(85), borrowedAt: DateTime.makeUnsafe(DateTime.toEpochMillis(now) - 1) }),
            UsageWindow.make({ kind: "cycle-scoped", scope: O.some("Pro"), usedPercent: 60, resetsAt: O.none() }),
          ]),
          ok("b@example.com", [session(10)], "claude", inHours(-1)),
          ok("e@example.com", [
            UsageWindow.make({
              ...session(99),
              resetsAt: O.some(DateTime.makeUnsafe(DateTime.toEpochMillis(now) + 500)),
            }),
          ]),
          failed("c@example.com"),
          ok("d@example.com", [
            UsageWindow.make({ ...session(15), borrowedAt: DateTime.makeUnsafe(DateTime.toEpochMillis(now) - 500) }),
          ]),
        ]);
        yield* fs.makeDirectory("/quota", { recursive: true });
        const encoded = yield* AccountsStatusReportJson.encode(report);
        yield* fs.writeFileString("/quota/account-headroom.json", encoded);
        const response = yield* getQuota(bearer, 1000);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        const body = yield* Effect.promise(() => response.json());
        expect(body).toEqual({
          version: 1,
          generatedAt: DateTime.formatIso(now),
          ageMs: 1000,
          accounts: [
            {
              id: "claude-1",
              label: "claude #1 · as of 2026-01-05T00:00:00.000Z",
              asOf: DateTime.formatIso(now),
              ageMs: 1000,
              windows: [
                {
                  id: "weekly",
                  kind: "weekly",
                  label: "weekly",
                  usedPercent: 25,
                  resetsAt: "2026-01-05T02:00:00.000Z",
                },
                { id: "weekly#2", kind: "weekly", label: "weekly", usedPercent: 40 },
                { id: "cycle-scoped:Pro", kind: "monthly", label: "cycle-scoped · Pro", usedPercent: 60 },
              ],
            },
          ],
        });
        const extended = yield* getQuota(bearer, 1500);
        const extendedBody = yield* Effect.promise(() => extended.json());
        expect(extendedBody).toMatchObject({
          accounts: [
            {
              id: "claude-1",
              ageMs: 1001,
              windows: [
                { usedPercent: 25 },
                { id: "weekly#2", usedPercent: 40 },
                { usedPercent: 85 },
                { id: "cycle-scoped:Pro", usedPercent: 60 },
              ],
            },
            { id: "claude-4", ageMs: 1500, windows: [{ usedPercent: 15 }] },
          ],
        });
        const expired = yield* getQuota(bearer, 999);
        expect(expired.status).toBe(503);
        const expiredBody = yield* Effect.promise(() => expired.json());
        expect(expiredBody).toEqual({
          version: 1,
          generatedAt: DateTime.formatIso(now),
          ageMs: 1000,
          accounts: [],
        });
      })
    );
  });
});
