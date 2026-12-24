/**
 * Subscription accounts and their plan-limit usage: which login has quota
 * left, and which one to spend first.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { AccountHeadroomSpec } from "@beep/palantiri/AccountHeadroom";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as Struct from "effect/Struct";
import { accountPlan } from "./AccountsPlan.logic.ts";

const CreditStatus = LiteralKit([
  "measured",
  "configured",
  "configured-grant",
  "expired",
  "upcoming",
  "admin access unavailable",
  "key unavailable",
  "unavailable",
  "grant not configured",
]);
const $I = $RepoCliId.create("commands/Accounts/Accounts.schemas");

/**
 * **Example** (Narrow a provider)
 *
 * ```ts
 * import { AccountProvider } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountProvider.is.claude("claude")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountProvider = LiteralKit(["claude", "codex", "muse", "grok", "junie", "kimi", "antigravity"]).pipe(
  $I.annoteSchema("AccountProvider", { description: "Subscription provider whose plan limits are polled." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AccountProvider = typeof AccountProvider.Type;

/**
 * A provider name on a report row: one of the polled providers, or any name a
 * local snapshot file uses.
 *
 * **Example** (Guard a provider name)
 *
 * ```ts
 * import { AccountProviderName } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountProviderName)("cursor")) // true
 * console.log(S.is(AccountProviderName)("Not A Name")) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountProviderName = S.String.check(
  S.isPattern(/^[a-z][a-z0-9-]{0,31}$/, {
    identifier: "AccountProviderName",
    title: "Account provider name",
    description: "Lowercase letters, digits, and hyphens, starting with a letter.",
    message: "a provider name uses lowercase letters, digits, and hyphens",
  })
).pipe($I.annoteSchema("AccountProviderName", { description: "Provider name shown on a report row." }));

/**
 * @category models
 * @since 0.0.0
 */
export type AccountProviderName = typeof AccountProviderName.Type;

/**
 * The operator's name for one account: a directory-safe label such as an
 * email address.
 *
 * **Example** (Guard a label)
 *
 * ```ts
 * import { AccountLabel } from "@beep/repo-cli/test/Accounts"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(AccountLabel)("me@example.com")) // true
 * console.log(S.is(AccountLabel)("../escape")) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountLabel = S.String.check(
  S.isPattern(/^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$/, {
    identifier: "AccountLabel",
    title: "Account label",
    description: "Starts with a letter or digit, then letters, digits, or . _ @ + - (no path separators).",
    message: "an account label uses letters, digits, and . _ @ + - only",
  })
).pipe($I.annoteSchema("AccountLabel", { description: "Directory-safe operator name for one account." }));

/**
 * @category models
 * @since 0.0.0
 */
export type AccountLabel = typeof AccountLabel.Type;

/**
 * Where an account row comes from, when that decides how it is kept.
 *
 * **Example** (Narrow an origin)
 *
 * ```ts
 * import { AccountOrigin } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountOrigin.is.t3("t3")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountOrigin = LiteralKit(["t3"]).pipe(
  $I.annoteSchema("AccountOrigin", { description: "T3 Code's per-instance usage file." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AccountOrigin = typeof AccountOrigin.Type;

/**
 * One account: its provider, label, and the file its usage comes from. For a
 * polled provider that is the local proxy's stored login, which the proxy keeps
 * refreshed and the poller only reads; for a snapshot it is the snapshot file.
 * Junie uses its home directory as the secure-storage namespace; its display
 * label may be an account name containing spaces.
 *
 * **Example** (Make an account)
 *
 * ```ts
 * import { AccountRef } from "@beep/repo-cli/test/Accounts"
 *
 * const account = AccountRef.make({ provider: "claude", label: "me@example.com", source: "/auth/claude-me@example.com.json" })
 * console.log(account.provider) // "claude"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountRef extends S.Opaque<AccountRef, { readonly brand: unique symbol }>()(
  S.Struct({
    provider: AccountProviderName,
    label: S.NonEmptyString,
    source: S.String,
    origin: AccountOrigin.pipe(S.optionalKey),
    accountId: S.String.annotateKey({
      description: "The ChatGPT account a Codex login reads its quota from, when its file names one.",
    }).pipe(S.optionalKey),
    likelyAccountId: S.String.annotateKey({
      description:
        "The only ChatGPT account known for this email, when the file names none. It is evidence that the account exists, not proof that this usage is its own.",
    }).pipe(S.optionalKey),
    otherSources: S.Array(S.String)
      .annotateKey({ description: "Other files that named the same account when they last named one." })
      .pipe(S.optionalKey),
  }).pipe($I.annoteSchema("AccountRef", { description: "An account and the file its usage comes from." }))
) {}

type AccountIdentity = Pick<AccountRef, "provider" | "label" | "accountId" | "likelyAccountId">;

const isSameLogin = (left: AccountIdentity, right: AccountIdentity): boolean =>
  left.provider === right.provider && left.label === right.label;

const hasSameId = (left: AccountIdentity, right: AccountIdentity): boolean =>
  isSameLogin(left, right) && left.accountId !== undefined && left.accountId === right.accountId;

const knownAccountIds = (accounts: ReadonlyArray<AccountIdentity>, account: AccountIdentity): ReadonlyArray<string> =>
  A.dedupe(
    A.flatMap(accounts, (other) =>
      isSameLogin(account, other) ? A.filter([other.accountId, other.likelyAccountId], P.isNotUndefined) : []
    )
  );

const onlyId = (ids: ReadonlyArray<string>): O.Option<string> => (ids.length === 1 ? A.head(ids) : O.none());

/**
 * List the files that named a row's account when they last named one.
 *
 * **Details**
 *
 * The row's own file is left out when it named no account id and the row only has a
 * likely one. In one report a file is listed for at most one of the accounts that share
 * an email.
 *
 * **Example** (A collector's reading beside the T3 file that named the account)
 *
 * ```ts
 * import { AccountRef, filesNaming } from "@beep/repo-cli/test/Accounts"
 *
 * const named = AccountRef.make({ provider: "codex", label: "me@example.com", source: "/t3/1.json", accountId: "acct-1" })
 * const inferred = AccountRef.make({
 *   provider: "codex",
 *   label: "me@example.com",
 *   source: "/collector/codex.json",
 *   likelyAccountId: "acct-1",
 *   otherSources: ["/t3/1.json"],
 * })
 * console.log(filesNaming(named)) // ["/t3/1.json"]
 * console.log(filesNaming(inferred)) // ["/t3/1.json"]
 * ```
 *
 * @param account - The account of a report row.
 * @returns The files, the row's own first.
 * @category utilities
 * @since 0.0.0
 */
export const filesNaming = ({
  accountId,
  likelyAccountId,
  otherSources = [],
  source,
}: AccountRef): ReadonlyArray<string> =>
  accountId === undefined && likelyAccountId !== undefined ? otherSources : [source, ...otherSources];

/**
 * Tell whether two rows or logins are one account, judged among every account in view.
 *
 * **Details**
 *
 * A provider and label settle it while at most one account id is known for them. Once
 * several are known, only two equal ids match, so an account without an id matches none.
 * A likely id counts as known, but never makes two accounts equal.
 *
 * **Example** (One email, two accounts)
 *
 * ```ts
 * import { isSameAccountAmong, SignedInLogin } from "@beep/repo-cli/test/Accounts"
 *
 * const unnamed = SignedInLogin.make({ provider: "codex", label: "me@example.com" })
 * const first = SignedInLogin.make({ ...unnamed, accountId: "acct-1" })
 * const second = SignedInLogin.make({ ...unnamed, accountId: "acct-2" })
 * console.log(isSameAccountAmong([unnamed, first])(unnamed, first)) // true
 * console.log(isSameAccountAmong([unnamed, first, second])(unnamed, first)) // false
 * ```
 *
 * @param accounts - Every account in view, the two compared ones included.
 * @returns The comparison to use for those accounts.
 * @category utilities
 * @since 0.0.0
 */
export const isSameAccountAmong =
  (accounts: ReadonlyArray<AccountIdentity>) =>
  (left: AccountIdentity, right: AccountIdentity): boolean =>
    hasSameId(left, right) || (isSameLogin(left, right) && A.length(knownAccountIds(accounts, left)) < 2);

/**
 * Give an account without an id the one its own file named in the last report.
 *
 * **Details**
 *
 * T3 Code leaves the id out of a usage file when it cannot read the usage. Without this, two
 * failed reads would make two accounts that share an email look like one. The file may have
 * been merged into another file's row then; see {@link filesNaming}. The id a file named
 * counts for more than a likely one.
 *
 * **Example** (Remember the id of a file)
 *
 * ```ts
 * import { AccountRef, withLastAccountId } from "@beep/repo-cli/test/Accounts"
 *
 * const unnamed = AccountRef.make({ provider: "codex", label: "me@example.com", source: "/t3/codex.json" })
 * const last = AccountRef.make({ ...unnamed, accountId: "acct-1" })
 * console.log(withLastAccountId([last])(unnamed).accountId) // "acct-1"
 * ```
 *
 * @param previous - The accounts of the last report.
 * @returns A function that names an account, or returns it as it is when its file named no id.
 * @category utilities
 * @since 0.0.0
 */
export const withLastAccountId =
  (previous: ReadonlyArray<AccountRef>) =>
  (account: AccountRef): AccountRef => {
    if (account.accountId !== undefined) return account;
    const named = A.filter(
      previous,
      (last) => isSameLogin(last, account) && A.contains(filesNaming(last), account.source)
    );
    return O.match(onlyId(knownAccountIds(named, account)), {
      onNone: () => account,
      onSome: (accountId) => AccountRef.make({ ...Struct.omit(account, ["likelyAccountId"]), accountId }),
    });
  };

/**
 * Note the only id known for an account's provider and label when its own file names none.
 *
 * **Details**
 *
 * The id is kept as a likely one. It lets a later poll see that a second account appeared,
 * and it never gives the account the usage of the row that names the id.
 *
 * **Example** (Note the one known id)
 *
 * ```ts
 * import { AccountRef, withLikelyAccountId } from "@beep/repo-cli/test/Accounts"
 *
 * const unnamed = AccountRef.make({ provider: "codex", label: "me@example.com", source: "/t3/codex.json" })
 * const named = AccountRef.make({ ...unnamed, source: "/auth/codex.json", accountId: "acct-1" })
 * console.log(withLikelyAccountId([unnamed, named])(unnamed).likelyAccountId) // "acct-1"
 * ```
 *
 * @param accounts - Every account in view.
 * @returns A function that notes the id, or returns the account as it is when no id or several are known.
 * @category utilities
 * @since 0.0.0
 */
export const withLikelyAccountId =
  (accounts: ReadonlyArray<AccountIdentity>) =>
  (account: AccountRef): AccountRef =>
    O.match(account.accountId === undefined ? onlyId(knownAccountIds(accounts, account)) : O.none(), {
      onNone: () => account,
      onSome: (likelyAccountId) => AccountRef.make({ ...account, likelyAccountId }),
    });

/**
 * **Example** (Narrow a kind)
 *
 * ```ts
 * import { UsageWindowKind } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(UsageWindowKind.is.weekly("weekly")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const UsageWindowKind = LiteralKit(["session", "weekly", "weekly-scoped", "cycle", "cycle-scoped"]).pipe(
  $I.annoteSchema("UsageWindowKind", {
    description:
      "Short session limit; account-wide weekly or billing-cycle limit; or one of those scoped to a model group.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type UsageWindowKind = typeof UsageWindowKind.Type;

/**
 * One plan-limit window as the provider reports it.
 *
 * **Details**
 *
 * `resetsAt` is absent while the window has not started: the provider starts
 * the clock on first use.
 *
 * **Example** (Make a window)
 *
 * ```ts
 * import { UsageWindow } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const window = UsageWindow.make({ kind: "weekly", scope: O.none(), usedPercent: 84, resetsAt: O.none() })
 * console.log(window.usedPercent) // 84
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class UsageWindow extends S.Opaque<UsageWindow, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: UsageWindowKind,
    scope: S.OptionFromNullOr(S.String),
    usedPercent: S.Finite,
    resetsAt: S.OptionFromNullOr(S.DateTimeUtcFromString),
    borrowedAt: S.optionalKey(S.DateTimeUtcFromString),
  }).pipe($I.annoteSchema("UsageWindow", { description: "One plan-limit window: how full it is and when it resets." }))
) {}

/**
 * What a credit balance is counted in.
 *
 * **Example** (Narrow a unit)
 *
 * ```ts
 * import { CreditUnit } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(CreditUnit.is.usd("usd")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CreditUnit = LiteralKit(["usd", "credits"]).pipe(
  $I.annoteSchema("CreditUnit", { description: "Dollars, or the provider's own credit points." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CreditUnit = typeof CreditUnit.Type;

/**
 * A credit balance that sits beside the plan limits, such as Claude's cloud
 * session credit or a ChatGPT credit balance.
 *
 * **Example** (Make a balance)
 *
 * ```ts
 * import { CreditBalance } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const credit = CreditBalance.make({ label: "cloud session credits", unit: "usd", remaining: 246.5, limit: O.some(250), expiresAt: O.none() })
 * console.log(credit.remaining) // 246.5
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CreditBalance extends S.Opaque<CreditBalance, { readonly brand: unique symbol }>()(
  S.Struct({
    label: S.String,
    unit: CreditUnit,
    remaining: S.Finite,
    limit: S.OptionFromNullOr(S.Finite),
    expiresAt: S.OptionFromNullOr(S.DateTimeUtcFromString),
  }).pipe(
    $I.annoteSchema("CreditBalance", {
      description: "A credit balance beside the plan limits: what is left and when it expires.",
    })
  )
) {}

/**
 * **Details**
 *
 * `unsupported` is a sign-in the provider reports no usage for, such as a
 * Claude setup token, and `needs-usage-access` one that lacks the permission:
 * both can still take work, and neither changes until the sign-in does.
 * `read-failed` is a network, decode or provider failure that the next poll
 * may clear. `needs-login` cannot take work until the operator signs in.
 *
 * **Example** (Narrow a reason)
 *
 * ```ts
 * import { UnreadableReason } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(UnreadableReason.is.unsupported("unsupported")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const UnreadableReason = LiteralKit(["unsupported", "needs-usage-access", "read-failed", "needs-login"]).pipe(
  $I.annoteSchema("UnreadableReason", { description: "Why an account's usage could not be read." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type UnreadableReason = typeof UnreadableReason.Type;

/**
 * Why a reading no longer describes the account.
 *
 * **Example** (Narrow a reason)
 *
 * ```ts
 * import { StaleReason } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(StaleReason.is["window-reset"]("window-reset")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const StaleReason = LiteralKit(["too-old", "window-reset"]).pipe(
  $I.annoteSchema("StaleReason", {
    description: "The reading is past the freshness limit, or one of its windows has reset since it was taken.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type StaleReason = typeof StaleReason.Type;

/**
 * How far an account's usage figures can be trusted.
 *
 * **Details**
 *
 * Only `Read` figures decide whether an account is ready or used up. A `Stale`
 * or `Unreadable` account is neither: its quota is unknown.
 *
 * **Example** (Match a stale reading)
 *
 * ```ts
 * import { UsageReading } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const reading = UsageReading.cases.Stale.make({ reason: "too-old", asOf: DateTime.makeUnsafe(0) })
 * console.log(reading._tag) // "Stale"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const UsageReading = S.TaggedUnion({
  Read: {},
  Stale: { reason: StaleReason, asOf: S.DateTimeUtcFromString },
  Unreadable: { reason: UnreadableReason },
}).pipe($I.annoteSchema("UsageReading", { description: "Whether usage was read, is stale, or could not be read." }));

/**
 * @category models
 * @since 0.0.0
 */
export type UsageReading = typeof UsageReading.Type;

/**
 * What one poll of one account produced.
 *
 * **Details**
 *
 * `Ok` carries the windows, any credit balances, and the number of unused
 * limit-reset grants when the provider reports one; `asOf` is set when the
 * numbers come from a snapshot file and absent for a live poll. `NeedsLogin` means the stored login is missing or
 * no longer refreshes, so the operator must sign that account in again.
 * `Failed` is any other read, network, or decode failure; its `reason` is absent
 * when that is `read-failed`. `limitResetsUnknownSince` marks a grant count that is missing:
 * it was read then, before the current window started, or T3 Code could not check it then.
 *
 * **Example** (Match an outcome)
 *
 * ```ts
 * import { AccountUsageOutcome } from "@beep/repo-cli/test/Accounts"
 *
 * const outcome = AccountUsageOutcome.cases.NeedsLogin.make({ detail: "no stored login" })
 * console.log(outcome._tag) // "NeedsLogin"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountUsageOutcome = S.TaggedUnion({
  Ok: {
    identity: S.OptionFromNullOr(S.String),
    plan: S.OptionFromNullOr(S.String),
    windows: S.Array(UsageWindow),
    credits: S.Array(CreditBalance),
    borrowedAt: S.optionalKey(
      S.Struct({
        plan: S.optionalKey(S.DateTimeUtcFromString),
        credits: S.optionalKey(S.DateTimeUtcFromString),
        limitResets: S.optionalKey(S.DateTimeUtcFromString),
        resetDetails: S.optionalKey(S.DateTimeUtcFromString),
      })
    ),
    resetDetails: S.optionalKey(
      S.Struct({
        nextExpiresAt: S.optionalKey(S.DateTimeUtcFromString),
        options: S.Struct({
          label: S.String,
          availableCount: S.Int,
          expiresAt: S.optionalKey(S.DateTimeUtcFromString),
        }).pipe(S.Array, S.optionalKey),
      })
    ),
    limitResets: S.OptionFromNullOr(S.Finite),
    limitResetsUnknownSince: S.optionalKey(S.DateTimeUtcFromString),
    asOf: S.OptionFromNullOr(S.DateTimeUtcFromString),
  },
  NeedsLogin: { detail: S.String },
  Failed: { detail: S.String, reason: UnreadableReason.pipe(S.optionalKey) },
}).pipe($I.annoteSchema("AccountUsageOutcome", { description: "Result of polling one account's plan limits." }));

/**
 * @category models
 * @since 0.0.0
 */
export type AccountUsageOutcome = typeof AccountUsageOutcome.Type;

/**
 * **Example** (Make a usage row)
 *
 * ```ts
 * import { AccountRef, AccountUsage, AccountUsageOutcome } from "@beep/repo-cli/test/Accounts"
 *
 * const usage = AccountUsage.make({
 *   account: AccountRef.make({ provider: "codex", label: "work", source: "/auth/codex-work.json" }),
 *   outcome: AccountUsageOutcome.cases.Failed.make({ detail: "offline" }),
 * })
 * console.log(usage.outcome._tag) // "Failed"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountUsage extends S.Opaque<AccountUsage, { readonly brand: unique symbol }>()(
  S.Struct({
    account: AccountRef,
    outcome: AccountUsageOutcome,
    polledAt: S.OptionFromOptionalKey(S.DateTimeUtcFromString)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({
        description:
          "When the provider was last asked for this account, even if it refused; none for snapshot rows and readings from before the field existed.",
      }),
    lastFailure: S.String.annotateKey({
      description: "Why the newest read failed, when an earlier reading is kept in its place.",
    }).pipe(S.optionalKey),
    collectorOnly: S.Boolean.annotateKey({
      description:
        "True when only a local collector's file gives this account's usage: no proxy login or T3 Code usage file for it can be read.",
    }).pipe(S.optionalKey),
  }).pipe($I.annoteSchema("AccountUsage", { description: "One account and the outcome of polling its plan limits." }))
) {}

/**
 * The report panel an account belongs to.
 *
 * **Details**
 *
 * Accounts are ranked against the others in their panel only: a Claude login
 * never competes with a Codex one. Grok Build, Cursor, and Grok Bot share the
 * SuperGrok Heavy panel because one subscription pays for all three, though
 * each keeps its own limit. Kimi Code has its own panel: the CLI, the desktop
 * app, and the proxy login all draw on one membership quota. Antigravity is
 * the `agy` login of a Google AI plan.
 *
 * **Example** (Narrow a section)
 *
 * ```ts
 * import { AccountSection } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountSection.is.supergrok("supergrok")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountSection = LiteralKit([
  "claude",
  "codex",
  "supergrok",
  "muse",
  "junie",
  "kimi",
  "antigravity",
  "other",
]).pipe(
  $I.annoteSchema("AccountSection", {
    description: "The provider panel an account is ranked in.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AccountSection = typeof AccountSection.Type;

const sectionOfProvider: Readonly<Record<string, AccountSection>> = {
  claude: "claude",
  codex: "codex",
  grok: "supergrok",
  cursor: "supergrok",
  "grok-bot": "supergrok",
  muse: "muse",
  junie: "junie",
  kimi: "kimi",
  antigravity: "antigravity",
};

/**
 * The panel a provider's accounts are ranked in.
 *
 * **Example** (Place Cursor)
 *
 * ```ts
 * import { accountSection } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountSection("cursor")) // "supergrok"
 * console.log(accountSection("someone-else")) // "other"
 * ```
 *
 * @param provider - A provider name from a login or a snapshot.
 * @returns The panel for that provider.
 * @category utilities
 * @since 0.0.0
 */
export const accountSection = (provider: string): AccountSection => sectionOfProvider[provider] ?? "other";

/**
 * An account a provider's own CLI is signed in to on this machine.
 *
 * **Example** (Make a signed-in login)
 *
 * ```ts
 * import { SignedInLogin } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(SignedInLogin.make({ provider: "codex", label: "me@example.com" }).provider) // "codex"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SignedInLogin extends S.Opaque<SignedInLogin, { readonly brand: unique symbol }>()(
  S.Struct({
    provider: AccountProviderName,
    label: AccountLabel,
    accountId: S.String.annotateKey({
      description: "The ChatGPT account the Codex CLI uses, when its login file names one.",
    }).pipe(S.optionalKey),
  }).pipe($I.annoteSchema("SignedInLogin", { description: "The account a provider's CLI is signed in to." }))
) {}

/**
 * Whether an account can take work right now.
 *
 * **Details**
 *
 * `unknown` means the usage was not read or is stale, not that the quota is
 * spent. `unavailable` accounts need a new login or have no credits left.
 *
 * **Example** (Narrow an availability)
 *
 * ```ts
 * import { AccountAvailability } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountAvailability.is.ready("ready")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountAvailability = LiteralKit([
  "ready",
  "unknown",
  "session-capped",
  "weekly-exhausted",
  "unavailable",
]).pipe(
  $I.annoteSchema("AccountAvailability", {
    description:
      "Ready for work, of unknown quota, waiting on the session window, out of weekly quota, or unable to work.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AccountAvailability = typeof AccountAvailability.Type;

/**
 * One ranked row of the status report.
 *
 * **Details**
 *
 * The `weekly*` fields describe the account-wide window, which is the billing
 * cycle for a provider that meters by cycle; they and `burnRate` are null unless
 * the reading is current. `reading` says whether it is, and why not; it is none
 * in reports staged before the field existed. `dataAgeHours` is set when the
 * reading is not from this poll: a snapshot file, or the last good reading of
 * an account whose poll just failed. `estimated` is set when the reading is
 * stale; the row's `usage` keeps the figures as they were read. `signedIn` marks the account the provider's own CLI is signed in to.
 * `burnRate` is the percent that must be spent per hour to finish the
 * week at 100%: `weeklyRemainingPercent / hoursUntilReset`. {@link rankAccounts}
 * weights it by the size of the plan to put the quota most at risk first.
 *
 * **Example** (Read a ranking)
 *
 * ```ts
 * import { rankAccounts } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * console.log(rankAccounts([], DateTime.makeUnsafe(0)).length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountRanking extends S.Opaque<AccountRanking, { readonly brand: unique symbol }>()(
  S.Struct({
    usage: AccountUsage,
    availability: AccountAvailability,
    weeklyRemainingPercent: S.OptionFromNullOr(S.Finite),
    hoursUntilWeeklyReset: S.OptionFromNullOr(S.Finite),
    burnRate: S.OptionFromNullOr(S.Finite),
    dataAgeHours: S.OptionFromNullOr(S.Finite),
    estimated: S.Boolean,
    reading: S.OptionFromOptionalKey(UsageReading)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Whether the figures are current, stale, or could not be read." }),
    signedIn: S.Boolean,
  }).pipe(
    $I.annoteSchema("AccountRanking", {
      description: "An account's availability and how urgently its weekly quota needs use.",
    })
  )
) {}

/**
 * A usage snapshot written by a local collector for a provider the poller
 * cannot read itself.
 *
 * **Details**
 *
 * The command shows every `*.json` snapshot in the accounts state directory as
 * a report row with its age. What writes the file is outside this package.
 *
 * **Example** (Decode a snapshot)
 *
 * ```ts
 * import { AccountSnapshotJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * const text = '{"schemaVersion":"accounts-snapshot/v1","provider":"cursor","label":"me","capturedAt":"2026-01-05T00:00:00.000Z","plan":null,"windows":[]}'
 * console.log(O.isSome(AccountSnapshotJson.decodeOption(text))) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountSnapshot extends S.Opaque<AccountSnapshot, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("accounts-snapshot/v1"),
    provider: AccountProviderName,
    label: AccountLabel,
    capturedAt: S.DateTimeUtcFromString,
    plan: S.OptionFromNullOr(S.String),
    windows: S.Array(UsageWindow),
  }).pipe(
    $I.annoteSchema("AccountSnapshot", { description: "Usage windows a local collector captured for one account." })
  )
) {}

/**
 * JSON-string codec for {@link AccountSnapshot}.
 *
 * **Example** (Reject malformed text)
 *
 * ```ts
 * import { AccountSnapshotJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(AccountSnapshotJson.decodeOption("not-json"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const AccountSnapshotJson = JsonStringCodec(AccountSnapshot);

/**
 * One provider's panel of the report: its accounts, most urgent to use first.
 *
 * **Example** (Make an empty panel)
 *
 * ```ts
 * import { AccountGroup } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountGroup.make({ section: "claude", rows: [] }).section) // "claude"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountGroup extends S.Opaque<AccountGroup, { readonly brand: unique symbol }>()(
  S.Struct({ section: AccountSection, rows: S.Array(AccountRanking) }).pipe(
    $I.annoteSchema("AccountGroup", { description: "One provider's accounts, most urgent to use first." })
  )
) {}

/**
 * What one poll read, before any row is merged or given an older reading.
 *
 * **Example** (A poll that read nothing)
 *
 * ```ts
 * import { AccountsPoll } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountsPoll.make({ usages: [], signedIn: [] }).usages) // []
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountsPoll extends S.Opaque<AccountsPoll, { readonly brand: unique symbol }>()(
  S.Struct({ usages: S.Array(AccountUsage), signedIn: S.Array(SignedInLogin) }).pipe(
    $I.annoteSchema("AccountsPoll", {
      description: "Every login and usage file one poll read, and the accounts the CLIs were signed in to.",
    })
  )
) {}

/**
 * **Example** (A refresh that worked)
 *
 * ```ts
 * import { T3Refresh } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * console.log(T3Refresh.make({ askedAt: DateTime.makeUnsafe(0) }).failure) // undefined
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class T3Refresh extends S.Opaque<T3Refresh, { readonly brand: unique symbol }>()(
  S.Struct({
    askedAt: S.DateTimeUtcFromString,
    failure: S.String.pipe(S.optionalKey),
    leftOld: S.Array(S.String)
      .annotateKey({ description: "The usage files that were due or unreadable, and still are after the ask." })
      .pipe(S.optionalKey),
  }).pipe(
    $I.annoteSchema("T3Refresh", {
      description: "When T3 Code was last asked to read its accounts again, and why it did not, if it did not.",
    })
  )
) {}

/**
 * The `accounts status --json` document.
 *
 * **Details**
 *
 * `poll` never reaches the document. It lets the poll be merged a second time, over the
 * stored snapshot, which other processes may have updated since this report's own
 * predecessor; see {@link AccountsPoll}.
 *
 * **Example** (Encode a report)
 *
 * ```ts
 * import { AccountsStatusReportJson } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(typeof AccountsStatusReportJson.encode) // function
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountsStatusReport extends S.Opaque<AccountsStatusReport, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("accounts-status/v3"),
    generatedAt: S.DateTimeUtcFromString,
    readAt: S.DateTimeUtcFromString.annotateKey({
      description:
        "When the poll began to read files and logins. Polls can overlap, so a report that was ready later may have read its files earlier.",
    }).pipe(S.optionalKey),
    apiCredits: S.Struct({
      label: S.String,
      status: CreditStatus,
      amount: S.optionalKey(S.Finite),
      remaining: S.optionalKey(S.Finite),
      usd: S.optionalKey(S.Finite),
      expiresAt: S.optionalKey(S.DateTimeUtcFromString),
      asOf: S.optionalKey(S.DateTimeUtcFromString),
    }).pipe(S.Array, S.optionalKey),
    groups: S.Array(AccountGroup),
    t3Refresh: T3Refresh.pipe(S.optionalKey),
    poll: AccountsPoll.pipe(
      S.optionalKey,
      S.encodeTo(S.optionalKey(S.Json), { decode: SchemaGetter.omit(), encode: SchemaGetter.omit() })
    ),
  }).pipe(
    $I.annoteSchema("AccountsStatusReport", {
      description: "Every registered account, one panel per provider, each ranked most urgent first.",
    })
  )
) {}

/**
 * **Details**
 *
 * `waiting` names the provider of each login that has not answered, once per login, and `t3`
 * while T3 Code reads its accounts again.
 *
 * **Example** (One login still to answer)
 *
 * ```ts
 * import { AccountsProgress, AccountsStatusReport } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const report = AccountsStatusReport.make({ generatedAt: DateTime.makeUnsafe(0), groups: [] })
 * console.log(AccountsProgress.make({ report, waiting: ["claude"] }).waiting) // ["claude"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountsProgress extends S.Opaque<AccountsProgress, { readonly brand: unique symbol }>()(
  S.Struct({ report: AccountsStatusReport, waiting: S.Array(S.String) }).pipe(
    $I.annoteSchema("AccountsProgress", {
      description: "How far a poll has come: the report so far, and who has not answered yet.",
    })
  )
) {}

/**
 * JSON-string codec for {@link AccountsStatusReport}.
 *
 * **Example** (Decode a report)
 *
 * ```ts
 * import { AccountsStatusReportJson } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(AccountsStatusReportJson.decodeOption("{}"))) // true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const AccountsStatusReportJson = JsonStringCodec(AccountsStatusReport);

const MILLIS_PER_HOUR = 3_600_000;
const UNSTARTED_WEEK_HOURS = 168;
const FINITE_RATE_MIN_HOURS = 1 / 60;

const hoursUntil = (now: DateTime.Utc, at: DateTime.Utc): number =>
  Math.max((DateTime.toEpochMillis(at) - DateTime.toEpochMillis(now)) / MILLIS_PER_HOUR, FINITE_RATE_MIN_HOURS);

const firstOfKind = (windows: ReadonlyArray<UsageWindow>, kind: UsageWindowKind): O.Option<UsageWindow> =>
  A.findFirst(windows, (window) => window.kind === kind);

const accountWideSession = (windows: ReadonlyArray<UsageWindow>): O.Option<UsageWindow> =>
  A.findFirst(windows, (window) => window.kind === "session" && O.isNone(window.scope));

const isFull = (window: UsageWindow): boolean => window.usedPercent >= 100;

const unranked = (usage: AccountUsage, availability: AccountAvailability, reading: UsageReading): AccountRanking =>
  AccountRanking.make({
    usage,
    availability,
    weeklyRemainingPercent: O.none(),
    hoursUntilWeeklyReset: O.none(),
    burnRate: O.none(),
    dataAgeHours: O.none(),
    estimated: false,
    reading: O.some(reading),
    signedIn: false,
  });

/**
 * Whether a window has reset since its figures were read, so they describe the
 * window before the current one.
 *
 * **Example** (A window that reset after the reading)
 *
 * ```ts
 * import { UsageWindow, windowResetSince } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const at = DateTime.makeUnsafe
 * const window = UsageWindow.make({ kind: "weekly", scope: O.none(), usedPercent: 100, resetsAt: O.some(at(10)) })
 * console.log(windowResetSince(window, at(5), at(20))) // true
 * console.log(windowResetSince(window, at(5), at(9))) // false
 * ```
 *
 * @param window - The window as it was read.
 * @param readAt - When it was read; a borrowed window uses its own time instead.
 * @param now - The instant to judge from.
 * @returns `true` when the reset falls after the reading and not after `now`.
 * @category predicates
 * @since 0.0.0
 */
export const windowResetSince: {
  (readAt: DateTime.Utc, now: DateTime.Utc): (window: UsageWindow) => boolean;
  (window: UsageWindow, readAt: DateTime.Utc, now: DateTime.Utc): boolean;
} = dual(3, (window: UsageWindow, readAt: DateTime.Utc, now: DateTime.Utc): boolean =>
  O.exists(
    window.resetsAt,
    (at) => DateTime.isLessThanOrEqualTo(at, now) && DateTime.isLessThan(window.borrowedAt ?? readAt, at)
  )
);

type OkOutcome = (typeof AccountUsageOutcome.cases.Ok)["Type"];

const staleReadingOf = (now: DateTime.Utc, usage: AccountUsage, ok: OkOutcome) =>
  O.flatMap(
    O.orElse(ok.asOf, () => usage.polledAt),
    (asOf) =>
      A.some(ok.windows, windowResetSince(asOf, now))
        ? UsageReading.cases.Stale.makeOption({ reason: "window-reset", asOf })
        : Duration.isGreaterThan(DateTime.distance(asOf, now), AccountHeadroomSpec.freshnessBound)
          ? UsageReading.cases.Stale.makeOption({ reason: "too-old", asOf })
          : O.none()
  );

const withholdLimitResets = (usage: AccountUsage, ok: OkOutcome, asOf: DateTime.Utc): AccountUsage => {
  if (O.isNone(ok.limitResets)) return usage;
  const { resetDetails: _superseded, ...kept } = ok;
  return AccountUsage.make({
    ...usage,
    outcome: AccountUsageOutcome.cases.Ok.make({
      ...kept,
      limitResets: O.none(),
      limitResetsUnknownSince: ok.borrowedAt?.limitResets ?? asOf,
    }),
  });
};

const hoursSince = (now: DateTime.Utc, at: DateTime.Utc): number =>
  Math.max((DateTime.toEpochMillis(now) - DateTime.toEpochMillis(at)) / MILLIS_PER_HOUR, 0);

const rankOk = (now: DateTime.Utc, usage: AccountUsage, ok: OkOutcome): AccountRanking =>
  O.match(staleReadingOf(now, usage, ok), {
    onNone: () =>
      usage.account.provider === "junie" && A.some(ok.credits, (credit) => credit.remaining <= 0)
        ? unranked(usage, "unavailable", UsageReading.cases.Read.make({}))
        : rankWindows(now, usage, ok),
    onSome: (reading) =>
      AccountRanking.make({
        ...unranked(
          reading.reason === "window-reset" ? withholdLimitResets(usage, ok, reading.asOf) : usage,
          "unknown",
          reading
        ),
        dataAgeHours: O.some(hoursSince(now, reading.asOf)),
        estimated: true,
      }),
  });

const rankWindows = (now: DateTime.Utc, usage: AccountUsage, { windows, asOf }: OkOutcome): AccountRanking => {
  const weekly = O.orElse(firstOfKind(windows, "weekly"), () => firstOfKind(windows, "cycle"));
  const remaining = O.map(weekly, (window) => Math.max(100 - window.usedPercent, 0));
  const hours = O.map(weekly, (window) =>
    O.match(window.resetsAt, { onNone: () => UNSTARTED_WEEK_HOURS, onSome: (at) => hoursUntil(now, at) })
  );
  const sessionFull = O.exists(accountWideSession(windows), isFull);
  const availability: AccountAvailability = O.exists(weekly, isFull)
    ? "weekly-exhausted"
    : sessionFull
      ? "session-capped"
      : "ready";
  return AccountRanking.make({
    ...unranked(usage, availability, UsageReading.cases.Read.make({})),
    weeklyRemainingPercent: remaining,
    hoursUntilWeeklyReset: hours,
    burnRate: O.zipWith(remaining, hours, (left, time) => left / time),
    dataAgeHours: O.map(asOf, (at) => hoursSince(now, at)),
  });
};

/**
 * Rank one polled account.
 *
 * **Details**
 *
 * Urgency comes from the weekly window, or from the billing-cycle window for a provider that
 * meters by cycle. A weekly window with no reset time has not started: the provider starts a
 * seven-day clock on first use, so it counts 168 hours left. A reading over seven minutes old, or
 * one with a window that reset after it was taken, ranks `unknown` whatever its figures say: the
 * row keeps them as read, with their age and no urgency. Its limit-reset count is withheld once a
 * window has reset, because a grant may have been spent on that reset.
 *
 * **Example** (Rank an unreadable account)
 *
 * ```ts
 * import { AccountRef, AccountUsage, AccountUsageOutcome, rankAccount } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * const usage = AccountUsage.make({
 *   account: AccountRef.make({ provider: "claude", label: "me", source: "/auth/claude-me.json" }),
 *   outcome: AccountUsageOutcome.cases.NeedsLogin.make({ detail: "no stored login" }),
 * })
 * console.log(rankAccount(usage, DateTime.makeUnsafe(0)).availability) // "unavailable"
 * ```
 *
 * @param usage - The polled account.
 * @param now - The instant reset distances are measured from.
 * @returns The account's availability and weekly urgency.
 * @category utilities
 * @since 0.0.0
 */
export const rankAccount: {
  (now: DateTime.Utc): (usage: AccountUsage) => AccountRanking;
  (usage: AccountUsage, now: DateTime.Utc): AccountRanking;
} = dual(
  2,
  (usage: AccountUsage, now: DateTime.Utc): AccountRanking =>
    AccountUsageOutcome.match(usage.outcome, {
      Ok: (ok) => rankOk(now, usage, ok),
      NeedsLogin: () => unranked(usage, "unavailable", UsageReading.cases.Unreadable.make({ reason: "needs-login" })),
      Failed: ({ reason = "read-failed" }) =>
        unranked(usage, "unknown", UsageReading.cases.Unreadable.make({ reason })),
    })
);

const availabilityRank: Record<AccountAvailability, number> = {
  ready: 0,
  unknown: 1,
  "session-capped": 2,
  "weekly-exhausted": 3,
  unavailable: 4,
};

const okOf = (row: AccountRanking): O.Option<OkOutcome> =>
  row.usage.outcome._tag === "Ok" ? O.some(row.usage.outcome) : O.none();

const hasFixedWeek = (row: AccountRanking): boolean =>
  row.usage.account.provider === AccountProvider.Enum.claude &&
  O.exists(okOf(row), ({ windows }) => O.isSome(O.flatMap(firstOfKind(windows, "weekly"), (week) => week.resetsAt)));

const isUntouched = (row: AccountRanking): boolean =>
  !hasFixedWeek(row) && O.exists(row.weeklyRemainingPercent, (left) => left >= 100);

const planSizeOf = (row: AccountRanking): O.Option<number> =>
  O.flatMap(
    O.flatMap(okOf(row), ({ plan }) => plan),
    (plan) => accountPlan(row.usage.account.provider, plan).weeklySize
  );

const weeklySizeOf = (rows: ReadonlyArray<AccountRanking>) => (row: AccountRanking) =>
  O.getOrElse(planSizeOf(row), () =>
    A.match(
      A.getSomes(
        A.map(
          A.filter(rows, (other) => other.usage.account.provider === row.usage.account.provider),
          planSizeOf
        )
      ),
      { onEmpty: () => 1, onNonEmpty: A.max(Order.Number) }
    )
  );

// decision: accounts-rank-by-plan-size
const mostUrgentFirst = (rows: ReadonlyArray<AccountRanking>) => {
  const sizeOf = weeklySizeOf(rows);
  return Order.combineAll<AccountRanking>([
    Order.mapInput(Order.Number, (row) => availabilityRank[row.availability]),
    Order.mapInput(Order.Number, (row) => (isUntouched(row) ? 1 : 0)),
    Order.mapInput(
      Order.Number,
      (row) =>
        -O.getOrElse(
          O.map(row.burnRate, (rate) => rate * sizeOf(row)),
          () => -1
        )
    ),
    Order.mapInput(
      Order.String,
      ({ usage: { account } }) => `${account.provider}/${account.label}/${account.accountId ?? ""}`
    ),
  ]);
};

/**
 * Rank polled accounts: the one whose weekly quota most needs spending first.
 *
 * **Details**
 *
 * Rows sort by availability (ready, unknown, session-capped, weekly-exhausted, unavailable). Within each,
 * a window already running down ranks before an untouched one (100% left), whose clock has not
 * started or restarts on first use, so none of its quota can expire while it waits. A Claude week
 * with a known reset time always runs down, because Anthropic resets it at a fixed time. Then the
 * highest burn rate, weighted by the size of the plan, comes first: the quota most at risk of
 * expiring unused. A plan of unknown size counts as the largest one its provider has here.
 * Provider, label and account id break ties, so the order is stable between polls.
 *
 * **Example** (Rank nothing)
 *
 * ```ts
 * import { rankAccounts } from "@beep/repo-cli/test/Accounts"
 * import * as DateTime from "effect/DateTime"
 *
 * console.log(rankAccounts([], DateTime.makeUnsafe(0))) // []
 * ```
 *
 * @param usages - Every polled account, in any order.
 * @param now - The instant reset distances are measured from.
 * @returns The accounts, most urgent to use first.
 * @category utilities
 * @since 0.0.0
 */
export const rankAccounts: {
  (now: DateTime.Utc): (usages: ReadonlyArray<AccountUsage>) => ReadonlyArray<AccountRanking>;
  (usages: ReadonlyArray<AccountUsage>, now: DateTime.Utc): ReadonlyArray<AccountRanking>;
} = dual(2, (usages: ReadonlyArray<AccountUsage>, now: DateTime.Utc): ReadonlyArray<AccountRanking> => {
  const rows = A.map(usages, rankAccount(now));
  return A.sort(rows, mostUrgentFirst(rows));
});

const sectionOrder: ReadonlyArray<AccountSection> = [
  "claude",
  "codex",
  "supergrok",
  "muse",
  "junie",
  "kimi",
  "antigravity",
  "other",
];

const isSignedIn = (rows: ReadonlyArray<AccountRanking>, signedIn: ReadonlyArray<SignedInLogin>) => {
  const accounts = A.map(rows, (row) => row.usage.account);
  const isSameAccount = isSameAccountAmong([...signedIn, ...accounts]);
  return ({ usage: { account } }: AccountRanking): boolean =>
    A.some(signedIn, (login) => {
      const candidates = A.filter(accounts, (other) => isSameLogin(login, other));
      return A.some(candidates, (other) => hasSameId(login, other))
        ? hasSameId(login, account)
        : candidates.length === 1 && isSameAccount(login, account);
    });
};

/**
 * Split ranked accounts into provider panels and mark the signed-in ones.
 *
 * **Details**
 *
 * Panels come in a fixed order (Claude, Codex, SuperGrok Heavy, Muse,
 * JetBrains AI, Kimi Code, Antigravity, then anything else) and keep the input order inside each panel, so pass rows from
 * {@link rankAccounts}. A panel with no accounts is left out. When several accounts share the
 * signed-in email, only the one with the CLI's account id is marked, and none when that id is unknown.
 *
 * **Example** (Group nothing)
 *
 * ```ts
 * import { groupAccounts } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(groupAccounts([], [])) // []
 * ```
 *
 * @param rows - Ranked accounts, most urgent first.
 * @param signedIn - The accounts the providers' CLIs are signed in to.
 * @returns One panel per provider that has accounts.
 * @category utilities
 * @since 0.0.0
 */
export const groupAccounts: {
  (signedIn: ReadonlyArray<SignedInLogin>): (rows: ReadonlyArray<AccountRanking>) => ReadonlyArray<AccountGroup>;
  (rows: ReadonlyArray<AccountRanking>, signedIn: ReadonlyArray<SignedInLogin>): ReadonlyArray<AccountGroup>;
} = dual(
  2,
  (rows: ReadonlyArray<AccountRanking>, signedIn: ReadonlyArray<SignedInLogin>): ReadonlyArray<AccountGroup> => {
    const isMarked = isSignedIn(rows, signedIn);
    const marked = A.map(rows, (row) => (isMarked(row) ? AccountRanking.make({ ...row, signedIn: true }) : row));
    return A.filter(
      A.map(sectionOrder, (section) =>
        AccountGroup.make({
          section,
          rows: A.filter(marked, (row) => accountSection(row.usage.account.provider) === section),
        })
      ),
      (group) => A.isReadonlyArrayNonEmpty(group.rows)
    );
  }
);
