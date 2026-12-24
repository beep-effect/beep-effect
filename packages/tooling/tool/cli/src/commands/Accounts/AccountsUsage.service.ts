/**
 * The account usage poller: reads the local proxy's stored logins and asks
 * each provider how full that account's plan limits are.
 *
 * **Details**
 *
 * Proxy logins are never refreshed or written. Junie is refreshed in memory
 * only and nothing is persisted. JetBrains may answer a grant with a rotated
 * refresh token; the stored token stays valid (Junie itself discards the
 * replacement and keeps it), so the poller uses the returned access token and
 * never uses or keeps the replacement.
 * Kimi rotates its refresh token on every refresh and its access token lives
 * fifteen minutes, so only the proxy's stored login is read: the proxy's own
 * refresh lead keeps it current, and the CLI's credential file is never read.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeOS from "node:os";
import { Fmt } from "@beep/cli-kit/Fmt";
import { $RepoCliId } from "@beep/identity/packages";
import { AccountHeadroomSpec } from "@beep/palantiri/AccountHeadroom";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { sha256Hex } from "@beep/repo-utils/Sha256Hex";
import { LiteralKit } from "@beep/schema";
import { getSomesStruct } from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Headers from "effect/http/Headers";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import { resolveWorkstationStateDir } from "../../internal/state/WorkstationState.ts";
import { resolveT3Cli } from "../Session/RouteProbe.service.ts";
import { AccountsError } from "./Accounts.errors.ts";
import {
  AccountOrigin,
  AccountProvider,
  AccountRef,
  AccountSnapshotJson,
  AccountsPoll,
  AccountsProgress,
  AccountsStatusReport,
  AccountUsage,
  AccountUsageOutcome,
  CreditBalance,
  CreditUnit,
  filesNaming,
  groupAccounts,
  isSameAccountAmong,
  rankAccount,
  rankAccounts,
  SignedInLogin,
  T3Refresh,
  UsageReading,
  UsageWindow,
  UsageWindowKind,
  withLastAccountId,
  withLikelyAccountId,
} from "./Accounts.schemas.ts";
import {
  AntigravityLoginFileJson,
  ClaudeCliConfigJson,
  ClaudeUsageBodyJson,
  CodexCliAuthJson,
  CodexUsageBodyJson,
  claudeCreditBalances,
  claudeUsageWindows,
  codexCreditBalances,
  codexLimitResets,
  codexSignedInEmail,
  codexUsageWindows,
  grokUsageWindows,
  JunieAccessOptionsBodyJson,
  JunieAuthTestBodyJson,
  JunieExchangeBodyJson,
  JunieQuotaBodyJson,
  JunieRefillBodyJson,
  JunieRefreshBodyJson,
  JunieStoredCredential,
  JunieStoredCredentialJson,
  jwtPayloadText,
  KimiProfileBodyJson,
  KimiUsageBodyJson,
  kimiCreditBalances,
  kimiProfileIdentity,
  kimiUsageWindows,
  MuseKeyBodyJson,
  museUsageWindows,
  ProxyAuthFileJson,
} from "./Accounts.wire.schemas.ts";
import { decodeAccountPoolManifestYaml } from "./AccountsPool.logic.ts";
import type * as PlatformError from "effect/PlatformError";
import type { AccountGroup, AccountSnapshot } from "./Accounts.schemas.ts";
import type {
  AntigravityLoginFile,
  JunieAccessOptionsBody,
  JunieQuotaBody,
  JunieRefillBody,
  JunieRefreshBody,
  KimiUsageBody,
  ProxyAuthFile,
} from "./Accounts.wire.schemas.ts";
import type { AccountPoolManifest } from "./AccountsPool.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/AccountsUsage.service");

/**
 * Service contract: list the accounts the proxy holds a login for, and poll
 * one account's plan limits.
 *
 * **Details**
 *
 * `poll` never fails: a missing login, a rejected token, a network error, or
 * an undecodable response becomes that account's outcome, so one bad account
 * cannot hide the others. `snapshots` reads the usage a local collector wrote
 * for providers the poller cannot read itself; an unreadable snapshot file is
 * skipped. `signedIn` reads which account the Claude and Codex CLIs on this
 * machine are signed in to, from their own config files; a missing or
 * unreadable file means no account is marked. `refreshT3` asks a running T3 Code
 * to read its accounts again, which it otherwise does only while one of its
 * windows is in use. It is absent where the usage files are not that server's own.
 *
 * `accounts` names a login the proxy stored without an email after its file. `poll` sends a
 * stored Kimi Code access token as it is, since the proxy refreshes it ahead of its fifteen-minute
 * expiry; a Kimi profile read that fails or takes over 8 seconds is dropped and the usages still
 * read. Without the tariff's `available` amount, a JetBrains AI row keeps its balance credit as
 * read, which may already include top-up, and adds no separate top-up row.
 *
 * **Example** (Poll every account)
 *
 * ```ts
 * import { pollAccounts } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(pollAccounts)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface AccountsUsageShape {
  readonly accounts: Effect.Effect<ReadonlyArray<AccountRef>, AccountsError>;
  readonly apiCredits?: Effect.Effect<ReadonlyArray<BillingRow>>;
  readonly poll: (account: AccountRef) => Effect.Effect<AccountUsage>;
  readonly refreshT3?: Effect.Effect<void, AccountsError>;
  readonly signedIn: Effect.Effect<ReadonlyArray<SignedInLogin>>;
  readonly snapshots: Effect.Effect<ReadonlyArray<AccountUsage>, AccountsError>;
}

/**
 * Context tag for the account usage poller.
 *
 * **Example** (Request the poller)
 *
 * ```ts
 * import { AccountsUsage } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(Effect.gen(function* () { return yield* AccountsUsage }))) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class AccountsUsage extends Context.Service<AccountsUsage, AccountsUsageShape>()($I`AccountsUsage`) {}

// decision: accounts-t3-drivers
const T3Driver = LiteralKit(["claudeAgent", "codex", "cursor", "antigravity"]);
const T3Window = S.Struct({
  id: S.String,
  kind: S.optionalKey(S.String),
  label: S.String,
  usedPercent: S.Finite.check(S.isBetween({ minimum: 0, maximum: 100 })),
  resetsAt: S.optionalKey(S.DateTimeUtcFromString),
});
const T3ResetOption = S.Struct({
  label: S.String,
  availableCount: S.Int,
  expiresAt: S.optionalKey(S.DateTimeUtcFromString),
});
const T3Credit = S.Struct({
  label: S.String,
  unit: CreditUnit,
  remaining: S.Finite,
  limit: S.optionalKey(S.Finite),
  expiresAt: S.optionalKey(S.DateTimeUtcFromString),
});
const T3Json = JsonStringCodec(
  S.Struct({
    schemaVersion: S.tag("t3-usage-snapshot/v1"),
    writtenAt: S.DateTimeUtcFromString,
    instanceId: S.NonEmptyString,
    driver: T3Driver,
    displayName: S.NonEmptyString,
    account: S.Struct({
      email: S.optionalKey(S.NonEmptyString),
      organizationId: S.String.pipe(S.NullOr, S.optionalKey),
      plan: S.optionalKey(S.String),
    }),
    usage: S.Struct({
      checkedAt: S.DateTimeUtcFromString,
      windows: S.Array(T3Window),
      resetCredits: S.optionalKey(
        S.Struct({
          availableCount: S.Int,
          nextExpiresAt: S.optionalKey(S.DateTimeUtcFromString),
          options: T3ResetOption.pipe(S.Array, S.optionalKey),
        })
      ),
      creditStatus: S.optionalKey(S.Unknown),
      unavailable: S.optionalKey(S.Unknown),
      needsUsageAccess: S.optionalKey(S.Boolean),
    }),
    prepaidCredits: S.Array(T3Credit),
  })
);
type T3WindowSlot = readonly [kind: UsageWindow["kind"], scope: O.Option<string>];
const plainSlot = (kind: UsageWindow["kind"]): T3WindowSlot => [kind, O.none()];
const t3WindowSlots = HashMap.fromIterable<string, T3WindowSlot>([
  ["seven_day", plainSlot("weekly")],
  ["five_hour", plainSlot("session")],
  ["monthly_spend", plainSlot("cycle")],
  ["totalPercentUsed", plainSlot("cycle")],
  ["autoPercentUsed", ["cycle-scoped", O.some("Auto")]],
  ["apiPercentUsed", ["cycle-scoped", O.some("API")]],
  ["gemini-weekly", plainSlot("weekly")],
  ["gemini-5h", plainSlot("session")],
  ["3p-weekly", ["weekly-scoped", O.some("Claude and GPT")]],
  ["3p-5h", ["session", O.some("Claude and GPT")]],
]);
const codexSlots = HashMap.fromIterable<string, T3WindowSlot>([
  ["session", plainSlot("session")],
  ["weekly", plainSlot("weekly")],
  ["monthly", plainSlot("cycle")],
]);
const isCodexSlotId = S.is(S.Literals(["primary", "secondary"]));
const t3WindowSlot = (w: typeof T3Window.Type): O.Option<T3WindowSlot> =>
  Str.startsWith("seven_day_")(w.id)
    ? O.some(["weekly-scoped", O.some(w.label)])
    : isCodexSlotId(w.id)
      ? O.flatMap(O.fromNullishOr(w.kind), (kind) => HashMap.get(codexSlots, kind))
      : HashMap.get(t3WindowSlots, w.id);
const t3Window = (w: typeof T3Window.Type): O.Option<UsageWindow> =>
  O.map(t3WindowSlot(w), ([kind, scope]) =>
    UsageWindow.make({ kind, scope, usedPercent: w.usedPercent, resetsAt: O.fromNullishOr(w.resetsAt) })
  );
const t3Provider = T3Driver.match({
  claudeAgent: () => AccountProvider.Enum.claude,
  codex: () => AccountProvider.Enum.codex,
  cursor: () => "cursor",
  antigravity: () => AccountProvider.Enum.antigravity,
});
const t3Unsupported = T3Driver.match({
  claudeAgent: () => "no usage data, as for any setup token",
  codex: () => "no usage data for a ChatGPT connection",
  cursor: () => "no usage data for this sign-in",
  antigravity: () => "no usage data for this sign-in",
});
const T3_LOCAL_PROXY_PLAN = "Custom API endpoint";
const T3_PLACEHOLDER_PLANS = ["ChatGPT Subscription", "Claude Subscription"];
const t3Plan = (plan: string | undefined): O.Option<string> =>
  O.filter(O.fromNullishOr(plan), (text) => !Str.endsWith(" account")(text) && !A.contains(T3_PLACEHOLDER_PLANS, text));
const t3Label = (email: string | undefined, instanceId: string, manifest: AccountPoolManifest | undefined) => {
  const plan = A.findFirst(manifest?.claudePlans ?? [], (entry) => entry.instanceId === instanceId);
  return email ?? O.getOrUndefined(plan)?.email ?? instanceId;
};
const codexAccountId = (provider: string, id: string | null | undefined): { readonly accountId?: string } =>
  provider === "codex" && P.isNotNullish(id) && Str.isNonEmpty(id) ? { accountId: id } : {};
const isMissingResetCount = S.is(S.Struct({ creditStatus: S.Struct({ unavailable: S.Struct({}) }) }));
const isUnsupported = S.is(S.Struct({ reason: S.tag("unsupported") }));
const t3Unreadable = (
  driver: typeof T3Driver.Type,
  { unavailable, needsUsageAccess }: { unavailable?: unknown; needsUsageAccess?: boolean }
) => {
  const Failed = AccountUsageOutcome.cases.Failed;
  if (isUnsupported(unavailable)) return Failed.makeOption({ reason: "unsupported", detail: t3Unsupported(driver) });
  if (needsUsageAccess === true)
    return Failed.makeOption({
      reason: "needs-usage-access",
      detail: "this sign-in lacks usage access",
    });
  return unavailable === undefined
    ? O.none()
    : Failed.makeOption({ reason: "read-failed", detail: "T3 Code could not read its usage" });
};
const t3NoWindows = AccountUsageOutcome.cases.Failed.makeOption({
  reason: "read-failed",
  detail: "T3 Code read no usage windows",
});
const t3Usage = (source: string, body: string, manifest: AccountPoolManifest | undefined) =>
  O.flatMap(T3Json.decodeOption(body), (snapshot) => {
    const { usage, account, driver } = snapshot;
    if (account.plan === T3_LOCAL_PROXY_PLAN) return O.none();
    const label = t3Label(account.email, snapshot.instanceId, manifest);
    const ref = {
      provider: t3Provider(driver),
      label,
      source,
      origin: AccountOrigin.Enum.t3,
      ...codexAccountId(driver, account.organizationId),
    };
    const windows = A.getSomes(A.map(usage.windows, t3Window));
    const unreadable = O.orElse(t3Unreadable(driver, usage), () =>
      driver !== "claudeAgent" && A.isReadonlyArrayEmpty(windows) ? t3NoWindows : O.none()
    );
    if (O.isSome(unreadable))
      return O.map(AccountRef.makeOption(ref), (row) => AccountUsage.make({ account: row, outcome: unreadable.value }));
    return AccountUsage.makeOption({
      account: AccountRef.make(ref),
      outcome: AccountUsageOutcome.cases.Ok.make({
        identity: O.some(label),
        plan: t3Plan(account.plan),
        windows,
        credits: A.map(snapshot.prepaidCredits, (c) =>
          CreditBalance.make({ ...c, limit: O.fromNullishOr(c.limit), expiresAt: O.fromNullishOr(c.expiresAt) })
        ),
        limitResets: O.fromNullishOr(usage.resetCredits?.availableCount),
        ...(usage.resetCredits === undefined ? {} : { resetDetails: usage.resetCredits }),
        ...(usage.resetCredits === undefined && isMissingResetCount(usage)
          ? { limitResetsUnknownSince: usage.checkedAt }
          : {}),
        asOf: O.some(usage.checkedAt),
      }),
    });
  });
type BillingRow = NonNullable<AccountsStatusReport["apiCredits"]>[number];
type BillingGrant = NonNullable<AccountPoolManifest["consoleCredits"][number]["grants"]>[number];
const BillingKind = LiteralKit(["anthropicadmin", "openaiadmin", "venice"]);
const BillingRequest = S.Struct({
  kind: BillingKind,
  name: S.String,
  ref: S.String,
  start: S.DateTimeUtc,
  end: S.DateTimeUtc,
  amount: S.Finite,
});
const PageFields = { has_more: S.Boolean, next_page: S.String.pipe(S.NullOr, S.optionalKey) };
const AnthropicCost = S.Struct({ amount: S.NumberFromString.check(S.isFinite()), currency: S.tag("USD") });
const OpenAiCost = S.Struct({ amount: S.Struct({ value: S.Finite, currency: S.tag("usd") }) });
const AnthropicBucket = S.Struct({ results: S.Array(AnthropicCost) });
const OpenAiBucket = S.Struct({ results: S.Array(OpenAiCost) });
const AnthropicCosts = JsonStringCodec(S.Struct({ ...PageFields, data: S.Array(AnthropicBucket) }));
const OpenAiCosts = JsonStringCodec(S.Struct({ ...PageFields, data: S.Array(OpenAiBucket) }));
const VeniceBalance = JsonStringCodec(
  S.Struct({ balances: S.Struct({ bundledCredits: S.Finite, usd: S.NullOr(S.Finite) }) })
);
const BillingCache = JsonStringCodec(
  S.Struct({
    attempt: S.DateTimeUtcFromString,
    status: S.Literals(["measured", "admin access unavailable", "unavailable", "key unavailable"]),
    remaining: S.optionalKey(S.Finite),
    usd: S.optionalKey(S.Finite),
    asOf: S.optionalKey(S.DateTimeUtcFromString),
  })
);
const grantInterval = (grant: BillingGrant, now: DateTime.Utc) => {
  const anchor = grant.grantedAt;
  const current = DateTime.toPartsUtc(now);
  const initial = DateTime.toPartsUtc(anchor);
  const delta =
    grant.monthly === true ? Math.max(0, (current.year - initial.year) * 12 + current.month - initial.month) : 0;
  const months = delta > 0 && DateTime.isGreaterThan(DateTime.add(anchor, { months: delta }), now) ? delta - 1 : delta;
  const start = DateTime.add(anchor, { months });
  const end =
    grant.expiresAt === undefined
      ? DateTime.add(anchor, { months: months + 1 })
      : DateTime.add(grant.expiresAt, { months });
  return { start, end, amount: grant.amount };
};

const grantWindow = (grants: A.NonEmptyReadonlyArray<BillingGrant>, now: DateTime.Utc) => {
  const intervals = A.map(grants, (grant) => grantInterval(grant, now));
  const active = A.filter(
    intervals,
    (g) => DateTime.isLessThanOrEqualTo(g.start, now) && DateTime.isGreaterThan(g.end, now)
  );
  if (A.isReadonlyArrayNonEmpty(active)) {
    return A.reduce(A.tailNonEmpty(active), active[0], (sum, g) => ({
      start: DateTime.min(sum.start, g.start),
      end: DateTime.min(sum.end, g.end),
      amount: sum.amount + g.amount,
    }));
  }
  const upcoming = A.filter(intervals, (g) => DateTime.isGreaterThan(g.start, now));
  return A.isReadonlyArrayNonEmpty(upcoming)
    ? A.sortWith(upcoming, (g) => g.start, DateTime.Order)[0]
    : A.lastNonEmpty(A.sortWith(intervals, (g) => g.end, DateTime.Order));
};

const saveBillingCache = Effect.fnUntraced(function* (
  fs: FileSystem.FileSystem,
  cache: string,
  row: Parameters<typeof BillingCache.encode>[0]
) {
  const encoded = yield* BillingCache.encode(row);
  yield* fs.writeFileString(`${cache}.tmp`, encoded, { mode: 0o600 });
  yield* fs.rename(`${cache}.tmp`, cache);
});

const billingRequest = (
  input: typeof BillingRequest.Type,
  key: string,
  now: DateTime.Utc,
  page: string | undefined
) => {
  const anthropic = input.kind === "anthropicadmin";
  const venice = input.kind === "venice";
  const url = venice
    ? "https://api.venice.ai/api/v1/billing/balance"
    : anthropic
      ? "https://api.anthropic.com/v1/organizations/cost_report"
      : "https://api.openai.com/v1/organization/costs";
  const headers = anthropic
    ? { "x-api-key": key, "anthropic-version": "2026-10-21" }
    : { authorization: `Bearer ${key}` };

  const params = venice
    ? {}
    : anthropic
      ? { starting_at: DateTime.formatIso(input.start), ending_at: DateTime.formatIso(now) }
      : {
          start_time: Math.floor(DateTime.toEpochMillis(input.start) / 1000),
          end_time: Math.floor(DateTime.toEpochMillis(now) / 1000),
        };
  return HttpClientRequest.get(url).pipe(
    HttpClientRequest.setHeaders(headers),
    HttpClientRequest.setUrlParams({ ...params, ...(page === undefined ? {} : { page }) })
  );
};
const veniceReading = Effect.fnUntraced(function* (body: string, now: DateTime.Utc) {
  const { balances } = yield* VeniceBalance.decode(body);
  return {
    status: "measured" as const,
    remaining: balances.bundledCredits,
    ...(balances.usd !== null && balances.usd > 0 ? { usd: balances.usd } : {}),
    asOf: now,
  };
});
const billingFailure = (status: number, venice: boolean) =>
  !venice && isRejectedStatus(status)
    ? { status: "admin access unavailable" as const }
    : { status: "unavailable" as const };
const pageCost = (buckets: ReadonlyArray<typeof AnthropicBucket.Type | typeof OpenAiBucket.Type>) => {
  let total = 0;
  for (const bucket of buckets)
    for (const entry of bucket.results) total += P.isNumber(entry.amount) ? entry.amount / 100 : entry.amount.value;
  return total;
};
const nextBillingPage = (cursor: string | null | undefined, page: string | undefined) =>
  cursor == null || cursor === page
    ? Effect.fail(AccountsError.make({ reason: "decode", message: "Billing response has no next page cursor." }))
    : Effect.succeed(cursor);
const decodeCostPage = (anthropic: boolean, body: string) =>
  anthropic ? AnthropicCosts.decode(body) : OpenAiCosts.decode(body);
const fetchBilling = Effect.fn("AccountsUsage.fetchBilling")(function* (
  client: HttpClient.HttpClient,
  input: typeof BillingRequest.Type,
  key: string,
  now: DateTime.Utc
) {
  const anthropic = input.kind === "anthropicadmin";
  const venice = input.kind === "venice";
  let total = 0;
  let page: string | undefined;
  for (let index = 0; index < 100; index++) {
    const request = billingRequest(input, key, now, page);
    const response = yield* client.execute(request);
    const body = yield* response.text;
    if (response.status !== 200) return billingFailure(response.status, venice);
    if (venice) return yield* veniceReading(body, now);
    const result = yield* decodeCostPage(anthropic, body);
    total += pageCost(result.data);
    if (!result.has_more)
      return { status: "measured" as const, remaining: Math.max(0, input.amount - total), asOf: now };
    page = yield* nextBillingPage(result.next_page, page);
  }
  return { status: "unavailable" as const };
});

const readBillingKey = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, home: string, keyFile: string) {
  const dir = yield* fs.lstat(`${home}/.config/beep/account-pool`).pipe(Effect.option);
  const info = yield* fs.lstat(keyFile).pipe(Effect.option);
  return O.isSome(dir) &&
    dir.value.type === "Directory" &&
    O.isSome(info) &&
    (info.value.mode & 0o777) === 0o600 &&
    info.value.type === "File"
    ? yield* fs.readFileString(keyFile).pipe(
        Effect.map(Str.trim),
        Effect.orElseSucceed(() => "")
      )
    : "";
});
const makeBillingReader = (fs: FileSystem.FileSystem, client: HttpClient.HttpClient, home: string) =>
  Effect.fn("AccountsUsage.billing")(function* (manifest: AccountPoolManifest) {
    const now = yield* DateTime.now;
    const cacheDir = `${home}/.cache/beep/account-credits`;
    const read = Effect.fnUntraced(function* (input: typeof BillingRequest.Type) {
      const hash = new Bun.CryptoHasher("sha256").update(input.ref).digest("hex");
      const base = `${input.kind}-${input.name}-${hash}`;
      const keyFile = `${home}/.config/beep/account-pool/${base}.key`;
      const expiry = input.kind === "venice" ? 0 : DateTime.toEpochMillis(input.end);
      const cache = `${cacheDir}/${base}-${DateTime.toEpochMillis(input.start)}-${expiry}-${input.amount}.json`;
      const readCache = fs
        .readFileString(cache)
        .pipe(Effect.flatMap(BillingCache.decode), Effect.option, Effect.map(O.getOrUndefined));
      const previous = yield* readCache;
      if (previous !== undefined && DateTime.toEpochMillis(now) - DateTime.toEpochMillis(previous.attempt) < 900000)
        return previous;
      return yield* Effect.gen(function* () {
        yield* fs.makeDirectory(cacheDir, { recursive: true, mode: 0o700 });
        const lock = `${cache}.lock`;
        const locked = yield* fs.makeDirectory(lock).pipe(Effect.option);
        if (O.isNone(locked)) {
          const info = yield* fs.stat(lock);
          if (O.exists(info.mtime, (t) => DateTime.toEpochMillis(now) - t.getTime() > 900000)) yield* fs.remove(lock);
          return previous ?? { status: "unavailable" as const };
        }
        return yield* Effect.gen(function* () {
          const latest = (yield* readCache) ?? previous;
          if (latest !== undefined && DateTime.toEpochMillis(now) - DateTime.toEpochMillis(latest.attempt) < 900000)
            return latest;
          const key = yield* readBillingKey(fs, home, keyFile);
          const outcome =
            key.length === 0
              ? { status: "key unavailable" as const }
              : yield* fetchBilling(client, input, key, now).pipe(
                  Effect.timeout(REQUEST_TIMEOUT),
                  Effect.orElseSucceed(() => ({ status: "unavailable" as const }))
                );
          const row = { ...(outcome.status === "measured" ? {} : latest), ...outcome, attempt: now };
          yield* saveBillingCache(fs, cache, row).pipe(Effect.ignore);
          return row;
        }).pipe(Effect.ensuring(fs.remove(lock).pipe(Effect.ignore)));
      }).pipe(Effect.orElseSucceed(() => previous ?? { status: "unavailable" as const }));
    });
    const rows: Array<BillingRow> = [];
    const entries = [
      ...A.map(manifest.consoleCredits, (c) => ({ ...c, kind: "anthropicadmin" as const })),
      ...A.map(
        A.filter(manifest.openaiCredits, (c) => c.enabled),
        (c) => ({ ...c, kind: "openaiadmin" as const })
      ),
    ];
    const grants = yield* Effect.forEach(
      entries,
      Effect.fnUntraced(function* (entry): Effect.fn.Return<BillingRow> {
        const label = (entry.kind === "anthropicadmin" ? "Anthropic Console " : "OpenAI Platform ") + entry.name;
        if (entry.grants === undefined) return { label, status: "grant not configured" };
        const { start, end, amount } = grantWindow(entry.grants, now);
        const base = { label, amount, expiresAt: end };
        if (DateTime.isGreaterThan(start, now)) return { ...base, status: "upcoming" };
        if (DateTime.isLessThanOrEqualTo(end, now)) return { ...base, status: "expired", remaining: 0 };
        if (entry.adminKeyRef === undefined) return { ...base, status: "configured-grant" };
        const reading = yield* read({ kind: entry.kind, name: entry.name, ref: entry.adminKeyRef, start, end, amount });
        return {
          ...base,
          ...reading,
          status: reading.status === "key unavailable" ? "admin access unavailable" : reading.status,
        };
      }),
      { concurrency: 4 }
    );
    rows.push(...grants);
    if (manifest.venice !== undefined) {
      const amount = manifest.venice.monthlyAmount;
      rows.push({
        label: "Venice bundled",
        amount,
        ...(yield* read({
          kind: "venice",
          name: "default",
          ref: manifest.venice.keyRef,
          start: DateTime.makeUnsafe(0),
          end: now,
          amount,
        })),
      });
    }
    if (manifest.gemini !== undefined)
      rows.push({ label: "Gemini monthly cap", status: "configured", amount: manifest.gemini.monthlyAmount });
    return rows;
  });

const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";
const MUSE_READ_ONLY_KEY_URL = "https://api.meta.ai/muse-code/key";
const GROK_BILLING_URL = "https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig";
const KIMI_GLOBAL_BASE_URL = "https://api.kimi.ai/coding/v1";
const KIMI_PROFILE_TIMEOUT = Duration.seconds(8);

/**
 * The Kimi Code API root for a proxy login: its `base_url` with `/v1` appended
 * when the proxy left it off, else the global deployment's root.
 *
 * **Example** (Complete the proxy's root)
 *
 * ```ts
 * import { kimiApiBase } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(kimiApiBase("https://api.kimi.com/coding/")) // "https://api.kimi.com/coding/v1"
 * console.log(kimiApiBase(undefined)) // "https://api.kimi.ai/coding/v1"
 * ```
 *
 * @param baseUrl - The `base_url` the proxy stored for the login, if any.
 * @returns The root the usages and profile paths are appended to.
 * @category utilities
 * @since 0.0.0
 */
export const kimiApiBase = (baseUrl: string | undefined): string =>
  pipe(
    O.fromNullishOr(baseUrl),
    O.map(Str.replace(/\/+$/, "")),
    O.filter(Str.isNonEmpty),
    O.map((root) => (Str.endsWith("/v1")(root) ? root : `${root}/v1`)),
    O.getOrElse(() => KIMI_GLOBAL_BASE_URL)
  );
const EMPTY_GRPC_WEB_FRAME = new Uint8Array(5);
const REQUEST_TIMEOUT = Duration.seconds(20);
const POLL_CONCURRENCY = 4;
const T3_REFRESH_TIMEOUT = Duration.seconds(35);

const T3_KILL_AFTER = Duration.seconds(2);

const T3_OUTPUT_AFTER_EXIT = Duration.seconds(1);

const t3RefreshFailed = (message: string, cause?: PlatformError.PlatformError) =>
  Effect.fail(AccountsError.make({ reason: "usage", message, ...(cause === undefined ? {} : { cause }) }));

const t3RefreshRefusal = (output: string): string =>
  Str.includes("Unrecognized flag")(output)
    ? "this build has no `t3 usage limits --refresh`; update it"
    : Str.includes("requires a running T3 Code server")(output)
      ? "it is not running"
      : "its server did not answer the request";

const isPolledProvider = S.is(AccountProvider);

const providerOfLogin: Readonly<Record<string, AccountProvider>> = {
  claude: "claude",
  codex: "codex",
  meta: "muse",
  xai: "grok",
  kimi: "kimi",
  "kimi-ai": "kimi",
};

const providerOfLoginType = (type: string): O.Option<AccountProvider> => O.fromNullishOr(providerOfLogin[type]);

const mapPlatformError = (cause: PlatformError.PlatformError): AccountsError =>
  AccountsError.make({
    reason: cause.reason._tag === "PermissionDenied" ? "denied" : "io",
    message: cause.message,
    cause,
  });

const byProviderThenLabel = Order.combine(
  Order.mapInput(Order.String, (account: AccountRef) => account.provider),
  Order.mapInput(Order.String, (account: AccountRef) => account.label)
);

const loginRejected = AccountUsageOutcome.cases.NeedsLogin.make({
  detail: "the provider rejected the proxy's stored login; sign this account in to the proxy again",
});

const failed = (detail: string) =>
  AccountUsageOutcome.cases.Failed.make({
    detail: pipe(detail, Str.replace(/\s+/gu, " "), Fmt.stripControls, Str.trim),
  });

const antigravitySignedOut = AccountUsageOutcome.cases.NeedsLogin.make({
  detail: "the Antigravity CLI holds no login; run `agy` and sign in",
});

const claudeRateLimited = failed(
  "Anthropic rate-limited the usage read; every Claude Code session on this account shares that limit"
);

const isRejectedStatus = (status: number): boolean => status === 401 || status === 403;

const INGRAZZIO_EXPIRED_TOKEN_STATUS = 407;
const isJunieTokenRejected = (status: number): boolean =>
  isRejectedStatus(status) || status === INGRAZZIO_EXPIRED_TOKEN_STATUS;

class JunieRefreshResponse extends S.Opaque<JunieRefreshResponse, { readonly brand: unique symbol }>()(
  S.Struct({ status: S.Finite, body: S.String }).pipe(
    $I.annoteSchema("JunieRefreshResponse", {
      description: "JetBrains OAuth response to validate without persisting.",
    })
  )
) {}

class GrokUsageResponse extends S.Opaque<GrokUsageResponse, { readonly brand: unique symbol }>()(
  S.Struct({ identity: S.Option(S.String), status: S.Finite, body: S.Uint8Array }).pipe(
    $I.annoteSchema("GrokUsageResponse", { description: "Account identity and binary Grok billing response." })
  )
) {}

type UsageTextResponse = {
  readonly identity: O.Option<string>;
  readonly status: number;
  readonly body: string;
};

const decodedOutcome =
  <Body>(
    name: string,
    decode: (text: string) => O.Option<Body>,
    toOutcome: (body: Body, response: UsageTextResponse) => AccountUsageOutcome
  ) =>
  (response: UsageTextResponse): AccountUsageOutcome => {
    if (isRejectedStatus(response.status)) return loginRejected;
    if (response.status !== 200) return failed(`${name} answered HTTP ${response.status}`);
    return O.match(decode(response.body), {
      onNone: () => failed(`${name} answered with a body this version cannot read`),
      onSome: (body) => toOutcome(body, response),
    });
  };

/**
 * Turn a Claude usage response into an outcome.
 *
 * **Details**
 *
 * Claude answers an expired token with HTTP 200 and an `authentication_error` body, which
 * becomes a re-login request.
 *
 * **Example** (Read an expired login)
 *
 * ```ts
 * import { claudeUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const outcome = claudeUsageOutcome({
 *   identity: O.none(),
 *   status: 200,
 *   body: '{"error":{"type":"authentication_error","message":"expired"}}',
 * })
 * console.log(outcome._tag) // "NeedsLogin"
 * ```
 *
 * @param response - The account's identity, the HTTP status, and the body text.
 * @returns The windows, a re-login request, or the failure.
 * @category utilities
 * @since 0.0.0
 */
export const claudeUsageOutcome = (response: UsageTextResponse): AccountUsageOutcome => {
  if (isRejectedStatus(response.status)) return loginRejected;
  if (response.status === 429) return claudeRateLimited;
  return O.match(ClaudeUsageBodyJson.decodeOption(response.body), {
    onNone: () => failed(`Claude usage answered HTTP ${response.status} with a body this version cannot read`),
    onSome: (body) => {
      if (body.error !== undefined) {
        if (body.error.type === "rate_limit_error") return claudeRateLimited;
        return body.error.type === "authentication_error" ? loginRejected : failed(body.error.message);
      }
      return AccountUsageOutcome.cases.Ok.make({
        identity: response.identity,
        plan: O.none(),
        windows: claudeUsageWindows(body),
        credits: claudeCreditBalances(response.body),
        limitResets: O.none(),
        asOf: O.none(),
      });
    },
  });
};

/**
 * Turn a Codex usage response into an outcome.
 *
 * **Example** (Read a rejected login)
 *
 * ```ts
 * import { codexUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(codexUsageOutcome({ identity: O.none(), status: 401, body: "" })._tag) // "NeedsLogin"
 * ```
 *
 * @param response - The account's identity, the HTTP status, and the body text.
 * @returns The windows, a re-login request, or the failure.
 * @category utilities
 * @since 0.0.0
 */
export const codexUsageOutcome: (response: UsageTextResponse) => AccountUsageOutcome = decodedOutcome(
  "Codex usage",
  CodexUsageBodyJson.decodeOption,
  (body, response) =>
    AccountUsageOutcome.cases.Ok.make({
      identity: response.identity,
      plan: O.fromNullishOr(body.plan_type),
      windows: codexUsageWindows(body),
      credits: codexCreditBalances(body),
      limitResets: codexLimitResets(body),
      asOf: O.none(),
    })
);

/**
 * Turn a Muse Code key response into an outcome.
 *
 * **Example** (Read an idle account)
 *
 * ```ts
 * import { museUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const outcome = museUsageOutcome({ identity: O.none(), status: 200, body: '{"subs_tier_name":"Muse Code Everyday Usage"}' })
 * console.log(outcome._tag) // "Ok"
 * ```
 *
 * @param response - The account's identity, the HTTP status, and the body text.
 * @returns The windows, a re-login request, or the failure.
 * @category utilities
 * @since 0.0.0
 */
export const museUsageOutcome: (response: UsageTextResponse) => AccountUsageOutcome = decodedOutcome(
  "Muse Code",
  MuseKeyBodyJson.decodeOption,
  (body, response) =>
    AccountUsageOutcome.cases.Ok.make({
      identity: response.identity,
      plan: O.fromNullishOr(body.subs_tier_name),
      windows: museUsageWindows(body),
      credits: [],
      limitResets: O.none(),
      asOf: O.none(),
    })
);

/**
 * Turn a Kimi Code usages response, and the profile read beside it, into an
 * outcome.
 *
 * **Details**
 *
 * The profile supplies the identity and membership tier; when it cannot be
 * read the usage still counts, with the identity the proxy login carries.
 *
 * **Example** (Read a quiet account)
 *
 * ```ts
 * import { kimiUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const outcome = kimiUsageOutcome({ identity: O.none(), status: 200, body: '{"usages":{}}' }, O.none())
 * console.log(outcome._tag) // "Ok"
 * ```
 *
 * @param response - The account's identity, the HTTP status, and the usages body text.
 * @param profile - The profile body text, when the profile request answered 200.
 * @returns The windows, a re-login request, or the failure.
 * @category utilities
 * @since 0.0.0
 */
export const kimiUsageOutcome: {
  (profile: O.Option<string>): (response: UsageTextResponse) => AccountUsageOutcome;
  (response: UsageTextResponse, profile: O.Option<string>): AccountUsageOutcome;
} = dual(2, (response: UsageTextResponse, profile: O.Option<string>): AccountUsageOutcome => {
  const decodedProfile = O.flatMap(profile, KimiProfileBodyJson.decodeOption);
  return decodedOutcome<KimiUsageBody>("Kimi Code usages", KimiUsageBodyJson.decodeOption, (body) =>
    AccountUsageOutcome.cases.Ok.make({
      identity: O.orElse(O.flatMap(decodedProfile, kimiProfileIdentity), () => response.identity),
      plan: O.flatMap(decodedProfile, (value) => O.filter(O.fromNullishOr(value.user_level_name), Str.isNonEmpty)),
      windows: kimiUsageWindows(body),
      credits: kimiCreditBalances(body),
      limitResets: O.none(),
      asOf: O.none(),
    })
  )(response);
});

const JUNIE_AI_PRO_UNITS_PER_CREDIT = 100000;
const JUNIE_GRAZIE_AGENT = '{"name":"junie:cli","version":"3659.4"}';
const JunieJwtClaimsJson = JsonStringCodec(S.Struct({ exp: S.Finite.pipe(S.OptionFromOptionalKey) }));
const JUNIE_TOKEN_SKEW = Duration.seconds(60);

type JunieOkOutcome = (typeof AccountUsageOutcome.cases.Ok)["Type"];

class JunieQuotaReply extends S.Opaque<JunieQuotaReply, { readonly brand: unique symbol }>()(
  S.Struct({ status: S.Finite, body: S.String }).pipe(
    $I.annoteSchema("JunieQuotaReply", { description: "One Grazie quota endpoint's HTTP status and body text." })
  )
) {}

const isJunieLicenseCurrent = (validThrough: O.Option<string>, time: number): boolean =>
  !O.exists(
    validThrough,
    (date) =>
      !O.exists(DateTime.make(date), (at) => DateTime.toEpochMillis(at) + Duration.toMillis(Duration.days(1)) > time)
  );

const soleEligibleJunieLicense = (
  options: JunieAccessOptionsBody,
  licenseType: O.Option<string>,
  time: number
): O.Option<Redacted.Redacted<string>> => {
  const eligible = A.filter(
    options.aiAccessOptions,
    (option) =>
      option.aiAccessEnabled &&
      Str.toLowerCase(option.type) === "license" &&
      isJunieLicenseCurrent(option.validThrough, time)
  );
  const preferred = A.filter(eligible, (option) => O.exists(licenseType, (type) => O.contains(option.code, type)));
  const selected = preferred.length === 1 ? A.head(preferred) : eligible.length === 1 ? A.head(eligible) : O.none();
  return O.map(selected, (option) => option.licenseId);
};

const junieCycleCredits = (balance: JunieOkOutcome, quota: JunieQuotaBody): O.Option<ReadonlyArray<CreditBalance>> => {
  const tariff = quota.current.tariffQuota;
  const maximum = O.flatMap(tariff, (pool) => pool.maximum);
  const topUp = O.filter(
    O.flatMap(quota.current.topUpQuota, (pool) => pool.available),
    (amount) => amount.amount > 0
  );
  return O.map(
    O.flatMap(tariff, (pool) => pool.available),
    (available) => [
      ...A.map(balance.credits, (credit) =>
        CreditBalance.make({
          ...credit,
          label: "JetBrains AI cycle",
          unit: "credits",
          remaining: available.amount / JUNIE_AI_PRO_UNITS_PER_CREDIT,
          limit: O.map(maximum, (amount) => amount.amount / JUNIE_AI_PRO_UNITS_PER_CREDIT),
          expiresAt: O.none(),
        })
      ),
      ...A.map(A.fromOption(topUp), (amount) =>
        CreditBalance.make({
          label: "JetBrains AI top-up",
          unit: "credits",
          remaining: amount.amount / JUNIE_AI_PRO_UNITS_PER_CREDIT,
          limit: O.none(),
          expiresAt: O.none(),
        })
      ),
    ]
  );
};

const junieCycleWindows = (quota: JunieQuotaBody, refill: O.Option<JunieRefillBody>): ReadonlyArray<UsageWindow> => {
  const tariff = quota.current.tariffQuota;
  const resetsAt = pipe(
    O.flatMap(refill, (body) => body.current.next),
    O.orElse(() => quota.current.until),
    O.flatMap(DateTime.make)
  );
  return pipe(
    O.zipWith(
      O.flatMap(tariff, (pool) => pool.current),
      O.filter(
        O.flatMap(tariff, (pool) => pool.maximum),
        (max) => max.amount > 0
      ),
      (used, max) => (100 * used.amount) / max.amount
    ),
    O.filter(S.is(S.Finite)),
    O.map((usedPercent) => UsageWindow.make({ kind: "cycle", scope: O.none(), usedPercent, resetsAt })),
    A.fromOption
  );
};

const junieReplyBody = <A>(reply: JunieQuotaReply, decode: (text: string) => O.Option<A>): O.Option<A> =>
  reply.status === 200 ? decode(reply.body) : O.none();

const junieCycleOutcome = (
  balance: JunieOkOutcome,
  quotaReply: JunieQuotaReply,
  refillReply: JunieQuotaReply
): AccountUsageOutcome =>
  O.match(junieReplyBody(quotaReply, JunieQuotaBodyJson.decodeOption), {
    onNone: () => balance,
    onSome: (quota) =>
      AccountUsageOutcome.cases.Ok.make({
        ...balance,
        windows: junieCycleWindows(quota, junieReplyBody(refillReply, JunieRefillBodyJson.decodeOption)),
        credits: O.getOrElse(junieCycleCredits(balance, quota), () => balance.credits),
      }),
  });

const decodedJunieUsageOutcome: (response: UsageTextResponse) => AccountUsageOutcome = decodedOutcome(
  "JetBrains AI",
  JunieAuthTestBodyJson.decodeOption,
  (body, response) => {
    if (O.isNone(body.active)) return failed("JetBrains AI activity is unavailable");
    if (O.contains(body.active, false))
      return AccountUsageOutcome.cases.NeedsLogin.make({
        detail: "no active JetBrains AI license on this account; run `junie` and sign in with the licensed one",
      });
    if (O.isNone(body.balanceLeft) || !O.contains(body.balanceUnit, "CREDITS") || O.isNone(body.licenseType)) {
      return failed("JetBrains AI balance, unit, or license is unavailable");
    }
    return AccountUsageOutcome.cases.Ok.make({
      identity: response.identity,
      plan: O.map(body.licenseType, (license) => (license === "AIP" ? "JetBrains AI Pro" : license)),
      windows: [],
      credits: [
        CreditBalance.make({
          label: "JetBrains AI balance",
          unit: "credits",
          remaining: body.balanceLeft.value / JUNIE_AI_PRO_UNITS_PER_CREDIT,
          limit: O.none(),
          expiresAt: O.none(),
        }),
      ],
      limitResets: O.none(),
      asOf: O.none(),
    });
  }
);

/**
 * Read Junie's direct credit balance without inventing a cycle limit.
 *
 * **Example** (Reject a missing balance)
 *
 * ```ts
 * import { junieUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(junieUsageOutcome({ identity: O.none(), status: 200, body: "{}" })._tag) // "Failed"
 * ```
 *
 * @param response - The account identity, HTTP status, and auth/test body text.
 * @returns The credit balance, a definitive login rejection, or a transient failure.
 * @category utilities
 * @since 0.0.0
 */
export const junieUsageOutcome = (response: UsageTextResponse): AccountUsageOutcome =>
  isJunieTokenRejected(response.status)
    ? AccountUsageOutcome.cases.NeedsLogin.make({
        detail: "JetBrains rejected the Junie login; run `junie` and sign in again",
      })
    : decodedJunieUsageOutcome(response);

/**
 * Decode a JetBrains OAuth grant response for in-memory use.
 *
 * **Details**
 *
 * A rotated `refresh_token` in the body is accepted: the stored token stays
 * valid, and the caller never uses or keeps the replacement.
 *
 * **Example** (Accept a rotated refresh token)
 *
 * ```ts import.meta.vitest name="Accept a rotated refresh token"
 * import { junieRefreshOutcome } from "@beep/repo-cli/test/Accounts"
 *
 * const body = '{"access_token":"synthetic","refresh_token":"changed","expires_in":3600}'
 *
 * junieRefreshOutcome({ status: 200, body })._tag // => "Success"
 * ```
 *
 * @param response - The HTTP status and the OAuth body text.
 * @returns The decoded grant body, or the failure outcome to report.
 * @category utilities
 * @since 0.0.0
 */
export const junieRefreshOutcome = (
  response: S.Struct.Type<typeof JunieRefreshResponse.fields>
): Result.Result<JunieRefreshBody, AccountUsageOutcome> => {
  const { status, body } = response;
  if (status !== 200)
    return Result.fail(
      status === 400 || status === 401
        ? AccountUsageOutcome.cases.NeedsLogin.make({
            detail: `JetBrains OAuth refresh answered HTTP ${status}; run \`junie\` and sign in again`,
          })
        : failed(`JetBrains OAuth refresh answered HTTP ${status}`)
    );
  const decoded = JunieRefreshBodyJson.decodeOption(body);
  if (O.isNone(decoded)) return Result.fail(failed("JetBrains OAuth refresh is unavailable"));
  return Result.succeed(decoded.value);
};

class JunieAccessToken extends S.Opaque<JunieAccessToken, { readonly brand: unique symbol }>()(
  S.Struct({
    access_token: S.String.pipe(S.Redacted),
    id_token: S.String.pipe(S.Redacted, S.Option),
    expiresAt: S.Finite,
    credentialFingerprint: S.String,
  }).pipe(
    $I.annoteSchema("JunieAccessToken", {
      description:
        "A service-local Junie access token, its expiry in milliseconds, and the stored credential fingerprint.",
    })
  )
) {}

class JunieExchangeToken extends S.Opaque<JunieExchangeToken, { readonly brand: unique symbol }>()(
  S.Struct({ token: S.String.pipe(S.Redacted), expiresAt: S.Finite, credentialFingerprint: S.String }).pipe(
    $I.annoteSchema("JunieExchangeToken", { description: "A credential-bound, memory-only Grazie token." })
  )
) {}

const JunieFallbackJson = JsonStringCodec(S.Struct({ "jb-account-stored": JunieStoredCredential }));

/**
 * Turn a Grok Build billing reply into an outcome.
 *
 * **Example** (Read a rejected login)
 *
 * ```ts
 * import { grokUsageOutcome } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(grokUsageOutcome({ identity: O.none(), status: 401, body: new Uint8Array(0) })._tag) // "NeedsLogin"
 * ```
 *
 * @param response - The account's identity, the HTTP status, and the body bytes.
 * @returns The weekly window, a re-login request, or the failure.
 * @category utilities
 * @since 0.0.0
 */
export const grokUsageOutcome = (response: S.Struct.Type<typeof GrokUsageResponse.fields>): AccountUsageOutcome => {
  if (isRejectedStatus(response.status)) return loginRejected;
  if (response.status !== 200) return failed(`Grok billing answered HTTP ${response.status}`);
  return O.match(grokUsageWindows(response.body), {
    onNone: () => failed("Grok billing answered with a body this version cannot read"),
    onSome: (windows) =>
      AccountUsageOutcome.cases.Ok.make({
        identity: response.identity,
        plan: O.none(),
        windows,
        credits: [],
        limitResets: O.none(),
        asOf: O.none(),
      }),
  });
};

type ReadableUsage = AccountUsage & { readonly outcome: typeof AccountUsageOutcome.cases.Ok.Type };
const isOk = (usage: AccountUsage): usage is ReadableUsage => usage.outcome._tag === "Ok";

const accountOf = (usage: AccountUsage): AccountRef => usage.account;

const idOf = ({ accountId, likelyAccountId }: AccountRef): string | undefined => accountId ?? likelyAccountId;

const isLikelySameAccount = (left: AccountRef, right: AccountRef): boolean =>
  left.provider === right.provider &&
  left.label === right.label &&
  idOf(left) !== undefined &&
  idOf(left) === idOf(right);

const nameAsBefore = (
  usages: ReadonlyArray<AccountUsage>,
  previous: ReadonlyArray<AccountUsage>
): ReadonlyArray<AccountUsage> => {
  const named = withLastAccountId(A.map(previous, accountOf));
  return A.map(usages, (usage) => {
    const account = named(usage.account);
    return account === usage.account ? usage : AccountUsage.make({ ...usage, account });
  });
};

const observationTime = (row: AccountUsage) =>
  isOk(row) ? O.orElse(row.outcome.asOf, () => row.polledAt) : row.polledAt;

const weeklyReset = (row: ReadableUsage) =>
  A.findFirst(row.outcome.windows, (window) => window.kind === "weekly").pipe(O.flatMap((window) => window.resetsAt));

// decision: accounts-freshness-covers-a-refresh-cycle
const isFreshAt = (now: DateTime.Utc) => (at: DateTime.Utc) =>
  Duration.isLessThan(DateTime.distance(at, now), AccountHeadroomSpec.freshnessBound);

const optionalResetDetails = (details: ReadableUsage["outcome"]["resetDetails"], omit: boolean) =>
  details === undefined || omit ? {} : { resetDetails: details };

const expireClaudeDetails =
  (now: DateTime.Utc) =>
  (row: AccountUsage): AccountUsage => {
    if (row.account.provider !== "claude" || !isOk(row)) return row;
    const { borrowedAt = {}, resetDetails, ...ok } = row.outcome;
    const { plan: planReadAt, ...readings } = borrowedAt;
    const fresh = isFreshAt(now);
    const stamps: Readonly<Record<string, DateTime.Utc>> = readings;
    const expired = (at: DateTime.Utc | undefined) => at !== undefined && !fresh(at);
    const windows = A.filter(ok.windows, (window) => !expired(window.borrowedAt));
    if (windows.length === ok.windows.length && !A.some(R.values(stamps), expired)) return row;
    const kept: Readonly<Record<string, DateTime.Utc>> = {
      ...R.filter(stamps, fresh),
      ...(planReadAt === undefined ? {} : { plan: planReadAt }),
    };
    return AccountUsage.make({
      ...row,
      outcome: AccountUsageOutcome.cases.Ok.make({
        ...ok,
        windows,
        credits: expired(borrowedAt.credits) ? [] : ok.credits,
        limitResets: expired(borrowedAt.limitResets) ? O.none() : ok.limitResets,
        ...optionalResetDetails(resetDetails, expired(borrowedAt.resetDetails)),
        ...(R.isEmptyReadonlyRecord(kept) ? {} : { borrowedAt: kept }),
      }),
    });
  };

const usagesIn = (report: AccountsStatusReport): ReadonlyArray<AccountUsage> =>
  A.flatMap(report.groups, (group) => A.map(group.rows, (row) => row.usage));

const signedInTo = (report: AccountsStatusReport): ReadonlyArray<SignedInLogin> =>
  A.flatMap(report.groups, (group) =>
    A.flatMap(group.rows, (row) => (row.signedIn ? [SignedInLogin.make(row.usage.account)] : []))
  );

/**
 * Remove expired Claude supplements before reusing a staged report.
 *
 * **Example** (Filter a cached report at the current poll time)
 *
 * ```ts
 * import { AccountsStatusReport, refreshClaudeDetails } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const generatedAt = DateTime.makeUnsafe(0)
 * const report = AccountsStatusReport.make({ generatedAt, groups: [] })
 * console.log(refreshClaudeDetails(generatedAt)(report).groups.length) // 0
 * ```
 *
 * @param now - The time at which the report is read.
 * @returns A report transformation preserving the original observation time.
 * @category utilities
 * @since 0.0.0
 */
export const refreshClaudeDetails =
  (now: DateTime.Utc) =>
  (report: AccountsStatusReport): AccountsStatusReport => {
    const before = usagesIn(report);
    const usages = A.map(before, expireClaudeDetails(now));
    if (A.every(before, (usage, index) => usage === usages[index])) return report;
    return AccountsStatusReport.make({
      ...report,
      groups: groupAccounts(rankAccounts(usages, report.generatedAt), signedInTo(report)),
    });
  };

const observedBy =
  (generatedAt: DateTime.Utc) =>
  (usage: AccountUsage): AccountUsage =>
    AccountUsage.make({ ...usage, polledAt: O.orElseSome(usage.polledAt, () => generatedAt) });

/**
 * Rank a report again as of a later instant, so a reading that has gone stale
 * since the report was made stops ranking as ready or used up. Borrowed figures
 * past the same limit are dropped first, as on every poll.
 *
 * **Example** (Rank an empty report again)
 *
 * ```ts
 * import { AccountsStatusReport, rerankAccountsReport } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const report = AccountsStatusReport.make({ generatedAt: DateTime.makeUnsafe(0), groups: [] })
 * console.log(DateTime.toEpochMillis(rerankAccountsReport(report, DateTime.makeUnsafe(5)).generatedAt)) // 5
 * ```
 *
 * @param report - The report as it was made.
 * @param now - The instant to rank from.
 * @returns The same accounts ranked at `now`, for display.
 * @category utilities
 * @since 0.0.0
 */
export const rerankAccountsReport: {
  (now: DateTime.Utc): (report: AccountsStatusReport) => AccountsStatusReport;
  (report: AccountsStatusReport, now: DateTime.Utc): AccountsStatusReport;
} = dual(2, (report: AccountsStatusReport, now: DateTime.Utc): AccountsStatusReport => {
  const usages = A.map(usagesIn(report), flow(expireClaudeDetails(now), observedBy(report.generatedAt)));
  return AccountsStatusReport.make({
    ...report,
    generatedAt: now,
    groups: groupAccounts(rankAccounts(usages, now), signedInTo(report)),
  });
});

const sameWindow = (left: UsageWindow, right: UsageWindow) =>
  left.kind === right.kind && O.getOrUndefined(left.scope) === O.getOrUndefined(right.scope);

const windowLength = (kind: UsageWindow["kind"]): O.Option<Duration.Duration> =>
  UsageWindowKind.match(kind, {
    session: () => O.some(Duration.hours(5)),
    weekly: () => O.some(Duration.weeks(1)),
    "weekly-scoped": () => O.some(Duration.weeks(1)),
    cycle: O.none<Duration.Duration>,
    "cycle-scoped": O.none<Duration.Duration>,
  });

const startedAfter =
  (at: DateTime.Utc) =>
  (window: UsageWindow): boolean =>
    O.exists(O.all([window.resetsAt, windowLength(window.kind)]), ([resetsAt, length]) =>
      DateTime.isGreaterThan(DateTime.subtractDuration(resetsAt, length), at)
    );

const withoutSupersededResets = (
  primary: ReadableUsage["outcome"],
  outcome: ReadableUsage["outcome"],
  at: DateTime.Utc
): ReadableUsage["outcome"] => {
  const countedAt = outcome.borrowedAt?.limitResets ?? at;
  if (O.isNone(outcome.limitResets) || !A.some(primary.windows, startedAfter(countedAt))) return outcome;
  const { resetDetails: _superseded, ...kept } = outcome;
  return AccountUsageOutcome.cases.Ok.make({
    ...kept,
    limitResets: O.none(),
    limitResetsUnknownSince: countedAt,
  });
};

const supplementReading = (reading: ReadableUsage["outcome"], outcome: ReadableUsage["outcome"], at: DateTime.Utc) => {
  const borrow = (field: keyof NonNullable<typeof outcome.borrowedAt>, missing: boolean) =>
    missing ? { [field]: outcome.borrowedAt?.[field] ?? at } : {};
  const borrowedAt = {
    ...reading.borrowedAt,
    ...borrow("plan", O.isNone(reading.plan) && O.isSome(outcome.plan)),
    ...borrow("credits", A.isReadonlyArrayEmpty(reading.credits) && A.isReadonlyArrayNonEmpty(outcome.credits)),
    ...borrow("limitResets", O.isNone(reading.limitResets) && O.isSome(outcome.limitResets)),
    ...borrow("resetDetails", reading.resetDetails === undefined && outcome.resetDetails !== undefined),
  };
  const extra = A.map(outcome.windows, (window) =>
    UsageWindow.make({ ...window, borrowedAt: window.borrowedAt ?? at })
  );
  const limitResets = O.orElse(reading.limitResets, () => outcome.limitResets);
  const { limitResetsUnknownSince = outcome.limitResetsUnknownSince, ...known } = reading;
  return AccountUsageOutcome.cases.Ok.make({
    ...known,
    ...(R.isEmptyReadonlyRecord<string, DateTime.Utc>(borrowedAt) ? {} : { borrowedAt }),
    plan: O.orElse(reading.plan, () => outcome.plan),
    windows: A.dedupeWith(A.appendAll(reading.windows, extra), sameWindow),
    credits: A.isReadonlyArrayEmpty(reading.credits) ? outcome.credits : reading.credits,
    limitResets,
    ...optionalResetDetails(outcome.resetDetails, reading.resetDetails !== undefined),
    ...(O.isSome(limitResets) || limitResetsUnknownSince === undefined ? {} : { limitResetsUnknownSince }),
  });
};

const mergeClaudeDetails = (primary: ReadableUsage, candidates: ReadonlyArray<ReadableUsage>, now: DateTime.Utc) =>
  A.reduce(candidates, primary.outcome, (reading, other) => {
    const at = observationTime(other);
    const reset = weeklyReset(other);
    if (
      other === primary ||
      O.isNone(at) ||
      !isFreshAt(now)(at.value) ||
      (O.isSome(reset) && !O.contains(weeklyReset(primary), reset.value))
    )
      return reading;
    return supplementReading(reading, withoutSupersededResets(primary.outcome, other.outcome, at.value), at.value);
  });

const minuteOfWeek = (at: DateTime.Utc): number =>
  at.pipe(
    DateTime.toEpochMillis,
    Duration.millis,
    Duration.toMinutes,
    Num.round(0),
    Num.remainder(Duration.toMinutes(Duration.weeks(1)))
  );

const mayShareWeek =
  (primary: ReadableUsage) =>
  (other: ReadableUsage): boolean =>
    !O.exists(
      O.all([weeklyReset(primary), weeklyReset(other)]),
      ([left, right]) => minuteOfWeek(left) !== minuteOfWeek(right)
    );

const borrowPlan = (
  outcome: ReadableUsage["outcome"],
  candidates: ReadonlyArray<ReadableUsage>
): ReadableUsage["outcome"] =>
  O.match(
    O.isSome(outcome.plan) ? O.none<ReadableUsage>() : A.findFirst(candidates, (row) => O.isSome(row.outcome.plan)),
    {
      onNone: () => outcome,
      onSome: (twin) =>
        AccountUsageOutcome.cases.Ok.make({
          ...outcome,
          plan: twin.outcome.plan,
          ...O.match(
            O.orElse(O.fromUndefinedOr(twin.outcome.borrowedAt?.plan), () => observationTime(twin)),
            { onNone: () => ({}), onSome: (at) => ({ borrowedAt: { ...outcome.borrowedAt, plan: at } }) }
          ),
        }),
    }
  );

const failureSince = (chosen: ReadableUsage, twins: ReadonlyArray<AccountUsage>): O.Option<string> => {
  const millisOf = flow(
    O.map(DateTime.toEpochMillis),
    O.getOrElse(() => 0)
  );
  const readAt = millisOf(observationTime(chosen));
  const isFromFile = chosen.account.origin !== "t3" && O.isSome(chosen.outcome.asOf);
  return pipe(
    twins,
    A.filter((row) => millisOf(row.polledAt) > readAt || (isFromFile && isT3Unread(row))),
    A.sort(Order.mapInput(Order.flip(Order.Number), ({ polledAt }: AccountUsage) => millisOf(polledAt))),
    A.findFirst((row) =>
      row.outcome._tag === "Failed" && isTransientFailure(row)
        ? O.some(row.outcome.detail)
        : O.fromUndefinedOr(row.lastFailure)
    )
  );
};

const withTwinDetails = (
  usage: ReadableUsage,
  ordered: ReadonlyArray<ReadableUsage>,
  now: DateTime.Utc | undefined
): ReadableUsage["outcome"] =>
  usage.account.provider === "claude"
    ? O.match(
        O.orElse(O.fromUndefinedOr(now), () => observationTime(usage)),
        {
          onNone: () => usage.outcome,
          onSome: (at) => borrowPlan(mergeClaudeDetails(usage, ordered, at), A.filter(ordered, mayShareWeek(usage))),
        }
      )
    : borrowPlan(usage.outcome, ordered);

const isAntigravityPlaceholder = (row: AccountUsage): boolean =>
  row.account.provider === "antigravity" && row.account.origin !== "t3";

const unreadableRank = (row: AccountUsage): number =>
  row.outcome._tag === "NeedsLogin" || isAntigravityPlaceholder(row) ? 2 : row.account.origin === "t3" ? 1 : 0;

const rejectedLogin = (
  twins: ReadonlyArray<AccountUsage>,
  newest: ReadableUsage | undefined,
  now: DateTime.Utc | undefined
): O.Option<AccountUsage> => {
  const logins = A.filter(twins, (row) => row.account.origin !== "t3" && (O.isSome(row.polledAt) || !isOk(row)));
  const isStale = (row: ReadableUsage) =>
    now !== undefined && O.exists(rankAccount(row, now).reading, UsageReading.guards.Stale);
  return (newest === undefined || isStale(newest)) &&
    A.every(logins, (row) => row.account.provider !== "claude" && row.outcome._tag === "NeedsLogin")
    ? A.head(logins)
    : O.none();
};

const preferredUnreadable = (twins: ReadonlyArray<AccountUsage>): O.Option<AccountUsage> =>
  A.head(
    A.sort(
      twins,
      Order.combine(
        Order.mapInput(Order.Number, unreadableRank),
        Order.mapInput(Order.Boolean, ({ account }: AccountUsage) => account.accountId === undefined)
      )
    )
  );

const withFiles = (account: AccountRef, files: ReadonlyArray<string>): AccountRef => {
  const otherSources = A.filter(A.dedupe(files), (file) => file !== account.source);
  return AccountRef.make({
    ...Struct.omit(account, ["otherSources"]),
    ...(A.isReadonlyArrayEmpty(otherSources) ? {} : { otherSources }),
  });
};

const withFilesNamingIt = (account: AccountRef, twins: ReadonlyArray<AccountRef>): AccountRef =>
  withFiles(
    account,
    A.flatMap(twins, (twin) => (idOf(twin) === idOf(account) ? filesNaming(twin) : []))
  );

/**
 * Keep one readable login per account: the newest observation. Claude fills
 * missing details from recent readings in the same weekly cycle.
 *
 * **Details**
 *
 * Other providers borrow only a missing plan, from their newest twin that names one.
 * A plan does not age as a reading does, so it is borrowed however old the twin is.
 * A limit-reset count read before the newest reading's current window started
 * is not borrowed: a grant may have been spent on that reset, so the count is
 * unknown. An account nobody can read keeps one row too: a login that only failed to
 * answer stands for it before a rejected one. A rejected Claude proxy login does not
 * stand for an account T3 Code runs, because T3 Code can still use its own login.
 * For the other providers a rejected login shows unless another login of the account was
 * not rejected, or another source has a reading the report still counts as current.
 *
 * Two Codex logins with one email are separate accounts when their account ids
 * differ. An id counts as known when this poll or the last report has it, so an
 * account whose own file just disappeared does not hand its quota to the other one.
 * A login without an id joins the only id known for its email. If its row stays, the
 * row notes that id as a likely one. When several are known, it keeps a row of its own.
 * See {@link isSameAccountAmong}.
 *
 * **Example** (Drop nothing from an empty poll)
 *
 * ```ts
 * import { dedupeAccountUsages } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(dedupeAccountUsages([]).length) // 0
 * ```
 *
 * @param usages - Every polled login.
 * @param now - Observation cutoff for the current poll. Offline callers use the newest reading as their clock.
 * @param previous - The rows of the last report. They tell which account ids exist and which file named which; none of them is returned.
 * @returns One usage per provider, label and known account id.
 * @category utilities
 * @since 0.0.0
 */
export const dedupeAccountUsages: {
  (
    now: DateTime.Utc,
    previous?: ReadonlyArray<AccountUsage>
  ): (usages: ReadonlyArray<AccountUsage>) => ReadonlyArray<AccountUsage>;
  (usages: ReadonlyArray<AccountUsage>): ReadonlyArray<AccountUsage>;
  (
    usages: ReadonlyArray<AccountUsage>,
    now: DateTime.Utc,
    previous?: ReadonlyArray<AccountUsage>
  ): ReadonlyArray<AccountUsage>;
} = dual(
  (args) => A.isArray(args[0]),
  (
    input: ReadonlyArray<AccountUsage>,
    now?: DateTime.Utc,
    previous: ReadonlyArray<AccountUsage> = []
  ): ReadonlyArray<AccountUsage> => {
    const named = nameAsBefore(input, previous);
    const usages = now === undefined ? named : A.map(named, expireClaudeDetails(now));
    const accounts = A.map(A.appendAll(usages, previous), accountOf);
    const isSameAccount = isSameAccountAmong(accounts);
    const withLikelyId = withLikelyAccountId(accounts);
    return A.flatMap(usages, (usage, index) => {
      const twins = A.filter(usages, (other) => other === usage || isSameAccount(usage.account, other.account));
      const readable = A.filter(twins, isOk);
      const ordered = A.sort(readable, newestFirst);
      const preferred = O.getOrElse(
        rejectedLogin(twins, ordered[0], now),
        () => ordered[0] ?? O.getOrElse(preferredUnreadable(twins), () => usage)
      );
      if (preferred !== usage || !A.findFirstIndex(usages, (other) => other === usage).pipe(O.contains(index)))
        return [];
      const attempts = A.flatMap(twins, (row) => O.toArray(row.polledAt));
      const polledAt = A.last(A.sort(attempts, DateTime.Order));
      const outcome = isOk(usage) ? withTwinDetails(usage, ordered, now) : usage.outcome;
      const account = withFilesNamingIt(withLikelyId(usage.account), A.map(twins, accountOf));
      const { lastFailure: _outdated, ...current } = usage;
      const lastFailure = isOk(usage) ? failureSince(usage, twins) : O.none<string>();
      return [AccountUsage.make({ ...current, account, outcome, polledAt, ...getSomesStruct({ lastFailure }) })];
    });
  }
);

/**
 * Resolve the proxy's auth directory: `BEEP_ACCOUNTS_AUTH_DIR` when set, else
 * `$HOME/.cli-proxy-api`.
 *
 * **Example** (Build the resolver effect)
 *
 * ```ts
 * import { resolveAccountsAuthDir } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(resolveAccountsAuthDir)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const resolveAccountsAuthDir = Effect.gen(function* () {
  const configured = yield* Config.option(Config.String("BEEP_ACCOUNTS_AUTH_DIR"));
  if (O.isSome(configured) && Str.isNonEmpty(Str.trim(configured.value))) return configured.value;
  return `${yield* Config.String("HOME")}/.cli-proxy-api`;
}).pipe(
  Effect.mapError((cause) =>
    AccountsError.make({ reason: "usage", message: "Could not resolve the proxy auth directory.", cause })
  ),
  Effect.withSpan("AccountsUsage.resolveAuthDir")
);

/**
 * Build the live poller over the proxy's auth directory and the HTTP client in
 * context.
 *
 * **Example** (Build the live poller effect)
 *
 * ```ts
 * import { makeAccountsUsageLive } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(makeAccountsUsageLive())) // true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makeAccountsUsageLive = Effect.fn("AccountsUsage.makeLive")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const client = yield* HttpClient.HttpClient;
  const directory = yield* resolveAccountsAuthDir;
  const junieAccessToken = yield* Ref.make(O.none<JunieAccessToken>());
  const junieExchangeToken = yield* Ref.make(O.none<JunieExchangeToken>());
  const junieLicenseByFingerprint = yield* Ref.make(HashMap.empty<string, Redacted.Redacted<string>>());

  const crypto = yield* Digest.Digest;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const argument = Config.String("JUNIE_HOME");
  const String1 = yield* Config.String("HOME");
  const junieHome = yield* argument.pipe(Config.withDefault(path.join(String1, ".junie")));
  const bus = yield* Config.String("DBUS_SESSION_BUS_ADDRESS").pipe(
    Config.withDefault(
      `unix:path=/run/user/${yield* Config.String("UID").pipe(Config.withDefault(`${NodeOS.userInfo().uid}`))}/bus`
    )
  );
  const readJunie = Effect.fn("AccountsUsage.readJunie")(
    function* () {
      const realHome = yield* fs.realPath(junieHome);
      const key = `${yield* sha256Hex(Str.toLowerCase(realHome)).pipe(Effect.provideService(Digest.Digest, crypto))}jb-account-stored`;
      const stored = yield* spawner
        .string(
          ChildProcess.make("secret-tool", ["lookup", "service", "junie-cli", "account", key], {
            env: { DBUS_SESSION_BUS_ADDRESS: bus },
            extendEnv: true,
            stdin: "ignore",
            stderr: "ignore",
          })
        )
        .pipe(Effect.option);
      if (O.isSome(stored) && Str.isNonEmpty(Str.trim(stored.value))) {
        return O.some(JunieStoredCredentialJson.decodeOption(stored.value));
      }
      const fallback = yield* fs.readFileString(path.join(realHome, "secure_credentials.json")).pipe(Effect.option);
      return O.map(fallback, (text) =>
        O.map(JunieFallbackJson.decodeOption(text), (value) => value["jb-account-stored"])
      );
    },
    Effect.timeoutOption(REQUEST_TIMEOUT),
    Effect.map(O.flatten),
    Effect.orElseSucceed(O.none<O.Option<JunieStoredCredential>>)
  );

  const junieAccount = readJunie().pipe(
    Effect.map(
      O.map((credential) => {
        const identity = O.flatMap(credential, (value) => O.orElse(value.jbAccount.email, () => value.jbAccount.name));
        return AccountRef.make({
          provider: "junie",
          label: O.getOrElse(identity, () => "Junie"),
          source: junieHome,
        });
      })
    )
  );

  const antigravityHome = yield* Config.String("BEEP_ANTIGRAVITY_HOME").pipe(
    Config.withDefault(path.join(String1, ".gemini", "antigravity-cli"))
  );
  const antigravityLoginFile = path.join(antigravityHome, "antigravity-oauth-token");
  const readAntigravityLogin = fs
    .readFileString(antigravityLoginFile)
    .pipe(Effect.map(AntigravityLoginFileJson.decodeOption), Effect.orElseSucceed(O.none<AntigravityLoginFile>));

  const antigravityAccount = readAntigravityLogin.pipe(
    Effect.map(
      O.map((login) =>
        AccountRef.make({
          provider: "antigravity",
          label: O.getOrElse(O.fromNullishOr(login.id_token_email), () => "Antigravity"),
          source: antigravityLoginFile,
        })
      )
    )
  );

  const pollAntigravity = readAntigravityLogin.pipe(
    Effect.map(
      O.match({
        onNone: () => antigravitySignedOut,
        onSome: (login) =>
          login.token.refresh_token === undefined
            ? antigravitySignedOut
            : AccountUsageOutcome.cases.Failed.make({
                reason: "read-failed",
                detail: "signed in; T3 Code has not read its quota",
              }),
      })
    ),
    Effect.withSpan("AccountsUsage.pollAntigravity")
  );

  const pollJunie = Effect.fn("AccountsUsage.pollJunie")(function* () {
    const lastBalance = yield* Ref.make(O.none<AccountUsageOutcome>());
    const attempt = Effect.fnUntraced(function* () {
      const stored = yield* readJunie();
      if (O.isNone(stored)) return failed("Junie credential storage is unavailable");
      if (O.isNone(stored.value))
        return failed("Junie credential variant is unsupported; a JetBrains account login is required");
      const account = stored.value.value.jbAccount;
      const credentialFingerprint = yield* account.refresh_token.pipe(
        Redacted.value,
        sha256Hex,
        Effect.provideService(Digest.Digest, crypto)
      );
      const cached = yield* Ref.get(junieAccessToken);
      if (O.exists(cached, (value) => value.credentialFingerprint !== credentialFingerprint)) {
        yield* Ref.set(junieAccessToken, O.none());
        yield* Ref.set(junieExchangeToken, O.none());
      }
      const matching = O.filter(cached, (value) => value.credentialFingerprint === credentialFingerprint);
      const now = yield* Clock.currentTimeMillis;
      const token = O.match(matching, {
        onNone: () => account.access_token,
        onSome: (value) =>
          value.expiresAt - Duration.toMillis(JUNIE_TOKEN_SKEW) > now ? value.access_token : account.access_token,
      });
      const authTest = Effect.fnUntraced(function* (accessToken: Redacted.Redacted<string>) {
        const response = yield* client.execute(
          HttpClientRequest.get("https://ingrazzio-cloud-prod.labs.jb.gg/auth/test").pipe(
            HttpClientRequest.bearerToken(Redacted.value(accessToken)),
            HttpClientRequest.setHeaders({ "X-Accept-EAP-License": "true", "X-Accept-Release-License": "true" })
          )
        );
        return {
          identity: O.orElse(account.email, () => account.name),
          status: response.status,
          body: yield* response.text,
        } satisfies UsageTextResponse;
      });
      const enrich = Effect.fnUntraced(function* (
        response: UsageTextResponse,
        idToken: O.Option<Redacted.Redacted<string>>
      ) {
        const balance = junieUsageOutcome(response);
        if (balance._tag !== "Ok") return balance;
        yield* Ref.set(lastBalance, O.some(balance));
        if (O.isNone(idToken)) return balance;
        const loadLicense = Effect.fnUntraced(function* (time: number) {
          const switched = yield* client.execute(
            HttpClientRequest.post("https://oauth.account.jetbrains.com/oauth2/token").pipe(
              HttpClientRequest.bodyUrlParams({
                grant_type: "switch_audience",
                refresh_token: Redacted.value(account.refresh_token),
                client_id: "junie-cli",
                audience: "jcp-user-management",
              })
            )
          );
          const audience = junieRefreshOutcome({ status: switched.status, body: yield* switched.text });
          if (Result.isFailure(audience)) return Result.succeed(O.none<Redacted.Redacted<string>>());
          const listing = yield* client.execute(
            HttpClientRequest.get("https://api.jetbrains.cloud/user-management/api/ai-access-options").pipe(
              HttpClientRequest.bearerToken(Redacted.value(audience.success.access_token)),
              HttpClientRequest.setHeader("Accept", "application/json")
            )
          );
          if (listing.status !== 200) return Result.succeed(O.none<Redacted.Redacted<string>>());
          const text1 = yield* listing.text;
          const options = JunieAccessOptionsBodyJson.decodeOption(text1);
          if (O.isNone(options)) return Result.succeed(O.none<Redacted.Redacted<string>>());
          const licenseId = soleEligibleJunieLicense(
            options.value,
            O.flatMap(JunieAuthTestBodyJson.decodeOption(response.body), (body) => body.licenseType),
            time
          );
          if (O.isSome(licenseId)) {
            yield* Ref.update(junieLicenseByFingerprint, HashMap.set(credentialFingerprint, licenseId.value));
          }
          return Result.succeed(licenseId);
        });
        const mintExchange = Effect.fnUntraced(function* (time: number) {
          const got2 = yield* Ref.get(junieLicenseByFingerprint);
          const cachedLicense = HashMap.get(got2, credentialFingerprint);
          const loaded = O.isSome(cachedLicense) ? Result.succeed(cachedLicense) : yield* loadLicense(time);
          if (Result.isFailure(loaded)) return loaded;
          const selected = loaded.success;
          if (O.isNone(selected)) return Result.succeed(O.none<Redacted.Redacted<string>>());
          const pipe3 = yield* HttpClientRequest.post(
            "https://api.jetbrains.ai/auth/jetbrains-jwt/provide-access/license/v2"
          ).pipe(
            HttpClientRequest.bearerToken(Redacted.value(idToken.value)),
            HttpClientRequest.bodyJson({ licenseId: Redacted.value(selected.value) })
          );
          const provided = yield* client.execute(pipe3);
          if (provided.status >= 400 && provided.status < 500) {
            yield* Ref.update(junieLicenseByFingerprint, HashMap.remove(credentialFingerprint));
          }
          if (provided.status !== 200) return Result.succeed(O.none<Redacted.Redacted<string>>());
          const text4 = yield* provided.text;
          const decoded = JunieExchangeBodyJson.decodeOption(text4);
          if (O.isNone(decoded)) return Result.succeed(O.none<Redacted.Redacted<string>>());

          const exp = pipe(
            Redacted.value(decoded.value.token),
            jwtPayloadText,
            O.flatMap(JunieJwtClaimsJson.decodeOption),
            O.flatMap((claims) => claims.exp)
          );
          yield* Ref.set(
            junieExchangeToken,
            JunieExchangeToken.makeOption({
              token: decoded.value.token,
              credentialFingerprint,
              expiresAt: O.match(exp, {
                onNone: () => time + Duration.toMillis(Duration.minutes(10)),
                onSome: (seconds) =>
                  Math.min(
                    seconds * 1000 - Duration.toMillis(JUNIE_TOKEN_SKEW),
                    time + Duration.toMillis(Duration.minutes(10))
                  ),
              }),
            })
          );
          return decoded.value.token.pipe(O.some, Result.succeed);
        });
        const currentExchange = Effect.fnUntraced(function* (time: number) {
          const got5 = yield* Ref.get(junieExchangeToken);
          const cachedExchange = O.filter(
            got5,
            (value) => value.credentialFingerprint === credentialFingerprint && value.expiresAt > time
          );
          return O.isSome(cachedExchange)
            ? cachedExchange.value.token.pipe(O.some, Result.succeed)
            : yield* mintExchange(time);
        });
        const quotaRequest = Effect.fnUntraced(function* (exchange: Redacted.Redacted<string>, suffix: string) {
          const redactedNames = yield* Headers.CurrentRedactedNames;
          const pipe6 = yield* HttpClientRequest.post(`https://api.jetbrains.ai/user/v5/quota/${suffix}`).pipe(
            HttpClientRequest.setHeaders({
              "Grazie-Authenticate-JWT": Redacted.value(exchange),
              "Grazie-Agent": JUNIE_GRAZIE_AGENT,
            }),
            HttpClientRequest.bodyJson({})
          );
          const result = yield* client
            .execute(pipe6)
            .pipe(
              Effect.provideService(Headers.CurrentRedactedNames, A.append(redactedNames, "grazie-authenticate-jwt"))
            );
          return JunieQuotaReply.make({ status: result.status, body: yield* result.text });
        });
        const quotaReplies = (exchange: Redacted.Redacted<string>) =>
          Effect.all([quotaRequest(exchange, "get"), quotaRequest(exchange, "metadata/refill")], { concurrency: 2 });
        const withExchange = <E, R>(
          minted: Result.Result<O.Option<Redacted.Redacted<string>>, AccountUsageOutcome>,
          use: (exchange: Redacted.Redacted<string>) => Effect.Effect<AccountUsageOutcome, E, R>
        ): Effect.Effect<AccountUsageOutcome, E, R> =>
          Result.isFailure(minted)
            ? Effect.succeed(minted.failure)
            : O.match(minted.success, { onNone: () => Effect.succeed<AccountUsageOutcome>(balance), onSome: use });
        const cycleFrom = (exchange: Redacted.Redacted<string>) =>
          quotaReplies(exchange).pipe(Effect.map(([quota, refill]) => junieCycleOutcome(balance, quota, refill)));
        const detail = Effect.fnUntraced(function* () {
          const time = yield* Clock.currentTimeMillis;
          const currentExchange7 = yield* currentExchange(time);
          return yield* withExchange(
            currentExchange7,
            Effect.fnUntraced(function* (exchange) {
              const [quota, refill] = yield* quotaReplies(exchange);
              if (!isJunieTokenRejected(quota.status) && !isJunieTokenRejected(refill.status))
                return junieCycleOutcome(balance, quota, refill);
              yield* Ref.set(junieExchangeToken, O.none());
              const mintExchange8 = yield* mintExchange(time);
              return yield* withExchange(mintExchange8, cycleFrom);
            })
          );
        });
        return yield* detail().pipe(
          Effect.timeoutOption(Duration.seconds(8)),
          Effect.map(O.getOrElse(() => balance)),
          Effect.orElseSucceed(() => balance)
        );
      });
      const initial = yield* authTest(token);
      if (!isJunieTokenRejected(initial.status)) {
        return yield* enrich(
          initial,
          O.flatMap(
            O.filter(matching, (value) => value.expiresAt - Duration.toMillis(JUNIE_TOKEN_SKEW) > now),
            (value) => value.id_token
          )
        );
      }
      yield* Ref.set(junieAccessToken, O.none());
      const refreshed = yield* client.execute(
        HttpClientRequest.post("https://oauth.account.jetbrains.com/oauth2/token").pipe(
          HttpClientRequest.bodyUrlParams({
            grant_type: "refresh_token",
            refresh_token: Redacted.value(account.refresh_token),
            client_id: "junie-cli",
          })
        )
      );
      const refresh = junieRefreshOutcome({ status: refreshed.status, body: yield* refreshed.text });
      if (Result.isFailure(refresh)) return refresh.failure;
      yield* Ref.set(
        junieAccessToken,
        JunieAccessToken.makeOption({
          access_token: refresh.success.access_token,
          id_token: refresh.success.id_token,
          credentialFingerprint,
          expiresAt: (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.seconds(refresh.success.expires_in)),
        })
      );
      const authTest9 = yield* authTest(refresh.success.access_token);
      return yield* enrich(authTest9, refresh.success.id_token);
    });
    return yield* attempt().pipe(
      Effect.timeoutOption(REQUEST_TIMEOUT),
      Effect.flatMap((result) =>
        O.match(result, {
          onSome: Effect.succeed,
          onNone: () => Ref.get(lastBalance).pipe(Effect.map(O.getOrElse(() => failed("JetBrains AI poll timed out")))),
        })
      ),
      Effect.catchTag("HttpClientError", () => Effect.succeed(failed("JetBrains AI request is unavailable")))
    );
  });

  const readLogin = (source: string) =>
    fs
      .readFileString(source)
      .pipe(Effect.map(ProxyAuthFileJson.decodeOption), Effect.orElseSucceed(O.none<ProxyAuthFile>));

  const fetchText = (
    request: HttpClientRequest.HttpClientRequest,
    identity: O.Option<string>,
    toOutcome: (response: UsageTextResponse) => AccountUsageOutcome
  ) =>
    Effect.flatMap(client.execute(request), (response) =>
      Effect.map(response.text, (body) => toOutcome({ identity, status: response.status, body }))
    );

  const fetchOutcome = (provider: AccountProvider, login: ProxyAuthFile) => {
    const identity = O.fromNullishOr(login.email);
    const token = Redacted.value(login.access_token);
    return AccountProvider.match(provider, {
      claude: () =>
        fetchText(
          HttpClientRequest.get(CLAUDE_USAGE_URL).pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.setHeader("anthropic-beta", "oauth-2025-04-20")
          ),
          identity,
          claudeUsageOutcome
        ),
      codex: () =>
        fetchText(
          HttpClientRequest.get(CODEX_USAGE_URL).pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.setHeader("user-agent", "codex-cli"),
            HttpClientRequest.setHeaders(
              O.fromNullishOr(login.account_id).pipe(
                O.map((accountId) => ({ "chatgpt-account-id": accountId })),
                O.getOrElse(() => ({}))
              )
            )
          ),
          identity,
          codexUsageOutcome
        ),
      muse: () =>
        O.match(O.fromNullishOr(login.dca_token), {
          onNone: () =>
            Effect.succeed(
              AccountUsageOutcome.cases.NeedsLogin.make({ detail: "the proxy's Muse login carries no device token" })
            ),
          onSome: (deviceToken) =>
            fetchText(
              HttpClientRequest.post(MUSE_READ_ONLY_KEY_URL).pipe(
                HttpClientRequest.bearerToken(Redacted.value(deviceToken)),
                HttpClientRequest.setHeader("user-agent", "muse-code/1.0.2"),
                HttpClientRequest.acceptJson,
                HttpClientRequest.bodyJsonUnsafe({ dca_token: Redacted.value(deviceToken) })
              ),
              identity,
              museUsageOutcome
            ),
        }),
      junie: () => pollJunie(),
      antigravity: () => pollAntigravity,
      kimi: () => {
        const base = kimiApiBase(login.base_url);
        const get = (suffix: string) =>
          client.execute(
            HttpClientRequest.get(`${base}/${suffix}`).pipe(
              HttpClientRequest.bearerToken(token),
              HttpClientRequest.acceptJson
            )
          );
        return Effect.all(
          [
            Effect.flatMap(get("usages"), (response) =>
              Effect.map(response.text, (body) => ({ identity, status: response.status, body }))
            ),
            Effect.flatMap(get("me"), (response) =>
              response.status === 200 ? Effect.asSome(response.text) : Effect.succeedNone
            ).pipe(
              Effect.timeoutOption(KIMI_PROFILE_TIMEOUT),
              Effect.map(O.flatten),
              Effect.orElseSucceed(O.none<string>)
            ),
          ],
          { concurrency: 2 }
        ).pipe(Effect.map(([usage, profile]) => kimiUsageOutcome(usage, profile)));
      },
      grok: () =>
        Effect.flatMap(
          client.execute(
            HttpClientRequest.post(GROK_BILLING_URL).pipe(
              HttpClientRequest.bearerToken(token),
              HttpClientRequest.setHeader("x-grpc-web", "1"),
              HttpClientRequest.bodyUint8Array(EMPTY_GRPC_WEB_FRAME, "application/grpc-web+proto")
            )
          ),
          (response) =>
            Effect.map(response.arrayBuffer, (buffer) =>
              grokUsageOutcome({ identity, status: response.status, body: new Uint8Array(buffer) })
            )
        ),
    });
  };

  const accountAt = Effect.fnUntraced(function* (source: string) {
    const login = yield* readLogin(source);
    return O.flatMap(login, (file) =>
      file.disabled === true
        ? O.none()
        : O.map(providerOfLoginType(file.type), (provider) =>
            AccountRef.make({
              provider,
              label: O.getOrElse(O.fromNullishOr(file.email), () => path.basename(source, ".json")),
              source,
              ...codexAccountId(provider, file.account_id),
            })
          )
    );
  });

  const readJsonEntries = <Entry, E, R>(root: string, read: (source: string) => Effect.Effect<Entry, E, R>) =>
    fs.readDirectory(root).pipe(
      Effect.catchTag("PlatformError", (error) =>
        error.reason._tag === "NotFound" ? Effect.succeed(A.empty<string>()) : error.pipe(mapPlatformError, Effect.fail)
      ),
      Effect.map(A.filter(Str.endsWith(".json"))),
      Effect.flatMap(Effect.forEach((name) => read(path.join(root, name)), { concurrency: POLL_CONCURRENCY }))
    );

  const accounts = readJsonEntries(directory, accountAt).pipe(
    Effect.map(A.getSomes),
    Effect.zipWith(Effect.all([junieAccount, antigravityAccount], { concurrency: 2 }), (proxyAccounts, localAccounts) =>
      A.appendAll(proxyAccounts, A.getSomes(localAccounts))
    ),
    Effect.map(A.sort(byProviderThenLabel)),
    Effect.withSpan("AccountsUsage.accounts")
  );

  const poll = Effect.fn("AccountsUsage.poll")(function* (account: AccountRef) {
    if (account.provider === "junie") {
      return AccountUsage.make({ account, outcome: yield* pollJunie() });
    }
    if (account.provider === "antigravity") {
      return AccountUsage.make({ account, outcome: yield* pollAntigravity });
    }
    const login = yield* readLogin(account.source);
    if (O.isNone(login)) {
      return AccountUsage.make({
        account,
        outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "the proxy holds no readable login for it" }),
      });
    }
    if (!isPolledProvider(account.provider)) {
      return AccountUsage.make({ account, outcome: failed(`${account.provider} is read from a snapshot, not polled`) });
    }
    const outcome = yield* fetchOutcome(account.provider, login.value).pipe(
      Effect.timeoutOption(REQUEST_TIMEOUT),
      Effect.map(O.getOrElse(() => failed(`no answer within ${Duration.format(REQUEST_TIMEOUT)}`))),
      Effect.catchTag("HttpClientError", (error) => Effect.succeed(failed(error.message)))
    );
    return AccountUsage.make({ account, outcome });
  });

  const snapshotDirectory = yield* resolveWorkstationStateDir({
    override: "BEEP_ACCOUNTS_SNAPSHOT_DIR",
    store: "accounts",
  }).pipe(
    Effect.mapError((cause) =>
      AccountsError.make({ reason: "usage", message: "Could not resolve the accounts snapshot directory.", cause })
    )
  );

  const snapshotAt = (source: string) =>
    fs.readFileString(source).pipe(
      Effect.map(AccountSnapshotJson.decodeOption),
      Effect.orElseSucceed(O.none<AccountSnapshot>),
      Effect.map(
        O.map((snapshot) =>
          AccountUsage.make({
            account: AccountRef.make({ provider: snapshot.provider, label: snapshot.label, source }),
            outcome: AccountUsageOutcome.cases.Ok.make({
              identity: O.some(snapshot.label),
              plan: snapshot.plan,
              windows: snapshot.windows,
              credits: [],
              limitResets: O.none(),
              asOf: O.some(snapshot.capturedAt),
            }),
          })
        )
      )
    );

  const t3Home = path.join(String1, ".t3");
  const ownT3Dir = path.join(t3Home, "userdata/usage/instances");
  const t3Dir = yield* Config.String("BEEP_T3_USAGE_DIR").pipe(Config.withDefault(ownT3Dir));
  const t3Cli = yield* resolveT3Cli;
  const { command: t3Command, env: t3Env = {} } = O.getOrElse(t3Cli, () => ({
    command: "t3",
    env: undefined,
  }));
  const refreshT3 = Effect.gen(function* () {
    const handle = yield* spawner.spawn(
      ChildProcess.make(t3Command, ["usage", "limits", "--refresh", "--base-dir", t3Home], {
        env: t3Env,
        extendEnv: true,
        stdin: "ignore",
        forceKillAfter: T3_KILL_AFTER,
      })
    );
    const output = handle.all.pipe(
      Stream.decodeText,
      Stream.interruptWhen(Effect.andThen(handle.exitCode, Effect.sleep(T3_OUTPUT_AFTER_EXIT))),
      Stream.mkString
    );
    const [code, said] = yield* Effect.all([handle.exitCode, output], { concurrency: 2 });
    yield* Effect.annotateCurrentSpan("t3.exitCode", code);
    if (code !== 0) return yield* t3RefreshFailed(t3RefreshRefusal(said));
  }).pipe(
    Effect.scoped,
    Effect.catchTag("PlatformError", (cause) => t3RefreshFailed("its `t3` command could not be run", cause)),
    Effect.timeoutOrElse({
      duration: T3_REFRESH_TIMEOUT,
      orElse: () => t3RefreshFailed(`no answer within ${Duration.format(T3_REFRESH_TIMEOUT)}`),
    }),
    Effect.withSpan("AccountsUsage.refreshT3")
  );
  const manifest = yield* fs
    .readFileString(path.join(String1, ".config/beep/account-pool.yaml"))
    .pipe(Effect.flatMap(decodeAccountPoolManifestYaml), Effect.option, Effect.map(O.getOrUndefined));
  const apiCredits = manifest === undefined ? Effect.succeed([]) : makeBillingReader(fs, client, String1)(manifest);
  const t3 = readJsonEntries(t3Dir, (source) =>
    fs.readFileString(source).pipe(
      Effect.map((body) => t3Usage(source, body, manifest)),
      Effect.orElseSucceed(O.none<AccountUsage>)
    )
  ).pipe(Effect.orElseSucceed(() => []));
  const snapshots = readJsonEntries(snapshotDirectory, snapshotAt).pipe(
    Effect.zipWith(t3, (local, remote) => A.getSomes([...remote, ...local])),
    Effect.withSpan("AccountsUsage.snapshots")
  );

  const readOptional = (file: string) =>
    fs.readFileString(file).pipe(Effect.asSome, Effect.orElseSucceed(O.none<string>));

  const signedInAs = (provider: string, label: O.Option<string>, accountId?: string | null) =>
    O.map(label, (value) => SignedInLogin.make({ provider, label: value, ...codexAccountId(provider, accountId) }));

  const signedIn = Effect.gen(function* () {
    const home = yield* Config.String("HOME").pipe(Config.withDefault(""));
    const claudeDir = yield* Config.String("CLAUDE_CONFIG_DIR").pipe(Config.withDefault(home));
    const codexDir = yield* Config.String("CODEX_HOME").pipe(Config.withDefault(path.join(home, ".codex")));
    const readOptional10 = yield* readOptional(path.join(claudeDir, ".claude.json"));
    const claude = O.flatMap(readOptional10, ClaudeCliConfigJson.decodeOption);
    const readOptional11 = yield* readOptional(path.join(codexDir, "auth.json"));
    const codex = O.flatMap(readOptional11, CodexCliAuthJson.decodeOption);
    return A.getSomes([
      signedInAs(
        "claude",
        O.map(claude, (config) => config.oauthAccount.emailAddress)
      ),
      signedInAs("codex", O.flatMap(codex, codexSignedInEmail), O.getOrUndefined(codex)?.tokens.account_id),
    ]);
  }).pipe(Effect.orElseSucceed(A.empty<SignedInLogin>), Effect.withSpan("AccountsUsage.signedIn"));

  return AccountsUsage.of({
    accounts,
    poll,
    snapshots,
    signedIn,
    apiCredits,
    ...(t3Dir === ownT3Dir ? { refreshT3 } : {}),
  });
});

/**
 * Live poller layer. Requires `FileSystem`, `Path`, and `HttpClient`.
 *
 * **Example** (Provide the live poller)
 *
 * ```ts
 * import { AccountsUsage, layerAccountsUsageLive } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () { return yield* AccountsUsage }).pipe(Effect.provide(layerAccountsUsageLive))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerAccountsUsageLive = Layer.effect(AccountsUsage, makeAccountsUsageLive());

// decision: claude-usage-poll-floor
const CLAUDE_POLL_FLOOR = Duration.minutes(5);

const pollFloorOf = (provider: string): O.Option<Duration.Duration> =>
  provider === "claude" ? O.some(CLAUDE_POLL_FLOOR) : O.none();

const readingTimeOf = (usage: AccountUsage): O.Option<DateTime.Utc> =>
  O.orElse(usage.polledAt, () =>
    AccountUsageOutcome.match(usage.outcome, {
      Ok: (ok) => ok.asOf,
      NeedsLogin: O.none<DateTime.Utc>,
      Failed: O.none<DateTime.Utc>,
    })
  );

/**
 * The reading that stands in for a poll of an account whose provider limits
 * how often its usage may be read.
 *
 * **Details**
 *
 * Anthropic's usage endpoint rate-limits each account, and every Claude Code
 * session signed in to that account reads the same endpoint. A Claude account
 * is therefore asked at most once per five minutes: a row polled (or a
 * collector snapshot captured) within that floor is reused, whatever its
 * outcome. Other providers have no floor and are always polled.
 *
 * **Example** (A Codex account is always polled)
 *
 * ```ts
 * import { AccountRef, recentReading } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const account = AccountRef.make({ provider: "codex", label: "work", source: "/auth/codex-work.json" })
 * console.log(O.isNone(recentReading([], account, DateTime.makeUnsafe(0)))) // true
 * ```
 *
 * @param known - The previous report's rows and the collector snapshots.
 * @param account - The account about to be polled.
 * @param now - The poll's instant.
 * @returns The recent row to reuse, or none when the account is due.
 * @category utilities
 * @since 0.0.0
 */
export const recentReading: {
  (account: AccountRef, now: DateTime.Utc): (known: ReadonlyArray<AccountUsage>) => O.Option<AccountUsage>;
  (known: ReadonlyArray<AccountUsage>, account: AccountRef, now: DateTime.Utc): O.Option<AccountUsage>;
} = dual(3, (known: ReadonlyArray<AccountUsage>, account: AccountRef, now: DateTime.Utc): O.Option<AccountUsage> => {
  const isSameAccount = isSameAccountAmong([account, ...A.map(known, accountOf)]);
  return O.flatMap(pollFloorOf(account.provider), (floor) =>
    A.findFirst(
      known,
      (row) =>
        isSameAccount(row.account, account) &&
        O.exists(readingTimeOf(row), (at) => Duration.isLessThan(DateTime.distance(at, now), floor))
    ).pipe(O.map(expireClaudeDetails(now)))
  );
});

/**
 * When a Claude account may next be read, if every Claude reading is recent enough to be reused.
 *
 * **Details**
 *
 * A refresh before then keeps the Claude figures as they are; see {@link recentReading}.
 *
 * **Example** (No Claude account to wait for)
 *
 * ```ts
 * import { AccountsStatusReport, nextClaudePollAt } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const now = DateTime.makeUnsafe(0)
 * console.log(O.isNone(nextClaudePollAt(AccountsStatusReport.make({ generatedAt: now, groups: [] }), now))) // true
 * ```
 *
 * @param report - The report on screen.
 * @param now - The instant to judge from.
 * @returns The first moment a Claude account is due, or none when one already is or there is none.
 * @category utilities
 * @since 0.0.0
 */
export const nextClaudePollAt: {
  (now: DateTime.Utc): (report: AccountsStatusReport) => O.Option<DateTime.Utc>;
  (report: AccountsStatusReport, now: DateTime.Utc): O.Option<DateTime.Utc>;
} = dual(2, (report: AccountsStatusReport, now: DateTime.Utc): O.Option<DateTime.Utc> => {
  const readings = A.getSomes(
    A.map(
      A.filter(usagesIn(report), (usage) => usage.account.provider === "claude"),
      readingTimeOf
    )
  );
  return A.head(A.sort(readings, DateTime.Order)).pipe(
    O.map(DateTime.addDuration(CLAUDE_POLL_FLOOR)),
    O.filter(DateTime.isGreaterThan(now))
  );
});

const newestFirst = Order.mapInput(
  Order.Number,
  (row: AccountUsage) => -O.getOrElse(O.map(observationTime(row), DateTime.toEpochMillis), () => 0)
);
const isTransientFailure = (usage: AccountUsage): boolean =>
  usage.outcome._tag === "Failed" && (usage.outcome.reason ?? "read-failed") === "read-failed";

const filesReadIn = (rows: ReadonlyArray<AccountUsage>): ReadonlyArray<string> =>
  A.flatMap(rows, ({ account }) => [account.source, ...(account.otherSources ?? [])]);

// decision: accounts-ask-t3-to-refresh
const T3_REFRESH_FLOOR = Duration.minutes(5);

const t3DueSince =
  (now: DateTime.Utc) =>
  (usage: AccountUsage): O.Option<DateTime.Utc> =>
    usage.account.origin === "t3"
      ? readingTimeOf(usage).pipe(
          O.map(DateTime.addDuration(T3_REFRESH_FLOOR)),
          O.filter(DateTime.isLessThanOrEqualTo(now))
        )
      : O.none();

const isT3Unread = (usage: AccountUsage): boolean => usage.account.origin === "t3" && isTransientFailure(usage);

const isT3Due = (snapshots: ReadonlyArray<AccountUsage>, asked: O.Option<T3Refresh>, now: DateTime.Utc): boolean => {
  const due = A.getSomes(A.map(snapshots, t3DueSince(now)));
  const isAnyDue = A.isReadonlyArrayNonEmpty(due) || A.some(snapshots, isT3Unread);
  return O.match(
    O.filter(
      O.map(asked, ({ askedAt }) => askedAt),
      DateTime.isLessThanOrEqualTo(now)
    ),
    {
      onNone: () => isAnyDue,
      onSome: (at) =>
        A.some(due, DateTime.isGreaterThan(at)) ||
        (isAnyDue && Duration.isGreaterThanOrEqualTo(DateTime.distance(at, now), T3_REFRESH_FLOOR)),
    }
  );
};

const isLeftOldAt = (at: DateTime.Utc): P.Predicate<AccountUsage> => P.or(flow(t3DueSince(at), O.isSome), isT3Unread);

const filesLeftOld = (snapshots: ReadonlyArray<AccountUsage>, at: DateTime.Utc): ReadonlyArray<string> =>
  A.map(A.filter(snapshots, isLeftOldAt(at)), ({ account }) => account.source);

const keepLeftOld =
  (snapshots: ReadonlyArray<AccountUsage>, now: DateTime.Utc) =>
  ({ leftOld = [], ...asked }: T3Refresh): T3Refresh =>
    T3Refresh.make({ ...asked, leftOld: A.intersection(leftOld, filesLeftOld(snapshots, now)) });

const askT3 = Effect.fn("AccountsUsage.askT3")(function* (
  before: ReadonlyArray<AccountUsage>,
  refresh: Effect.Effect<void, AccountsError>
) {
  const usage = yield* AccountsUsage;
  const askedAt = yield* DateTime.now;
  const refusal = yield* refresh.pipe(
    Effect.as(O.none<string>()),
    Effect.catchTag("AccountsError", ({ message }) => Effect.succeedSome(message))
  );
  const snapshots = O.isSome(refusal)
    ? before
    : yield* usage.snapshots.pipe(
        Effect.repeat({
          schedule: Schedule.spaced("100 millis"),
          times: 10,
          until: A.every(P.not(isLeftOldAt(askedAt))),
        })
      );
  const leftOld = O.liftPredicate(filesLeftOld(snapshots, askedAt), A.isReadonlyArrayNonEmpty);
  const failure = O.orElse(refusal, () => O.as(leftOld, "it answered without a newer reading"));
  return { snapshots, t3Refresh: T3Refresh.makeOption({ askedAt, ...getSomesStruct({ failure, leftOld }) }) };
});

interface PollProgress {
  readonly usages: ReadonlyArray<AccountUsage>;
  readonly waiting: ReadonlyArray<string>;
}

const hasPollFloor = ({ provider }: AccountRef): boolean => O.isSome(pollFloorOf(provider));

const pollDue = Effect.fn("AccountsUsage.pollAll")(function* (
  previous: ReadonlyArray<AccountUsage>,
  asked: O.Option<T3Refresh>,
  onProgress: (progress: PollProgress) => Effect.Effect<void>
) {
  const usage = yield* AccountsUsage;
  const now = yield* DateTime.now;
  const before = yield* usage.snapshots;
  const accounts = yield* usage.accounts;
  const refresh = O.filter(O.fromUndefinedOr(usage.refreshT3), () => isT3Due(before, asked, now));
  const answered = yield* Ref.make(HashMap.empty<string, AccountUsage>());
  const files = yield* Ref.make({ snapshots: before, areFinal: O.isNone(refresh) });

  const tell = Effect.gen(function* () {
    const rows = yield* Ref.get(answered);
    const { snapshots, areFinal } = yield* Ref.get(files);
    const waiting = A.filter(accounts, ({ source }) => !HashMap.has(rows, source));
    const unanswered = A.map(waiting, ({ source }) => source);
    const kept = A.filter(previous, (row) => A.some(filesReadIn([row]), (file) => A.contains(unanswered, file)));
    yield* onProgress({
      usages: [...snapshots, ...HashMap.values(rows), ...kept],
      waiting: [...A.map(waiting, ({ provider }) => provider), ...(areFinal ? [] : [AccountOrigin.Enum.t3])],
    });
  });

  const readAll = (logins: ReadonlyArray<AccountRef>, snapshots: ReadonlyArray<AccountUsage>) => {
    const known = A.sort(A.appendAll(snapshots, previous), newestFirst);
    return Effect.forEach(
      logins,
      Effect.fnUntraced(function* (account) {
        const at = yield* DateTime.now;
        const row = yield* O.match(recentReading(known, account, at), {
          onSome: (recent) => Effect.succeed(AccountUsage.make({ ...recent, account })),
          onNone: () =>
            usage.poll(account).pipe(Effect.map((polled) => AccountUsage.make({ ...polled, polledAt: O.some(at) }))),
        });
        yield* Ref.update(answered, HashMap.set(account.source, row));
        yield* tell;
      }),
      { concurrency: POLL_CONCURRENCY, discard: true }
    );
  };

  yield* tell;
  const [t3] = yield* Effect.all(
    [
      O.match(refresh, {
        onNone: () => Effect.succeed({ snapshots: before, t3Refresh: O.map(asked, keepLeftOld(before, now)) }),
        onSome: (ask) =>
          askT3(before, ask).pipe(
            Effect.tap(({ snapshots }) => Ref.set(files, { snapshots, areFinal: true })),
            Effect.tap(() => tell)
          ),
      }).pipe(Effect.tap(({ snapshots }) => readAll(A.filter(accounts, hasPollFloor), snapshots))),
      readAll(A.filter(accounts, P.not(hasPollFloor)), before),
    ],
    { concurrency: 2 }
  );
  const rows = yield* Ref.get(answered);
  const polled = A.getSomes(A.map(accounts, ({ source }) => HashMap.get(rows, source)));
  return { usages: A.appendAll(t3.snapshots, polled), t3Refresh: t3.t3Refresh };
});

/**
 * Poll every account the proxy holds a login for.
 *
 * **Details**
 *
 * With no previous report there is nothing to reuse, so every account is
 * asked; {@link loadAccountsReport} applies the per-provider poll floor.
 *
 * **Example** (Build the poll effect)
 *
 * ```ts
 * import { pollAccounts } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(pollAccounts)) // true
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const pollAccounts = pollDue([], O.none(), () => Effect.void).pipe(
  Effect.map(({ usages }) => usages),
  Effect.zipWith(DateTime.now, dedupeAccountUsages)
);

const T3_RETENTION = Duration.weeks(1);

const asLastGood = (kept: ReadableUsage, attempt: AccountUsage, previousAt: DateTime.Utc): AccountUsage =>
  AccountUsage.make({
    account: attempt.account,
    polledAt: attempt.polledAt,
    outcome: AccountUsageOutcome.cases.Ok.make({
      ...kept.outcome,
      asOf: O.orElse(observationTime(kept), () => O.some(previousAt)),
    }),
    ...getSomesStruct({
      lastFailure:
        attempt.outcome._tag === "Failed" ? O.some(attempt.outcome.detail) : O.fromUndefinedOr(attempt.lastFailure),
    }),
  });

const areOneAccount = (kept: AccountRef, attempt: AccountRef): boolean =>
  kept.source === attempt.source ||
  (kept.accountId !== undefined && kept.accountId === attempt.accountId) ||
  A.every([kept, attempt], (account) => idOf(account) === undefined);

const isFirstNamedBy = (kept: AccountRef, attempt: AccountRef): boolean =>
  kept.accountId === undefined && attempt.accountId !== undefined && A.contains(filesNaming(attempt), kept.source);

const accountOfReading = (kept: AccountRef, attempt: AccountRef): AccountRef =>
  areOneAccount(kept, attempt) ? attempt : withFilesNamingIt(withLikelyAccountId([attempt])(kept), [kept, attempt]);

const isOlderThan = (usage: AccountUsage, kept: ReadableUsage, previousAt: DateTime.Utc): boolean =>
  isOk(usage) &&
  O.exists(observationTime(usage), DateTime.isLessThan(O.getOrElse(observationTime(kept), () => previousAt)));

const isNamedOnlyByT3 = ({ account, polledAt }: AccountUsage): boolean =>
  account.origin === "t3" || (account.accountId === undefined && O.isNone(polledAt));

const isGoneFromT3 =
  (filesRead: ReadonlyArray<string>, now: DateTime.Utc) =>
  (row: ReadableUsage): boolean =>
    isNamedOnlyByT3(row) &&
    !A.contains(filesRead, row.account.source) &&
    (row.account.origin === "t3" ||
      A.isReadonlyArrayNonEmpty(A.difference(row.account.otherSources ?? [], filesRead))) &&
    O.exists(observationTime(row), (at) => Duration.isLessThan(DateTime.distance(at, now), T3_RETENTION));

/**
 * Keep the last good reading of an account whose newest poll failed.
 *
 * **Details**
 *
 * A failed poll (a timeout, a rate limit, a network blip) would otherwise
 * blank the account's row until the next poll. The previous reading stays
 * instead, stamped with the time it was taken so the row shows its age; a
 * reading that was already old keeps its original stamp. When the newest source
 * fails and an older one answers in its place, the previous reading stays too, as
 * long as it is the newer of the two. Only a `Failed`
 * outcome falls back: a rejected login (`NeedsLogin`) is a definite answer and
 * shows at once, so a revoked login is never advertised as ready. Junie
 * rotation, a rejected refresh grant and an inactive licence are `NeedsLogin`
 * and show at once; Junie timeouts keep the last reading like any provider.
 * A 429/5xx refresh or unknown `active` is `Failed` and keeps the last reading.
 * A sign-in that reports no usage (`unsupported`, `needs-usage-access`) is a
 * definite answer too. An account only T3 Code knows keeps its last good reading
 * until that reading is seven days old at `now`, after its usage file stops
 * yielding a row; by then every window in that reading is over. That holds for a
 * collector's reading too, when a T3 Code file stood behind it and no login of the account
 * was asked. When the file names another account instead, the old account goes at once.
 *
 * The poll is merged first, by the same rule and against the same previous rows, so no
 * reading goes to two rows; see {@link dedupeAccountUsages}. An unreadable row without an
 * account id takes the one its file named before. If it named none, it gets no reading
 * back while several accounts share its email. Of several readings of one account the
 * newest is kept. A row that shows the kept reading of another file also keeps that
 * file's account, so a reading without an id is never recorded as a named account's own.
 * For the same reason a file that names an id for the first time starts with its own reading.
 *
 * **Example** (Nothing to keep)
 *
 * ```ts
 * import { retainLastGood } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * console.log(retainLastGood([], [], DateTime.makeUnsafe(0), DateTime.makeUnsafe(5))) // []
 * ```
 *
 * @param next - The newest poll, merged or not.
 * @param previous - The rows shown before it.
 * @param previousAt - When the previous rows were polled, the stamp for a reading with no time of its own.
 * @param now - The instant to measure a missing account's reading against.
 * @returns The newest poll, with failed or missing rows replaced by their last good reading.
 * @category utilities
 * @since 0.0.0
 */
export const retainLastGood: {
  (
    previous: ReadonlyArray<AccountUsage>,
    previousAt: DateTime.Utc,
    now: DateTime.Utc
  ): (next: ReadonlyArray<AccountUsage>) => ReadonlyArray<AccountUsage>;
  (
    next: ReadonlyArray<AccountUsage>,
    previous: ReadonlyArray<AccountUsage>,
    previousAt: DateTime.Utc,
    now: DateTime.Utc
  ): ReadonlyArray<AccountUsage>;
} = dual(
  4,
  (
    next: ReadonlyArray<AccountUsage>,
    previous: ReadonlyArray<AccountUsage>,
    previousAt: DateTime.Utc,
    now: DateTime.Utc
  ): ReadonlyArray<AccountUsage> => {
    const rows = dedupeAccountUsages(next, now, previous);
    const isSameAccount = isSameAccountAmong(A.map(A.appendAll(rows, previous), accountOf));
    const readings = A.sort(
      A.filter(previous, isOk),
      Order.flip(
        Order.mapInput(DateTime.Order, (kept: ReadableUsage) => O.getOrElse(observationTime(kept), () => previousAt))
      )
    );
    const filesRead = filesReadIn(next);
    const gone = A.filter(
      A.filter(readings, isGoneFromT3(filesRead, now)),
      (kept) =>
        !A.some(
          rows,
          ({ account }) => isSameAccount(kept.account, account) || isLikelySameAccount(kept.account, account)
        )
    );
    return A.appendAll(
      A.map(rows, (usage) =>
        O.match(
          A.findFirst(
            readings,
            (kept) =>
              isSameAccount(usage.account, kept.account) &&
              !isFirstNamedBy(kept.account, usage.account) &&
              (isTransientFailure(usage) || isOlderThan(usage, kept, previousAt))
          ),
          {
            onNone: () => usage,
            onSome: (kept) =>
              asLastGood(
                kept,
                AccountUsage.make({ ...usage, account: accountOfReading(kept.account, usage.account) }),
                previousAt
              ),
          }
        )
      ),
      A.map(gone, (kept) => {
        const account = withFiles(kept.account, A.difference(kept.account.otherSources ?? [], filesRead));
        return asLastGood(kept, AccountUsage.make({ ...kept, account }), previousAt);
      })
    );
  }
);

const canBeReadLive = (usage: AccountUsage): boolean =>
  usage.collectorOnly !== true &&
  (usage.account.origin === "t3" || O.isSome(usage.polledAt)) &&
  (isOk(usage) || isTransientFailure(usage));

const markCollectorOnly = (
  rows: ReadonlyArray<AccountUsage>,
  usages: ReadonlyArray<AccountUsage>
): ReadonlyArray<AccountUsage> => {
  const live = A.map(A.filter(usages, canBeReadLive), accountOf);
  const isSameAccount = isSameAccountAmong(A.appendAll(live, A.map(rows, accountOf)));
  return A.map(rows, (row) => {
    const { collectorOnly: _outdated, ...usage } = row;
    const isLive =
      row.account.origin === "t3" ||
      A.some(live, (account) => isSameAccount(account, row.account) || isLikelySameAccount(account, row.account));
    return AccountUsage.make({ ...usage, ...(isOk(row) && !isLive ? { collectorOnly: true } : {}) });
  });
};

const groupsAfter = (
  previous: O.Option<AccountsStatusReport>,
  { signedIn, usages }: AccountsPoll,
  now: DateTime.Utc
): ReadonlyArray<AccountGroup> => {
  const merged = O.match(previous, {
    onNone: () => dedupeAccountUsages(usages, now),
    onSome: (report) => retainLastGood(usages, usagesIn(report), report.generatedAt, now),
  });
  const rows = markCollectorOnly(A.map(merged, expireClaudeDetails(now)), usages);
  return groupAccounts(rankAccounts(rows, now), signedIn);
};

const byAskedAt = Order.mapInput(DateTime.Order, ({ askedAt }: T3Refresh) => askedAt);

const lastAskOf = (reports: ReadonlyArray<AccountsStatusReport>, now: DateTime.Utc): O.Option<T3Refresh> =>
  pipe(
    A.flatMap(reports, ({ t3Refresh }) => O.toArray(O.fromUndefinedOr(t3Refresh))),
    A.filter(({ askedAt }) => DateTime.isLessThanOrEqualTo(askedAt, now)),
    A.sort(byAskedAt),
    A.last
  );

const readTimeOf = ({ generatedAt, readAt = generatedAt }: AccountsStatusReport): DateTime.Utc => readAt;

/**
 * Make a report again as it would read had `previous` come before it.
 *
 * **Details**
 *
 * The poll itself is merged again, not the rows made from it. Those rows already hold the
 * ids and readings their own predecessor remembered, which can be older than what
 * `previous` knows. A report read back from JSON has no poll, so its rows stand for one.
 *
 * Polls can overlap. When this report began to read its files before `previous` did, it
 * did not come after it, and `previous` comes back unchanged. What only the older poll
 * read is left out, because a file may have changed its account since.
 *
 * **Example** (Make an empty report again)
 *
 * ```ts
 * import { AccountsStatusReport, reportAfter } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const report = AccountsStatusReport.make({ generatedAt: DateTime.makeUnsafe(0), groups: [] })
 * console.log(reportAfter(report, report).groups) // []
 * ```
 *
 * @param report - The report whose poll to merge again.
 * @param previous - The report to keep ids and readings from.
 * @returns The same poll, reported over `previous`, or `previous` when that one read its files later.
 * @category utilities
 * @since 0.0.0
 */
export const reportAfter: {
  (previous: AccountsStatusReport): (report: AccountsStatusReport) => AccountsStatusReport;
  (report: AccountsStatusReport, previous: AccountsStatusReport): AccountsStatusReport;
} = dual(2, (report: AccountsStatusReport, previous: AccountsStatusReport): AccountsStatusReport => {
  if (DateTime.isLessThan(readTimeOf(report), readTimeOf(previous))) return previous;
  const poll = report.poll ?? AccountsPoll.make({ usages: usagesIn(report), signedIn: signedInTo(report) });
  const t3Refresh = lastAskOf([previous, report], report.generatedAt);
  return AccountsStatusReport.make({
    ...report,
    ...getSomesStruct({ t3Refresh }),
    groups: groupsAfter(O.some(previous), poll, report.generatedAt),
  });
});

/**
 * Build the report: poll every account, rank each provider's accounts, and
 * mark the signed-in ones.
 *
 * **Details**
 *
 * `previous` carries the last report's readings so a failed poll keeps the
 * account's last good figures; see {@link retainLastGood}. Its rows also stand
 * in for accounts still inside their provider's poll floor; see
 * {@link recentReading}. Pass the staged headroom snapshot on a fresh start so
 * the floor holds across processes. Merging, retention and ranking all use one
 * instant, read after the poll. A reading that expires during the poll therefore
 * cannot hide a rejected login and then show as unknown itself.
 *
 * When a reading T3 Code took is over five minutes old, T3 Code is asked to read its accounts
 * again first. Claude logins wait for that answer, so an account is not read twice at once; all
 * others are polled at the same time. `onProgress` runs after every answer. Its reports are for
 * display only: they show the previous rows of the logins that have not answered yet.
 *
 * **Example** (Build the report effect)
 *
 * ```ts
 * import { loadAccountsReport } from "@beep/repo-cli/test/Accounts"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * console.log(Effect.isEffect(loadAccountsReport(O.none()))) // true
 * ```
 *
 * @param previous - The report shown before this one, if any.
 * @param onProgress - Called with the report so far each time a login or T3 Code answers.
 * @returns The new report.
 * @category commands
 * @since 0.0.0
 */
export const loadAccountsReport = Effect.fn("AccountsUsage.loadReport")(function* (
  previous: O.Option<AccountsStatusReport>,
  onProgress: (progress: AccountsProgress) => Effect.Effect<void> = () => Effect.void
) {
  const usage = yield* AccountsUsage;
  const readAt = yield* DateTime.now;
  const last = O.getOrUndefined(previous);
  const showProgress = Effect.fnUntraced(function* ({ usages, waiting }: PollProgress) {
    const now = yield* DateTime.now;
    const poll = AccountsPoll.make({ usages, signedIn: last === undefined ? [] : signedInTo(last) });
    const report = AccountsStatusReport.make({
      ...(last ?? { schemaVersion: "accounts-status/v3" }),
      generatedAt: now,
      groups: groupsAfter(previous, poll, now),
    });
    yield* onProgress(AccountsProgress.make({ report, waiting }));
  });
  const [{ usages, t3Refresh }, apiCredits] = yield* Effect.all(
    [
      pollDue(last === undefined ? [] : usagesIn(last), O.fromUndefinedOr(last?.t3Refresh), showProgress),
      usage.apiCredits ?? Effect.succeed([]),
    ],
    { concurrency: 2 }
  );
  const poll = AccountsPoll.make({ usages, signedIn: yield* usage.signedIn });
  const now = yield* DateTime.now;
  return AccountsStatusReport.make({
    schemaVersion: "accounts-status/v3",
    generatedAt: now,
    readAt,
    apiCredits,
    groups: groupsAfter(previous, poll, now),
    ...getSomesStruct({ t3Refresh }),
    poll,
  });
});
