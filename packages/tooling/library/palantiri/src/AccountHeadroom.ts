/**
 * The account-headroom parcel: its spec and the pure reducer from an accounts
 * report to anonymized per-account headroom.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import { dual } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import { AccountHeadroom, AccountsReportOutcome, HeadroomWindow } from "./AccountHeadroom.models.ts";
import { checkFreshness, Freshness, isFreshItem, unknownSplit } from "./Freshness.ts";
import { ParcelSpec } from "./Parcel.models.ts";
import { makeParcelEnvelope, ParcelDraft } from "./ParcelEnvelope.models.ts";
import type {
  AccountHeadroomInput,
  AccountsReportInput,
  AccountsReportRow,
  AccountsReportWindow,
} from "./AccountHeadroom.models.ts";
import type { Freshness as FreshnessType } from "./Freshness.ts";
import type { ParcelBudget } from "./Parcel.models.ts";
import type { ParcelEnvelope } from "./ParcelEnvelope.models.ts";

/**
 * Spec of the account-headroom parcel: keyed by account, fresh for 7 minutes.
 *
 * **Details**
 *
 * T3 Code rewrites a usage file, and the accounts board asks Claude again, a few seconds after
 * five minutes. The bound leaves room for that and for one more refresh of the reader, so a
 * healthy account does not go stale at the end of each cycle.
 *
 * **Example** (Read the freshness bound)
 *
 * ```ts
 * import { AccountHeadroomSpec } from "@beep/palantiri/AccountHeadroom"
 * import * as Duration from "effect/Duration"
 *
 * console.log(Duration.toMinutes(AccountHeadroomSpec.freshnessBound)) // 7
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const AccountHeadroomSpec = ParcelSpec.make({
  id: "account-headroom",
  key: "account",
  freshnessBound: Duration.minutes(7),
  sources: ["accounts-poll", "accounts-retained"],
});

const byLabelThenId: Order.Order<AccountsReportRow> = Order.combine(
  Order.mapInput(Order.String, (row: AccountsReportRow) => row.usage.account.label),
  Order.mapInput(Order.String, (row: AccountsReportRow) => row.usage.account.accountId ?? "")
);

const toWindow = (window: AccountsReportWindow): HeadroomWindow =>
  HeadroomWindow.make({
    kind: window.kind,
    scope: window.scope,
    remainingPercent: Num.clamp(100 - window.usedPercent, { minimum: 0, maximum: 100 }),
    resetsAt: window.resetsAt,
  });

const unreachable = (detail: string): FreshnessType =>
  Freshness.cases.Unknown.make({ reason: "unreachable", asOf: O.none(), detail: O.some(detail) });

const hasResetSince = (window: AccountsReportWindow, asOf: DateTime.Utc, now: DateTime.Utc): boolean =>
  O.exists(window.resetsAt, (at) => DateTime.isLessThan(asOf, at) && DateTime.isLessThanOrEqualTo(at, now));

const readingFreshness = (
  now: DateTime.Utc,
  asOf: DateTime.Utc,
  estimated: boolean,
  windows: ReadonlyArray<AccountsReportWindow>
): FreshnessType =>
  estimated || A.some(windows, (window) => hasResetSince(window, asOf, now))
    ? Freshness.cases.Unknown.make({ reason: "stale", asOf: O.some(asOf), detail: O.none() })
    : checkFreshness(now, AccountHeadroomSpec.freshnessBound, [asOf]);

const toItem =
  (now: DateTime.Utc, generatedAt: DateTime.Utc, provider: string) =>
  (row: AccountsReportRow, index: number): AccountHeadroom =>
    AccountsReportOutcome.match(row.usage.outcome, {
      Ok: (ok) => {
        const asOf = O.getOrElse(ok.asOf, () => generatedAt);
        return AccountHeadroom.make({
          provider,
          account: index + 1,
          state: "ok",
          windows: A.map(ok.windows, toWindow),
          asOf: O.some(asOf),
          freshness: readingFreshness(now, asOf, row.estimated, ok.windows),
          sources: [O.isSome(ok.asOf) ? "accounts-retained" : "accounts-poll"],
        });
      },
      NeedsLogin: () =>
        AccountHeadroom.make({
          provider,
          account: index + 1,
          state: "needs-login",
          windows: [],
          asOf: O.none(),
          freshness: unreachable("needs login"),
          sources: ["accounts-poll"],
        }),
      Failed: () =>
        AccountHeadroom.make({
          provider,
          account: index + 1,
          state: "failed",
          windows: [],
          asOf: O.none(),
          freshness: unreachable("poll failed"),
          sources: ["accounts-poll"],
        }),
    });

const rowsByProvider = (report: AccountsReportInput) =>
  A.sort(
    R.toEntries(
      A.groupBy(
        A.flatMap(report.groups, (group) => group.rows),
        (row) => row.usage.account.provider
      )
    ),
    Order.mapInput(Order.String, ([provider]: readonly [string, unknown]) => provider)
  );

/**
 * Every account of a report as an anonymized headroom item with its own
 * freshness, ordered by provider then ordinal.
 *
 * **Details**
 *
 * Each provider's accounts are numbered from 1 in label order, then by account
 * id. Both are read only for that ordering. A live reading's `asOf` is the report's
 * `generatedAt`; a retained reading keeps its own. An item is `Fresh` when
 * its reading is within the 7-minute bound of `now`, `Unknown{stale}` when
 * older, when the report marks it `estimated`, or when one of its windows has
 * reset since, and `Unknown{unreachable}` when its poll failed or needs a login.
 *
 * **Example** (No accounts, no items)
 *
 * ```ts
 * import { accountHeadroomItems } from "@beep/palantiri/AccountHeadroom"
 * import { AccountsReportInput } from "@beep/palantiri/AccountHeadroom.models"
 * import * as DateTime from "effect/DateTime"
 *
 * const now = DateTime.makeUnsafe("2026-10-14T12:00:00Z")
 * const report = AccountsReportInput.make({ schemaVersion: "accounts-status/v3", generatedAt: now, groups: [] })
 * console.log(accountHeadroomItems(report, now).length) // 0
 * ```
 *
 * @param report - The decoded accounts report.
 * @param now - The read time each item's freshness is checked against.
 * @returns One item per account.
 * @category mapping
 * @since 0.0.0
 */
export const accountHeadroomItems: {
  (now: DateTime.Utc): (report: AccountsReportInput) => ReadonlyArray<AccountHeadroom>;
  (report: AccountsReportInput, now: DateTime.Utc): ReadonlyArray<AccountHeadroom>;
} = dual(
  2,
  (report: AccountsReportInput, now: DateTime.Utc): ReadonlyArray<AccountHeadroom> =>
    A.flatMap(rowsByProvider(report), ([provider, rows]) =>
      A.map(A.sort(rows, byLabelThenId), toItem(now, report.generatedAt, provider))
    )
);

const isAccountWide = (window: HeadroomWindow): boolean => window.kind === "weekly" || window.kind === "cycle";

/**
 * The items whose own freshness is `Fresh`.
 *
 * **Example** (No items, none fresh)
 *
 * ```ts
 * import { freshAccountHeadroom } from "@beep/palantiri/AccountHeadroom"
 *
 * console.log(freshAccountHeadroom([]).length) // 0
 * ```
 *
 * @param items - Headroom items, each carrying its own freshness.
 * @returns The fresh ones, in order.
 * @category filtering
 * @since 0.0.0
 */
export const freshAccountHeadroom = (items: ReadonlyArray<AccountHeadroom>): ReadonlyArray<AccountHeadroom> =>
  A.filter(items, isFreshItem);

const limitsWholeAccount = (window: HeadroomWindow): boolean =>
  isAccountWide(window) || (window.kind === "session" && O.isNone(window.scope));

const roomLeft = (item: AccountHeadroom): O.Option<string> => {
  const limits = A.filter(item.windows, limitsWholeAccount);
  return isFreshItem(item) && A.every(limits, (window) => window.remainingPercent > 0)
    ? O.map(
        O.orElse(A.findFirst(limits, isAccountWide), () => A.head(limits)),
        ({ kind, remainingPercent }) =>
          `${item.provider} #${item.account} (${Num.round(remainingPercent, 0)}% ${kind === "session" ? "of its session " : ""}left)`
      )
    : O.none();
};

const firstChoices = (report: AccountsReportInput, items: ReadonlyArray<AccountHeadroom>): string =>
  A.match(
    A.flatMap(rowsByProvider(report), ([provider, ranked]) => {
      const own = A.filter(items, (item) => item.provider === provider);
      const numbered = A.sort(ranked, byLabelThenId);
      return A.take(
        A.flatMap(ranked, (row) =>
          O.toArray(
            A.findFirstIndex(numbered, (other) => other === row).pipe(
              O.flatMap((index) => A.get(own, index)),
              O.flatMap(roomLeft)
            )
          )
        ),
        1
      );
    }),
    { onEmpty: () => "", onNonEmpty: (choices) => `; use first: ${A.join(choices, ", ")}` }
  );

const summarize = (
  report: AccountsReportInput,
  items: ReadonlyArray<AccountHeadroom>,
  missing: O.Option<ReadonlyArray<string>>
): string => {
  const parts = A.appendAll(
    unknownSplit(items, (item) => item.provider),
    missing.pipe(attributionGap, A.fromOption)
  );
  const split = A.match(parts, { onEmpty: () => "", onNonEmpty: (some) => `; ${A.join(some, ", ")}` });
  return `${freshAccountHeadroom(items).length} of ${items.length} accounts fresh${split}${firstChoices(report, items)}`;
};

const missingProviders = (
  input: AccountHeadroomInput,
  items: ReadonlyArray<AccountHeadroom>
): O.Option<ReadonlyArray<string>> => {
  const served = HashSet.fromIterable(A.map(items, (item) => item.provider));
  return O.map(input.expectedProviders, (expected) =>
    A.sort(A.dedupe(A.filter(expected, (provider) => !HashSet.has(served, provider))), Order.String)
  );
};

const attributionGap = (missing: O.Option<ReadonlyArray<string>>): O.Option<string> =>
  O.match(missing, {
    onNone: () => O.some("provider listing unavailable"),
    onSome: A.match({ onEmpty: O.none, onNonEmpty: (some) => O.some(`no reading from ${A.join(some, ", ")}`) }),
  });

const envelopeFreshness = (
  input: AccountHeadroomInput,
  now: DateTime.Utc,
  missing: O.Option<ReadonlyArray<string>>
): FreshnessType => {
  const read = checkFreshness(now, AccountHeadroomSpec.freshnessBound, [input.report.generatedAt]);
  return read._tag === "Fresh"
    ? O.match(attributionGap(missing), {
        onNone: () => read,
        onSome: (detail) =>
          Freshness.cases.Unknown.make({
            reason: "attribution-incomplete",
            asOf: O.some(read.asOf),
            detail: O.some(detail),
          }),
      })
    : read;
};

/**
 * Reduce an accounts report to the account-headroom parcel.
 *
 * **Details**
 *
 * Freshness has two levels. Each item carries its own (see
 * {@link accountHeadroomItems}). The envelope's describes the read itself:
 * `Fresh` when the poll or snapshot it served from is within 7 minutes,
 * `Unknown{stale}` when that report is older (a cached reading served without
 * a refresh, or after a failed live poll), and `Unknown{attribution-incomplete}` when an
 * expected provider produced no item or the provider listing itself failed.
 * The summary leads with the split, such
 * as `11 of 13 accounts fresh; 1 stale (grok-bot), 1 unreachable (codex)`,
 * then names the account to use first for each provider: the highest one in the
 * report's own ranking with a fresh reading and quota left.
 * At most `budget` items are kept, with an N-of-M receipt.
 *
 * **Example** (Reduce an empty report)
 *
 * ```ts
 * import { reduceAccountHeadroom } from "@beep/palantiri/AccountHeadroom"
 * import { AccountHeadroomInput, AccountsReportInput } from "@beep/palantiri/AccountHeadroom.models"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const now = DateTime.makeUnsafe("2026-10-14T12:00:00Z")
 * const report = AccountsReportInput.make({ schemaVersion: "accounts-status/v3", generatedAt: now, groups: [] })
 * const parcel = reduceAccountHeadroom(AccountHeadroomInput.make({ report, expectedProviders: O.some([]) }), now, 20)
 * console.log(parcel.freshness._tag) // "Fresh"
 * console.log(parcel.summary) // "0 of 0 accounts fresh"
 * ```
 *
 * @param input - The decoded accounts report and the expected providers.
 * @param now - The read time.
 * @param budget - The most items to keep.
 * @returns The parcel envelope.
 * @category mapping
 * @since 0.0.0
 */
export const reduceAccountHeadroom: {
  (now: DateTime.Utc, budget: ParcelBudget): (input: AccountHeadroomInput) => ParcelEnvelope;
  (input: AccountHeadroomInput, now: DateTime.Utc, budget: ParcelBudget): ParcelEnvelope;
} = dual(3, (input: AccountHeadroomInput, now: DateTime.Utc, budget: ParcelBudget): ParcelEnvelope => {
  const items = accountHeadroomItems(input.report, now);
  const missing = missingProviders(input, items);
  return makeParcelEnvelope(
    ParcelDraft.make({
      spec: AccountHeadroomSpec,
      readAt: now,
      freshness: envelopeFreshness(input, now, missing),
      summary: summarize(input.report, items, missing),
      items,
      budget,
    })
  );
});
