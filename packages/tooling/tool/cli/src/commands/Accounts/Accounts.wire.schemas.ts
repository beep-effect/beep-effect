/**
 * Wire shapes the account poller reads: the local proxy's stored-login files
 * and each provider's plan-limit usage response.
 *
 * **Gotchas**
 *
 * Both usage endpoints are undocumented: the providers' own CLIs call them for
 * their usage views, and either shape can change without notice. A response
 * that stops decoding surfaces as a `Failed` outcome for that account.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Str from "effect/String";
import { AccountLabel, CreditBalance, UsageWindow } from "./Accounts.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/Accounts.wire.schemas");

/**
 * The fields of a proxy stored-login file the poller needs.
 *
 * **Details**
 *
 * The proxy writes no identity for a Kimi login, so `email` is optional; the
 * poller then names the account after the file and reads the identity from
 * the profile endpoint. `base_url` is the Kimi API root the proxy resolved for
 * the login's region.
 *
 * **Example** (Decode a login file)
 *
 * ```ts
 * import { ProxyAuthFileJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(ProxyAuthFileJson.decodeOption("{}"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ProxyAuthFile extends S.Opaque<ProxyAuthFile, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.String,
    email: S.optionalKey(AccountLabel),
    access_token: S.RedactedFromValue(S.String, { label: "access_token" }),
    account_id: S.optionalKey(S.String),
    base_url: S.optionalKey(S.String),
    dca_token: S.RedactedFromValue(S.String, { label: "dca_token" }).pipe(S.optionalKey),
    disabled: S.optionalKey(S.Boolean),
  }).pipe(
    $I.annoteSchema("ProxyAuthFile", { description: "Provider, identity, and access token of one proxy stored login." })
  )
) {}

/**
 * JSON-string codec for {@link ProxyAuthFile}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { ProxyAuthFileJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(ProxyAuthFileJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const ProxyAuthFileJson = JsonStringCodec(ProxyAuthFile);

/**
 * The Antigravity CLI's stored Google login (`antigravity-oauth-token`).
 *
 * **Details**
 *
 * Only the account and whether a refresh token is present are read; the
 * tokens are never sent anywhere. Google serves Antigravity quota only to its
 * own clients, so the login is all the report can show.
 *
 * **Example** (Decode a login without tokens)
 *
 * ```ts
 * import { AntigravityLoginFileJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const login = AntigravityLoginFileJson.decodeOption('{"token":{},"auth_method":"consumer","id_token_email":"me@example.com"}')
 * console.log(O.isSome(login)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AntigravityLoginFile extends S.Opaque<AntigravityLoginFile, { readonly brand: unique symbol }>()(
  S.Struct({
    token: S.Struct({
      refresh_token: S.RedactedFromValue(S.String, { label: "refresh_token" }).pipe(S.optionalKey),
    }),
    auth_method: S.optionalKey(S.String),
    id_token_email: S.optionalKey(AccountLabel),
  }).pipe(
    $I.annoteSchema("AntigravityLoginFile", {
      description: "Account and refresh-token presence of the Antigravity CLI's stored Google login.",
    })
  )
) {}

/**
 * JSON-string codec for {@link AntigravityLoginFile}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { AntigravityLoginFileJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(AntigravityLoginFileJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const AntigravityLoginFileJson = JsonStringCodec(AntigravityLoginFile);

const ClaudeLimit = S.Struct({
  kind: S.String,
  percent: S.Finite,
  resets_at: S.OptionFromNullOr(S.DateTimeUtcFromString),
  scope: S.OptionFromNullOr(
    S.Struct({ model: S.OptionFromNullOr(S.Struct({ display_name: S.OptionFromNullOr(S.String) })) })
  ),
});

const ClaudeLegacyWindow = S.Struct({
  utilization: S.OptionFromNullOr(S.Finite),
  resets_at: S.OptionFromNullOr(S.DateTimeUtcFromString),
});

/**
 * **Details**
 *
 * `limits` is the normalized list; `five_hour` and `seven_day` are the older
 * fields, read only when `limits` is absent. An expired login can answer with
 * an `error` body, so the error is part of the shape.
 *
 * **Example** (Decode an error body)
 *
 * ```ts
 * import { ClaudeUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const body = ClaudeUsageBodyJson.decodeOption('{"error":{"type":"authentication_error","message":"expired"}}')
 * console.log(O.isSome(body)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ClaudeUsageBody extends S.Opaque<ClaudeUsageBody, { readonly brand: unique symbol }>()(
  S.Struct({
    limits: ClaudeLimit.pipe(S.Array, S.optionalKey),
    five_hour: ClaudeLegacyWindow.pipe(S.NullOr, S.optionalKey),
    seven_day: ClaudeLegacyWindow.pipe(S.NullOr, S.optionalKey),
    error: S.optionalKey(S.Struct({ type: S.String, message: S.String })),
  }).pipe(
    $I.annoteSchema("ClaudeUsageBody", {
      description: "Claude plan-limit windows, or the error an expired login returns.",
    })
  )
) {}

/**
 * JSON-string codec for {@link ClaudeUsageBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { ClaudeUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(ClaudeUsageBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const ClaudeUsageBodyJson = JsonStringCodec(ClaudeUsageBody);

const claudeLimitWindow = (limit: typeof ClaudeLimit.Type): O.Option<UsageWindow> => {
  const window = (kind: UsageWindow["kind"], scope: O.Option<string>) =>
    UsageWindow.makeOption({ kind, scope, usedPercent: limit.percent, resetsAt: limit.resets_at });
  if (limit.kind === "session") return window("session", O.none());
  if (limit.kind === "weekly_all") return window("weekly", O.none());
  if (limit.kind === "weekly_scoped") {
    return window(
      "weekly-scoped",
      limit.scope.pipe(
        O.flatMap((scope) => scope.model),
        O.flatMap((model) => model.display_name)
      )
    );
  }
  return O.none();
};

const claudeLegacyWindow = (
  kind: UsageWindow["kind"],
  legacy: typeof ClaudeLegacyWindow.Type | null | undefined
): O.Option<UsageWindow> =>
  O.fromNullishOr(legacy).pipe(
    O.flatMap((window) =>
      O.map(window.utilization, (usedPercent) =>
        UsageWindow.make({ kind, scope: O.none(), usedPercent, resetsAt: window.resets_at })
      )
    )
  );

/**
 * The usage windows in a Claude response.
 *
 * **Example** (Read no windows from an error body)
 *
 * ```ts
 * import { ClaudeUsageBody, claudeUsageWindows } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(claudeUsageWindows(ClaudeUsageBody.make({})).length) // 0
 * ```
 *
 * @param body - The decoded response.
 * @returns Session, weekly, and model-scoped weekly windows, in the provider's order.
 * @category utilities
 * @since 0.0.0
 */
export const claudeUsageWindows = (body: ClaudeUsageBody): ReadonlyArray<UsageWindow> =>
  O.fromNullishOr(body.limits).pipe(
    O.filter(A.isReadonlyArrayNonEmpty),
    O.map((limits) => A.getSomes(A.map(limits, claudeLimitWindow))),
    O.getOrElse(() =>
      A.getSomes([claudeLegacyWindow("session", body.five_hour), claudeLegacyWindow("weekly", body.seven_day)])
    )
  );

const CodexWindow = S.Struct({
  used_percent: S.Finite,
  limit_window_seconds: S.Finite,
  reset_at: S.Finite,
});

/**
 * **Example** (Decode a response without limits)
 *
 * ```ts
 * import { CodexUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(CodexUsageBodyJson.decodeOption('{"plan_type":"pro"}'))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CodexUsageBody extends S.Opaque<CodexUsageBody, { readonly brand: unique symbol }>()(
  S.Struct({
    plan_type: S.String.pipe(S.NullOr, S.optionalKey),
    rate_limit: S.Struct({
      primary_window: CodexWindow.pipe(S.NullOr, S.optionalKey),
      secondary_window: CodexWindow.pipe(S.NullOr, S.optionalKey),
    }).pipe(S.NullOr, S.optionalKey),
    credits: S.Struct({
      has_credits: S.Boolean.pipe(S.NullOr, S.optionalKey),
      balance: S.FiniteFromString.pipe(S.NullOr, S.optionalKey),
    }).pipe(S.NullOr, S.optionalKey),
    rate_limit_reset_credits: S.Struct({ available_count: S.Finite }).pipe(S.NullOr, S.optionalKey),
  }).pipe($I.annoteSchema("CodexUsageBody", { description: "Codex plan type and its rate-limit windows." }))
) {}

/**
 * JSON-string codec for {@link CodexUsageBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { CodexUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(CodexUsageBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const CodexUsageBodyJson = JsonStringCodec(CodexUsageBody);

const SESSION_WINDOW_MAX_SECONDS = 86_400;

const codexWindow = (wire: typeof CodexWindow.Type | null | undefined): O.Option<UsageWindow> =>
  O.map(O.fromNullishOr(wire), (window) =>
    UsageWindow.make({
      kind: window.limit_window_seconds <= SESSION_WINDOW_MAX_SECONDS ? "session" : "weekly",
      scope: O.none(),
      usedPercent: window.used_percent,
      resetsAt: O.some(DateTime.makeUnsafe(window.reset_at * 1000)),
    })
  );

/**
 * The usage windows in a Codex response.
 *
 * **Details**
 *
 * Codex puts a window of any length in either slot (a Pro plan reports its weekly window as
 * `primary_window`), so a window of up to one day is a session and a longer one is weekly.
 *
 * **Example** (Read no windows without limits)
 *
 * ```ts
 * import { CodexUsageBody, codexUsageWindows } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(codexUsageWindows(CodexUsageBody.make({})).length) // 0
 * ```
 *
 * @param body - The decoded response.
 * @returns The windows present, each classified by its duration.
 * @category utilities
 * @since 0.0.0
 */
export const codexUsageWindows = (body: CodexUsageBody): ReadonlyArray<UsageWindow> =>
  O.fromNullishOr(body.rate_limit).pipe(
    O.map((limit) => A.getSomes([codexWindow(limit.primary_window), codexWindow(limit.secondary_window)])),
    O.getOrElse(A.empty<UsageWindow>)
  );

const ClaudeDollarPool = S.Struct({
  limit_dollars: S.Finite,
  remaining_dollars: S.Finite,
  resets_at: S.OptionFromNullOr(S.DateTimeUtcFromString),
});

const decodeClaudeDollarPool = S.decodeUnknownOption(ClaudeDollarPool);
const UnknownRecordJson = JsonStringCodec(S.Record(S.String, S.Unknown));

const claudePoolLabel = (key: string): string => (key === "iguana_necktie" ? "cloud session credits" : key);

/**
 * The dollar credit pools in a Claude usage response.
 *
 * **Details**
 *
 * Claude names its dollar pools with rotating code names, so every top-level entry shaped like
 * a pool is read; only the names known today get a plain label.
 *
 * **Example** (Read a pool)
 *
 * ```ts
 * import { claudeCreditBalances } from "@beep/repo-cli/test/Accounts"
 *
 * const pools = claudeCreditBalances('{"iguana_necktie":{"limit_dollars":250,"remaining_dollars":246.5,"resets_at":null}}')
 * console.log(pools.map((pool) => pool.label)) // ["cloud session credits"]
 * ```
 *
 * @param body - The raw response text.
 * @returns One balance per dollar pool, in the provider's order.
 * @category utilities
 * @since 0.0.0
 */
export const claudeCreditBalances = (body: string): ReadonlyArray<CreditBalance> =>
  UnknownRecordJson.decodeOption(body).pipe(
    O.map((record) =>
      A.getSomes(
        A.map(R.toEntries(record), ([key, value]) =>
          O.map(decodeClaudeDollarPool(value), (pool) =>
            CreditBalance.make({
              label: claudePoolLabel(key),
              unit: "usd",
              remaining: pool.remaining_dollars,
              limit: O.some(pool.limit_dollars),
              expiresAt: pool.resets_at,
            })
          )
        )
      )
    ),
    O.getOrElse(A.empty<CreditBalance>)
  );

/**
 * The credit balance in a Codex response, when the account holds credits.
 *
 * **Example** (Read no balance)
 *
 * ```ts
 * import { CodexUsageBody, codexCreditBalances } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(codexCreditBalances(CodexUsageBody.make({})).length) // 0
 * ```
 *
 * @param body - The decoded response.
 * @returns The balance as a one-element list, or nothing.
 * @category utilities
 * @since 0.0.0
 */
export const codexCreditBalances = (body: CodexUsageBody): ReadonlyArray<CreditBalance> =>
  O.fromNullishOr(body.credits).pipe(
    O.filter((credits) => credits.has_credits === true),
    O.flatMap((credits) => O.fromNullishOr(credits.balance)),
    O.map((remaining) =>
      CreditBalance.make({ label: "credits", unit: "credits", remaining, limit: O.none(), expiresAt: O.none() })
    ),
    O.toArray
  );

/**
 * The number of unused limit-reset grants in a Codex response.
 *
 * **Example** (Read no grants)
 *
 * ```ts
 * import { CodexUsageBody, codexLimitResets } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(codexLimitResets(CodexUsageBody.make({})))) // true
 * ```
 *
 * @param body - The decoded response.
 * @returns The count, when the provider reports one.
 * @category utilities
 * @since 0.0.0
 */
export const codexLimitResets = (body: CodexUsageBody): O.Option<number> =>
  O.map(O.fromNullishOr(body.rate_limit_reset_credits), (grants) => grants.available_count);

const MuseWindow = S.Struct({ used_percent: S.Finite, resets_at: S.Finite });

/**
 * Meta's Muse Code key response: the subscription tier and, while a session
 * window is active, the plan-limit usage.
 *
 * **Gotchas**
 *
 * Meta omits `subs_usage` while the five-hour window is idle, so an idle
 * account reads as having no windows.
 *
 * **Example** (Decode an idle response)
 *
 * ```ts
 * import { MuseKeyBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(MuseKeyBodyJson.decodeOption('{"subs_tier_name":"Muse Code Everyday Usage"}'))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MuseKeyBody extends S.Opaque<MuseKeyBody, { readonly brand: unique symbol }>()(
  S.Struct({
    subs_tier_name: S.String.pipe(S.NullOr, S.optionalKey),
    subs_usage: S.Struct({
      window: MuseWindow.pipe(S.NullOr, S.optionalKey),
      weekly: MuseWindow.pipe(S.NullOr, S.optionalKey),
    }).pipe(S.NullOr, S.optionalKey),
  }).pipe($I.annoteSchema("MuseKeyBody", { description: "Muse Code subscription tier and its plan-limit usage." }))
) {}

/**
 * JSON-string codec for {@link MuseKeyBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { MuseKeyBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(MuseKeyBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const MuseKeyBodyJson = JsonStringCodec(MuseKeyBody);

const museWindow = (
  kind: UsageWindow["kind"],
  wire: typeof MuseWindow.Type | null | undefined
): O.Option<UsageWindow> =>
  O.map(O.fromNullishOr(wire), (window) =>
    UsageWindow.make({
      kind,
      scope: O.none(),
      usedPercent: window.used_percent,
      resetsAt: O.some(DateTime.makeUnsafe(window.resets_at * 1000)),
    })
  );

/**
 * The usage windows in a Muse Code key response.
 *
 * **Example** (Read no windows while idle)
 *
 * ```ts
 * import { MuseKeyBody, museUsageWindows } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(museUsageWindows(MuseKeyBody.make({})).length) // 0
 * ```
 *
 * @param body - The decoded response.
 * @returns The session and weekly windows, when Meta reports them.
 * @category utilities
 * @since 0.0.0
 */
export const museUsageWindows = (body: MuseKeyBody): ReadonlyArray<UsageWindow> =>
  O.fromNullishOr(body.subs_usage).pipe(
    O.map((usage) => A.getSomes([museWindow("session", usage.window), museWindow("weekly", usage.weekly)])),
    O.getOrElse(A.empty<UsageWindow>)
  );

const KimiRatio = S.Union([S.Finite, S.String.pipe(S.decodeTo(S.Finite, SchemaTransformation.numberFromString))]);

const KimiQuotaEntry = S.Struct({
  used_ratio: KimiRatio,
  reset_time: S.String.pipe(S.NullOr, S.optionalKey),
});

const KimiMoney = S.Struct({
  priceInCents: KimiRatio.pipe(S.NullOr, S.optionalKey),
  currency: S.String.pipe(S.NullOr, S.optionalKey),
});

const KimiBoosterBalance = S.Struct({
  type: S.String.pipe(S.NullOr, S.optionalKey),
  amount: KimiRatio.pipe(S.NullOr, S.optionalKey),
  amountLeft: KimiRatio.pipe(S.NullOr, S.optionalKey),
});

const KimiBoosterWallet = S.Struct({
  balance: KimiBoosterBalance.pipe(S.NullOr, S.optionalKey),
  monthlyChargeLimit: KimiMoney.pipe(S.NullOr, S.optionalKey),
  monthlyUsed: KimiMoney.pipe(S.NullOr, S.optionalKey),
});

/**
 * Kimi Code's usages response: each plan limit as the fraction used and when
 * it resets, plus the Extra Usage wallet once one is enabled.
 *
 * **Gotchas**
 *
 * The five-hour and monthly limits apply to every member; the seven-day limit
 * exists only on legacy plans, so a new plan reports no `limit_7d`. The
 * wallet's amounts are fixed-point with eight decimals of the currency unit
 * (a million wire units to one cent), as the CLI's own parser reads them.
 *
 * **Example** (Decode a quiet account)
 *
 * ```ts
 * import { KimiUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(KimiUsageBodyJson.decodeOption('{"usages":{"limit_5h":{"used_ratio":0.01}}}'))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class KimiUsageBody extends S.Opaque<KimiUsageBody, { readonly brand: unique symbol }>()(
  S.Struct({
    usages: S.Struct({
      limit_5h: KimiQuotaEntry.pipe(S.NullOr, S.optionalKey),
      limit_7d: KimiQuotaEntry.pipe(S.NullOr, S.optionalKey),
      limit_month_total: KimiQuotaEntry.pipe(S.NullOr, S.optionalKey),
      limit_month_code: KimiQuotaEntry.pipe(S.NullOr, S.optionalKey),
    }).pipe(S.NullOr, S.optionalKey),
    boosterWallet: KimiBoosterWallet.pipe(S.NullOr, S.optionalKey),
  }).pipe($I.annoteSchema("KimiUsageBody", { description: "Kimi Code plan limits and the Extra Usage wallet." }))
) {}

/**
 * JSON-string codec for {@link KimiUsageBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { KimiUsageBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(KimiUsageBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const KimiUsageBodyJson = JsonStringCodec(KimiUsageBody);

const kimiResetsAt = (entry: typeof KimiQuotaEntry.Type): O.Option<DateTime.Utc> =>
  pipe(O.fromNullishOr(entry.reset_time), O.filter(Str.isNonEmpty), O.flatMap(DateTime.make));

const kimiWindow = (
  kind: UsageWindow["kind"],
  scope: O.Option<string>,
  wire: typeof KimiQuotaEntry.Type | null | undefined
): O.Option<UsageWindow> =>
  O.map(O.fromNullishOr(wire), (entry) =>
    UsageWindow.make({ kind, scope, usedPercent: entry.used_ratio * 100, resetsAt: kimiResetsAt(entry) })
  );

/**
 * The usage windows in a Kimi Code usages response: the five-hour window as
 * the session, the legacy seven-day limit as the week, the monthly total as
 * the billing cycle, and the monthly coding limit as a cycle scoped to coding.
 *
 * **Example** (Read a new-plan account)
 *
 * ```ts
 * import { KimiUsageBody, kimiUsageWindows } from "@beep/repo-cli/test/Accounts"
 *
 * const body = KimiUsageBody.make({ usages: { limit_5h: { used_ratio: 0.25 }, limit_month_total: { used_ratio: 0.1 } } })
 * console.log(kimiUsageWindows(body).map((window) => window.kind)) // ["session", "cycle"]
 * ```
 *
 * @param body - The decoded response.
 * @returns The windows Kimi reports, in session, weekly, cycle order.
 * @category utilities
 * @since 0.0.0
 */
export const kimiUsageWindows = (body: KimiUsageBody): ReadonlyArray<UsageWindow> =>
  O.fromNullishOr(body.usages).pipe(
    O.map((usages) =>
      A.getSomes([
        kimiWindow("session", O.none(), usages.limit_5h),
        kimiWindow("weekly", O.none(), usages.limit_7d),
        kimiWindow("cycle", O.none(), usages.limit_month_total),
        kimiWindow("cycle-scoped", O.some("coding"), usages.limit_month_code),
      ])
    ),
    O.getOrElse(A.empty<UsageWindow>)
  );

const KIMI_UNITS_PER_CURRENCY_UNIT = 100_000_000;

const kimiCurrency = (wallet: typeof KimiBoosterWallet.Type): O.Option<string> =>
  pipe(
    A.getSomes([O.fromNullishOr(wallet.monthlyChargeLimit), O.fromNullishOr(wallet.monthlyUsed)]),
    A.findFirst((money) => O.exists(O.fromNullishOr(money.currency), Str.isNonEmpty)),
    O.flatMap((money) => O.fromNullishOr(money.currency))
  );

/**
 * The Extra Usage balance in a Kimi Code usages response, when the member has
 * topped one up.
 *
 * **Example** (No wallet yet)
 *
 * ```ts
 * import { KimiUsageBody, kimiCreditBalances } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(kimiCreditBalances(KimiUsageBody.make({})).length) // 0
 * ```
 *
 * @param body - The decoded response.
 * @returns One balance for the wallet, in dollars when it is kept in USD and in
 * the wallet's own currency units otherwise.
 * @category utilities
 * @since 0.0.0
 */
export const kimiCreditBalances = (body: KimiUsageBody): ReadonlyArray<CreditBalance> =>
  pipe(
    O.fromNullishOr(body.boosterWallet),
    O.flatMap((wallet) =>
      pipe(
        O.fromNullishOr(wallet.balance),
        O.filter((balance) => balance.type === "BOOSTER"),
        O.flatMap((balance) =>
          O.map(O.fromNullishOr(balance.amount), (amount) => {
            const currency = O.getOrElse(kimiCurrency(wallet), () => "USD");
            return CreditBalance.make({
              label: currency === "USD" ? "extra usage" : `extra usage (${currency})`,
              unit: currency === "USD" ? "usd" : "credits",
              remaining: O.getOrElse(O.fromNullishOr(balance.amountLeft), () => 0) / KIMI_UNITS_PER_CURRENCY_UNIT,
              limit: O.some(amount / KIMI_UNITS_PER_CURRENCY_UNIT),
              expiresAt: O.none(),
            });
          })
        )
      )
    ),
    O.toArray
  );

const KimiProfileEmail = S.String.pipe(
  S.NullOr,
  S.decodeTo(
    S.Option(AccountLabel),
    SchemaTransformation.transform({
      decode: (input: string | null) => O.filter(O.fromNullishOr(input), S.is(AccountLabel)),
      encode: O.getOrNull,
    })
  )
);

/**
 * The Kimi Code profile response: who the login belongs to and the membership
 * tier it holds.
 *
 * **Details**
 *
 * `email` decodes to `None` when Kimi reports one outside the account-label
 * format, so the nickname and tier still read.
 *
 * **Example** (Decode a profile)
 *
 * ```ts
 * import { KimiProfileBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isSome(KimiProfileBodyJson.decodeOption('{"user_id":"u_1","user_level_name":"Pro"}'))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class KimiProfileBody extends S.Opaque<KimiProfileBody, { readonly brand: unique symbol }>()(
  S.Struct({
    email: KimiProfileEmail.pipe(S.optionalKey),
    nickname: S.String.pipe(S.NullOr, S.optionalKey),
    user_level_name: S.String.pipe(S.NullOr, S.optionalKey),
  }).pipe($I.annoteSchema("KimiProfileBody", { description: "Kimi Code login identity and membership tier." }))
) {}

/**
 * JSON-string codec for {@link KimiProfileBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { KimiProfileBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(KimiProfileBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const KimiProfileBodyJson = JsonStringCodec(KimiProfileBody);

/**
 * The identity a Kimi profile names: the email, else the nickname.
 *
 * **Example** (Prefer the email)
 *
 * ```ts
 * import { KimiProfileBody, kimiProfileIdentity } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrNull(kimiProfileIdentity(KimiProfileBody.make({ email: O.some("me@example.com"), nickname: "me" })))) // "me@example.com"
 * ```
 *
 * @param body - The decoded profile.
 * @returns The email, else the non-empty nickname, when the profile carries one.
 * @category utilities
 * @since 0.0.0
 */
export const kimiProfileIdentity = (body: KimiProfileBody): O.Option<string> =>
  O.orElse(O.flatten(O.fromNullishOr(body.email)), () => O.filter(O.fromNullishOr(body.nickname), Str.isNonEmpty));

const ProtoField = S.Struct({
  number: S.Finite,
  wireType: S.Finite,
  varint: S.Finite,
  bytes: S.Uint8Array,
}).pipe(
  $I.annoteSchema("ProtoField", {
    description: "One protobuf field; wire type 0 is a varint, 1 fixed 64-bit, 2 length-delimited, 5 fixed 32-bit.",
  })
);
type ProtoField = typeof ProtoField.Type;

const NO_BYTES = new Uint8Array(0);

const readVarintPast31Bits = (bytes: Uint8Array, start: number): O.Option<readonly [value: number, next: number]> => {
  let value = 0;
  let scale = 1;
  for (let index = start; index < bytes.length && index < start + 10; index += 1) {
    const byte = bytes[index] ?? 0;
    value += (byte % 128) * scale;
    if (byte < 128) return O.some([value, index + 1]);
    scale *= 128;
  }
  return O.none();
};

type ProtoRead = readonly [field: ProtoField, next: number];

const sliceProtoField = (
  bytes: Uint8Array,
  number: number,
  wireType: number,
  from: number,
  end: number
): O.Option<ProtoRead> =>
  end > bytes.length
    ? O.none()
    : O.some<ProtoRead>([{ number, wireType, varint: 0, bytes: bytes.subarray(from, end) }, end]);

const fixedProtoWidth = (wireType: number): O.Option<number> =>
  wireType === 5 ? O.some(4) : wireType === 1 ? O.some(8) : O.none();

const readProtoValue = (bytes: Uint8Array, number: number, wireType: number, start: number): O.Option<ProtoRead> => {
  if (wireType === 0) {
    return O.map(
      readVarintPast31Bits(bytes, start),
      ([varint, next]): ProtoRead => [{ number, wireType, varint, bytes: NO_BYTES }, next]
    );
  }
  if (wireType === 2) {
    return O.flatMap(readVarintPast31Bits(bytes, start), ([length, from]) =>
      sliceProtoField(bytes, number, wireType, from, from + length)
    );
  }
  return O.flatMap(fixedProtoWidth(wireType), (width) =>
    sliceProtoField(bytes, number, wireType, start, start + width)
  );
};

const readProtoField = (bytes: Uint8Array, offset: number): O.Option<ProtoRead> =>
  O.flatMap(readVarintPast31Bits(bytes, offset), ([key, afterTag]) =>
    readProtoValue(bytes, Math.floor(key / 8), key % 8, afterTag)
  );

const protoFieldsUntilMalformed = (bytes: Uint8Array): ReadonlyArray<ProtoField> => {
  let fields = A.empty<ProtoField>();
  let offset = 0;
  while (offset < bytes.length) {
    const read = readProtoField(bytes, offset);
    if (O.isNone(read)) return fields;
    fields = A.append(fields, read.value[0]);
    offset = read.value[1];
  }
  return fields;
};

const protoField = (fields: ReadonlyArray<ProtoField>, number: number, wireType: number): O.Option<ProtoField> =>
  A.findFirst(fields, (field) => field.number === number && field.wireType === wireType);

const float32 = (bytes: Uint8Array): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat32(0, true);

const GRPC_WEB_MESSAGE_FLAG = 0;
const FRAME_HEADER_BYTES = 5;
const grpcWebFirstMessage = (bytes: Uint8Array): O.Option<Uint8Array> => {
  if (bytes.length < FRAME_HEADER_BYTES || bytes[0] !== GRPC_WEB_MESSAGE_FLAG) return O.none();
  const bigEndianLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1, false);
  const end = FRAME_HEADER_BYTES + bigEndianLength;
  return bytes.length >= end ? O.some(bytes.subarray(FRAME_HEADER_BYTES, end)) : O.none();
};

/**
 * The weekly pool window in a Grok Build billing reply.
 *
 * **Details**
 *
 * The reply is a gRPC-web framed protobuf message with no published schema.
 * The fields read here were observed on 2026-10-06: message field 1 holds the
 * credits config, whose field 1 is the used percent as a 32-bit float (absent
 * means 0) and whose field 5 is the billing period end as a timestamp.
 *
 * **Example** (Reject a body that is not a gRPC-web frame)
 *
 * ```ts
 * import { grokUsageWindows } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(grokUsageWindows(new Uint8Array([1, 2, 3])))) // true
 * ```
 *
 * @param body - The raw response bytes.
 * @returns The weekly window, or nothing when the reply cannot be read.
 * @category utilities
 * @since 0.0.0
 */
export const grokUsageWindows = (body: Uint8Array): O.Option<ReadonlyArray<UsageWindow>> =>
  grpcWebFirstMessage(body).pipe(
    O.flatMap((message) => protoField(protoFieldsUntilMalformed(message), 1, 2)),
    O.map((config) => protoFieldsUntilMalformed(config.bytes)),
    O.map((fields) => [
      UsageWindow.make({
        kind: "weekly",
        scope: O.none(),
        usedPercent: O.match(protoField(fields, 1, 5), { onNone: () => 0, onSome: (field) => float32(field.bytes) }),
        resetsAt: protoField(fields, 5, 2).pipe(
          O.flatMap((end) => protoField(protoFieldsUntilMalformed(end.bytes), 1, 0)),
          O.map((seconds) => DateTime.makeUnsafe(seconds.varint * 1000))
        ),
      }),
    ])
  );

/**
 * The part of the Claude CLI's config file that names the signed-in account.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { ClaudeCliConfigJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(ClaudeCliConfigJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ClaudeCliConfig extends S.Opaque<ClaudeCliConfig, { readonly brand: unique symbol }>()(
  S.Struct({ oauthAccount: S.Struct({ emailAddress: AccountLabel }) }).pipe(
    $I.annoteSchema("ClaudeCliConfig", { description: "The account the Claude CLI is signed in to." })
  )
) {}

/**
 * JSON-string codec for {@link ClaudeCliConfig}.
 *
 * **Example** (Read the signed-in email)
 *
 * ```ts
 * import { ClaudeCliConfigJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const config = ClaudeCliConfigJson.decodeOption('{"oauthAccount":{"emailAddress":"me@example.com"}}')
 * console.log(O.map(config, (value) => value.oauthAccount.emailAddress)) // Option.some("me@example.com")
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const ClaudeCliConfigJson = JsonStringCodec(ClaudeCliConfig);

/**
 * The part of the Codex CLI's login file that names the signed-in account.
 *
 * **Details**
 *
 * Only the account id and the ID token are decoded, and only the token's claims
 * are read: the email sits in its payload segment. The other tokens in the file
 * are never decoded.
 *
 * **Example** (Reject a file without tokens)
 *
 * ```ts
 * import { CodexCliAuthJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(CodexCliAuthJson.decodeOption("{}"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CodexCliAuth extends S.Opaque<CodexCliAuth, { readonly brand: unique symbol }>()(
  S.Struct({
    tokens: S.Struct({
      account_id: S.String.pipe(S.NullOr, S.optionalKey),
      id_token: S.RedactedFromValue(S.String, { label: "id_token" }),
    }),
  }).pipe(
    $I.annoteSchema("CodexCliAuth", {
      description: "The ID token and account id of the account the Codex CLI is signed in to.",
    })
  )
) {}

/**
 * JSON-string codec for {@link CodexCliAuth}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { CodexCliAuthJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(CodexCliAuthJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const CodexCliAuthJson = JsonStringCodec(CodexCliAuth);

const IdTokenClaimsJson = JsonStringCodec(S.Struct({ email: AccountLabel }));

/**
 * Decode the payload segment of a compact JWT to its JSON text.
 *
 * **Details**
 *
 * Takes the second dot-separated segment and decodes it as unpadded
 * base64url. The signature is not verified; callers only read claims they
 * already trust the token's issuer for.
 *
 * **Example** (Read an empty payload)
 *
 * ```ts
 * import { jwtPayloadText } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrNull(jwtPayloadText("a.e30.c"))) // "{}"
 * console.log(O.isNone(jwtPayloadText("no-dots"))) // true
 * ```
 *
 * @param token - A compact JWT.
 * @returns The payload JSON text, when the token has a decodable payload segment.
 * @category utilities
 * @since 0.0.0
 */
export const jwtPayloadText: (token: string) => O.Option<string> = flow(
  Str.split("."),
  A.get(1),
  O.flatMap(flow(Base64Url.decodeString, Result.getSuccess))
);

/**
 * Read the email claim of the Codex CLI's ID token.
 *
 * **Example** (Read a token without an email)
 *
 * ```ts
 * import { CodexCliAuth, codexSignedInEmail } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 * import * as Redacted from "effect/Redacted"
 *
 * const auth = CodexCliAuth.make({ tokens: { id_token: Redacted.make("a.e30.c", { label: "id_token" }) } })
 * console.log(O.isNone(codexSignedInEmail(auth))) // true
 * ```
 *
 * @param auth - The decoded Codex login file.
 * @returns The signed-in email, when the token carries one.
 * @category utilities
 * @since 0.0.0
 */
export const codexSignedInEmail = (auth: CodexCliAuth): O.Option<AccountLabel> =>
  pipe(
    Redacted.value(auth.tokens.id_token),
    jwtPayloadText,
    O.flatMap(IdTokenClaimsJson.decodeOption),
    O.map((claims) => claims.email)
  );

/**
 * **Example** (Reject incomplete input)
 *
 * ```ts
 * import { JunieStoredCredentialJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieStoredCredentialJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieStoredCredential extends S.Opaque<JunieStoredCredential, { readonly brand: unique symbol }>()(
  S.Struct({
    jbAccount: S.Struct({
      access_token: S.RedactedFromValue(S.NonEmptyString),
      refresh_token: S.RedactedFromValue(S.NonEmptyString),
      expires_in: S.Finite,
      email: S.OptionFromOptionalKey(S.NonEmptyString),
      name: S.OptionFromOptionalKey(S.NonEmptyString),
      id_token: S.NonEmptyString.pipe(S.RedactedFromValue, S.OptionFromOptionalKey),
    }),
  }).pipe(
    $I.annoteSchema("JunieStoredCredential", {
      description: "JetBrains account credentials read from Junie secure storage.",
    })
  )
) {}

/**
 * JSON-string codec for {@link JunieStoredCredential}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { JunieStoredCredentialJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieStoredCredentialJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieStoredCredentialJson = JsonStringCodec(JunieStoredCredential);

/**
 * **Example** (Reject incomplete input)
 *
 * ```ts
 * import { JunieRefreshBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieRefreshBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieRefreshBody extends S.Opaque<JunieRefreshBody, { readonly brand: unique symbol }>()(
  S.Struct({
    access_token: S.RedactedFromValue(S.NonEmptyString),
    refresh_token: S.NonEmptyString.pipe(S.RedactedFromValue, S.OptionFromOptionalKey),
    expires_in: S.Finite,
    id_token: S.NonEmptyString.pipe(S.RedactedFromValue, S.OptionFromOptionalKey),
  }).pipe($I.annoteSchema("JunieRefreshBody", { description: "An in-memory JetBrains OAuth refresh response." }))
) {}

/**
 * JSON-string codec for {@link JunieRefreshBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { JunieRefreshBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieRefreshBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieRefreshBodyJson = JsonStringCodec(JunieRefreshBody);

/**
 * **Example** (Reject incomplete input)
 *
 * ```ts
 * import { JunieAuthTestBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieAuthTestBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieAuthTestBody extends S.Opaque<JunieAuthTestBody, { readonly brand: unique symbol }>()(
  S.Struct({
    active: S.OptionFromNullOr(S.Boolean).pipe(S.withDecodingDefaultKey(Effect.succeed(null))),
    authType: S.OptionFromNullOr(S.String).pipe(S.withDecodingDefaultKey(Effect.succeed(null))),
    balanceLeft: S.OptionFromNullOr(S.Finite).pipe(S.withDecodingDefaultKey(Effect.succeed(null))),
    balanceUnit: S.OptionFromNullOr(S.String).pipe(S.withDecodingDefaultKey(Effect.succeed(null))),
    licenseType: S.OptionFromNullOr(S.String).pipe(S.withDecodingDefaultKey(Effect.succeed(null))),
    meta: S.Record(S.String, S.Unknown).pipe(S.OptionFromNullOr, S.withDecodingDefaultKey(Effect.succeed(null))),
  }).pipe(
    $I.annoteSchema("JunieAuthTestBody", {
      description: "The direct Junie balance response; absent fields do not imply zero.",
    })
  )
) {}

/**
 * JSON-string codec for {@link JunieAuthTestBody}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { JunieAuthTestBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieAuthTestBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieAuthTestBodyJson = JsonStringCodec(JunieAuthTestBody);

const JunieDecimalString = S.String.check(S.isPattern(/^-?\d+(\.\d+)?$/)).pipe(
  S.decodeTo(S.Finite, SchemaTransformation.numberFromString),
  $I.annoteSchema("JunieDecimalString", {
    description: 'A plain decimal; Number() alone would also read "", whitespace and hex.',
  })
);
const JunieAmount = S.Struct({ amount: S.Union([S.Finite, JunieDecimalString]) });
const JunieQuotaPool = S.Struct({
  current: JunieAmount.pipe(S.OptionFromOptionalKey),
  maximum: JunieAmount.pipe(S.OptionFromOptionalKey),
  available: JunieAmount.pipe(S.OptionFromOptionalKey),
});

/**
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieAccessOptionsBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieAccessOptionsBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieAccessOptionsBody extends S.Opaque<JunieAccessOptionsBody, { readonly brand: unique symbol }>()(
  S.Struct({
    aiAccessOptions: S.Array(
      S.Struct({
        type: S.String,
        aiAccessEnabled: S.Boolean,
        code: S.String.pipe(S.OptionFromOptionalKey),
        licenseId: S.NonEmptyString.pipe(S.RedactedFromValue),
        validThrough: S.String.pipe(S.OptionFromOptionalKey),
      })
    ),
  }).pipe(
    $I.annoteSchema("JunieAccessOptionsBody", {
      description: "Enabled JetBrains license options; identifiers remain redacted.",
    })
  )
) {}

/**
 * JSON codec for {@link JunieAccessOptionsBody}.
 *
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieAccessOptionsBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieAccessOptionsBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieAccessOptionsBodyJson = JsonStringCodec(JunieAccessOptionsBody);

/**
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieExchangeBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieExchangeBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieExchangeBody extends S.Opaque<JunieExchangeBody, { readonly brand: unique symbol }>()(
  S.Struct({ token: S.NonEmptyString.pipe(S.RedactedFromValue) }).pipe(
    $I.annoteSchema("JunieExchangeBody", { description: "The in-memory Grazie exchange token." })
  )
) {}

/**
 * JSON codec for {@link JunieExchangeBody}.
 *
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieExchangeBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieExchangeBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieExchangeBodyJson = JsonStringCodec(JunieExchangeBody);

/**
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieQuotaBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieQuotaBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieQuotaBody extends S.Opaque<JunieQuotaBody, { readonly brand: unique symbol }>()(
  S.Struct({
    current: S.Struct({
      current: JunieAmount.pipe(S.OptionFromOptionalKey),
      maximum: JunieAmount.pipe(S.OptionFromOptionalKey),
      until: S.Finite.pipe(S.OptionFromOptionalKey),
      tariffQuota: JunieQuotaPool.pipe(S.OptionFromOptionalKey),
      topUpQuota: JunieQuotaPool.pipe(S.OptionFromOptionalKey),
    }),
  }).pipe(
    $I.annoteSchema("JunieQuotaBody", { description: "Tariff and top-up quota amounts in JetBrains wire units." })
  )
) {}

/**
 * JSON codec for {@link JunieQuotaBody}.
 *
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieQuotaBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieQuotaBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieQuotaBodyJson = JsonStringCodec(JunieQuotaBody);

/**
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieRefillBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieRefillBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JunieRefillBody extends S.Opaque<JunieRefillBody, { readonly brand: unique symbol }>()(
  S.Struct({
    current: S.Struct({
      tariff: S.Struct({ amount: JunieAmount, period: S.Struct({ millis: S.Finite }) }).pipe(S.OptionFromOptionalKey),
      next: S.Finite.pipe(S.OptionFromOptionalKey),
      last: S.Finite.pipe(S.OptionFromOptionalKey),
    }),
  }).pipe(
    $I.annoteSchema("JunieRefillBody", {
      description: "Cycle refill metadata; next is an epoch millisecond timestamp.",
    })
  )
) {}

/**
 * JSON codec for {@link JunieRefillBody}.
 *
 * **Example** (Reject malformed JSON)
 *
 * ```ts
 * import { JunieRefillBodyJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(JunieRefillBodyJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const JunieRefillBodyJson = JsonStringCodec(JunieRefillBody);
