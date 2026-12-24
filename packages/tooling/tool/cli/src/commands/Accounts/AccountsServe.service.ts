/**
 * Loopback HTTP quota source for T3 Code.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { AccountsReportInput, accountHeadroomItems } from "@beep/palantiri";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Mac from "effect/crypto/Mac";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { readAccountHeadroomSnapshot } from "../Palantiri/Palantiri.service.ts";
import { AccountUsageOutcome, windowResetSince } from "./Accounts.schemas.ts";
import { HttpQuotaResponse, QuotaAccount, QuotaWindow } from "./AccountsServe.schemas.ts";
import type { HeadroomWindow } from "@beep/palantiri";
import type { AccountRanking } from "./Accounts.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/AccountsServe.service");
/**
 * Authenticated reader for one loopback listener.
 *
 * **Example** (Use AccountQuotas)
 *
 * ```ts
 * import { AccountQuotas } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(AccountQuotas.key)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class AccountQuotas extends Context.Service<
  AccountQuotas,
  {
    readonly authorized: (header: string) => Effect.Effect<boolean>;
    readonly read: Effect.Effect<O.Option<HttpQuotaResponse>, S.SchemaError>;
  }
>()($I`AccountQuotas`) {
  /**
   * Build a quota reader and hash its bearer credential once per listener.
   *
   * **Example** (Limit readings to five minutes)
   *
   * ```ts
   * import { AccountQuotas } from "@beep/repo-cli/test/Accounts"
   * import * as Duration from "effect/Duration"
   * import * as Redacted from "effect/Redacted"
   *
   * const layer = AccountQuotas.layer(Redacted.make("example"))(Duration.minutes(5))
   * ```
   *
   * @param key - Resolved bearer credential.
   * @param maxAge - Oldest accepted snapshot or observation.
   * @returns A layer shared by all requests on the listener.
   * @category layers
   * @since 0.0.0
   */
  static readonly layer = (key: Redacted.Redacted<string>) => (maxAge: Duration.Duration) =>
    Layer.effect(AccountQuotas, makeQuotas(key, maxAge)).pipe(Layer.provide(Digest.layerWebCrypto));
}
const kinds = {
  session: "session",
  weekly: "weekly",
  "weekly-scoped": "weekly",
  cycle: "monthly",
  "cycle-scoped": "monthly",
} satisfies Record<HeadroomWindow["kind"], QuotaWindow["kind"]>;

const scopeId = flow(Str.trim, Str.replaceAll("%", "%25"), Str.replaceAll("#", "%23"));

const toWindows = (windows: ReadonlyArray<HeadroomWindow>) =>
  A.mapAccum(windows, HashMap.empty<string, number>(), (counts, window) => {
    const base = O.match(window.scope, {
      onNone: () => window.kind,
      onSome: (scope) => `${window.kind}:${scopeId(scope)}`,
    });
    const count = O.getOrElse(HashMap.get(counts, base), () => 0) + 1;
    return [
      HashMap.set(counts, base, count),
      QuotaWindow.make({
        id: count === 1 ? base : `${base}#${count}`,
        kind: kinds[window.kind],
        label: O.match(window.scope, {
          onNone: () => window.kind,
          onSome: (scope) => Str.trim(`${window.kind} · ${scope}`),
        }),
        usedPercent: 100 - window.remainingPercent,
        resetsAt: window.resetsAt,
      }),
    ];
  })[1];

const decodeReport = S.decodeUnknownEffect(S.toType(AccountsReportInput));

const makeQuotas = Effect.fn("Accounts.makeQuotas")(function* (
  key: Redacted.Redacted<string>,
  maxAge: Duration.Duration
) {
  const fresh = Duration.between({ minimum: Duration.zero, maximum: maxAge });
  const digest = yield* Digest.Digest;
  const encoder = new TextEncoder();
  const hash = (value: string) => digest.digest(Digest.sha256, encoder.encode(value));
  const expected = yield* hash(`Bearer ${Redacted.value(key)}`);
  const authorized = Effect.fn("Accounts.authorized")(function* (header: string) {
    const presented = yield* hash(header);
    return Mac.timingSafeEqual(expected, presented);
  });
  const context = yield* Effect.context<Effect.Services<typeof readAccountHeadroomSnapshot>>();
  const read = Effect.gen(function* () {
    const snapshot = yield* readAccountHeadroomSnapshot;
    if (O.isNone(snapshot)) return O.none();
    const { generatedAt, groups, schemaVersion } = snapshot.value;
    const now = yield* DateTime.now;
    const age = DateTime.distance(now);
    const project = ({ usage, estimated }: AccountRanking) => {
      const { account, outcome } = usage;
      if (!AccountUsageOutcome.guards.Ok(outcome)) return { estimated, usage };
      const polled = O.getOrElse(usage.polledAt, () => O.getOrElse(outcome.asOf, () => generatedAt));
      const observed = O.getOrElse(outcome.asOf, () => polled);
      const eligible = polled.pipe(age, fresh) && observed.pipe(age, fresh);
      const windows = A.filter(
        outcome.windows,
        (window) =>
          (P.isUndefined(window.borrowedAt) || window.borrowedAt.pipe(age, fresh)) &&
          !windowResetSince(window, observed, now)
      );
      const oldest = eligible
        ? A.reduce(windows, DateTime.min(polled, observed), (at, window) =>
            P.isUndefined(window.borrowedAt) ? at : DateTime.min(at, window.borrowedAt)
          )
        : observed;
      return {
        estimated,
        usage: { account, outcome: { ...outcome, windows: eligible ? windows : [], asOf: O.some(oldest) } },
      };
    };
    const report = yield* decodeReport({
      schemaVersion,
      generatedAt,
      groups: A.map(groups, (group) => ({ rows: A.map(group.rows, project) })),
    });
    const snapshotAge = age(report.generatedAt);
    const accounts = fresh(snapshotAge)
      ? A.flatMap(accountHeadroomItems(report, now), (item) => {
          if (item.state !== "ok" || O.isNone(item.asOf) || A.isReadonlyArrayEmpty(item.windows)) return [];
          const asOf = item.asOf.value;
          const readingAge = age(asOf);
          return [
            QuotaAccount.make({
              id: `${item.provider}-${item.account}`,
              label: `${item.provider} #${item.account} · as of ${DateTime.formatIso(asOf)}`,
              asOf,
              ageMs: Duration.toMillis(readingAge),
              windows: toWindows(item.windows),
            }),
          ];
        })
      : [];
    const response = HttpQuotaResponse.make({
      generatedAt: report.generatedAt,
      ageMs: Duration.toMillis(snapshotAge),
      accounts,
    });
    return O.some(response);
  }).pipe(Effect.provide(context));
  return AccountQuotas.of({ read, authorized });
});
