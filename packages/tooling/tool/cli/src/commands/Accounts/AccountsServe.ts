/**
 * Loopback HTTP quota source for T3 Code.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { AccountHeadroomSpec, AccountsReportInput, accountHeadroomItems } from "@beep/palantiri";
import { failWithPrintedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Mac from "effect/crypto/Mac";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Response from "effect/http/HttpServerResponse";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { readAccountHeadroomSnapshot } from "../Palantiri/Palantiri.service.ts";
import type { HeadroomWindow } from "@beep/palantiri";
import type { AccountRanking } from "./Accounts.schemas.ts";

const $I = $RepoCliId.create("commands/Accounts/AccountsServe");

const QuotaWindow = S.Struct({
  id: S.NonEmptyString.check(S.isTrimmed()),
  kind: S.Literals(["session", "weekly", "monthly", "other"]),
  label: S.NonEmptyString.check(S.isTrimmed()),
  usedPercent: S.Finite.check(S.isBetween({ minimum: 0, maximum: 100 })),
  resetsAt: S.optionalKey(S.DateTimeUtcFromString),
}).pipe($I.annoteSchema("QuotaWindow", { description: "One T3 usage window with an optional reset instant." }));

const QuotaAccount = S.Struct({
  id: S.NonEmptyString.check(S.isTrimmed()),
  label: S.NonEmptyString.check(S.isTrimmed()),
  asOf: S.DateTimeUtcFromString,
  ageMs: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  windows: S.Array(QuotaWindow),
}).pipe($I.annoteSchema("QuotaAccount", { description: "Anonymous provider ordinal and age of the actual reading." }));

const HttpQuotaResponse = S.Struct({
  version: S.Literal(1),
  generatedAt: S.DateTimeUtcFromString,
  ageMs: S.Int,
  accounts: S.Array(QuotaAccount),
}).pipe($I.annoteSchema("HttpQuotaResponse", { description: "T3 HTTP quotas with snapshot and reading timestamps." }));

class AccountQuotas extends Context.Service<
  AccountQuotas,
  {
    readonly read: Effect.Effect<O.Option<typeof HttpQuotaResponse.Type>>;
  }
>()($I`AccountQuotas`) {}

const kinds = {
  session: "session",
  weekly: "weekly",
  "weekly-scoped": "weekly",
  cycle: "monthly",
  "cycle-scoped": "monthly",
} satisfies Record<HeadroomWindow["kind"], (typeof QuotaWindow.Type)["kind"]>;

const toWindow = (window: HeadroomWindow, index: number): typeof QuotaWindow.Type => ({
  id: `${window.kind}-${index + 1}`,
  kind: kinds[window.kind],
  label: O.match(window.scope, { onNone: () => window.kind, onSome: (scope) => Str.trim(`${window.kind} · ${scope}`) }),
  usedPercent: 100 - window.remainingPercent,
  ...O.match(window.resetsAt, { onNone: () => ({}), onSome: (resetsAt) => ({ resetsAt }) }),
});

const makeQuotas = Effect.fn("Accounts.makeQuotas")(function* (maxAgeMs: number) {
  const context = yield* Effect.context<Effect.Services<typeof readAccountHeadroomSnapshot>>();
  const read = Effect.gen(function* () {
    const snapshot = yield* readAccountHeadroomSnapshot;
    if (O.isNone(snapshot)) return O.none();
    const { generatedAt, groups, schemaVersion } = snapshot.value;
    const now = yield* DateTime.now;
    const age = (at: DateTime.Utc) => DateTime.toEpochMillis(now) - DateTime.toEpochMillis(at);
    const fresh = (ms: number) => ms >= 0 && ms <= maxAgeMs;
    const project = ({ usage, estimated }: AccountRanking) => {
      const { account, outcome } = usage;
      if (outcome._tag !== "Ok") return { estimated, usage };
      const observed = O.getOrElse(outcome.asOf, () => generatedAt);
      const windows = A.filter(
        outcome.windows,
        (window) => window.borrowedAt === undefined || window.borrowedAt.pipe(age, fresh)
      );
      const oldest = observed.pipe(age, fresh)
        ? A.reduce(windows, observed, (at, window) => DateTime.min(at, window.borrowedAt ?? at))
        : observed;
      return { estimated, usage: { account, outcome: { ...outcome, windows, asOf: O.some(oldest) } } };
    };
    const report = yield* S.decodeUnknownEffect(S.toType(AccountsReportInput))({
      schemaVersion,
      generatedAt,
      groups: A.map(groups, (group) => ({ rows: A.map(group.rows, project) })),
    });
    const ageMs = age(report.generatedAt);
    const accounts = fresh(ageMs)
      ? A.flatMap(accountHeadroomItems(report, now), (item) => {
          if (item.state !== "ok" || O.isNone(item.asOf) || A.isReadonlyArrayEmpty(item.windows)) return [];
          const asOf = item.asOf.value;
          const readingAge = age(asOf);
          if (!fresh(readingAge)) return [];
          return [
            {
              id: `${item.provider}-${item.account}`,
              label: `${item.provider} #${item.account} · ${Math.floor(readingAge / 1000)}s old`,
              asOf,
              ageMs: readingAge,
              windows: A.map(item.windows, toWindow),
            },
          ];
        })
      : [];
    return HttpQuotaResponse.makeOption({ version: 1, generatedAt: report.generatedAt, ageMs, accounts });
  }).pipe(Effect.provide(context), Effect.orElseSucceed(O.none<typeof HttpQuotaResponse.Type>));
  return AccountQuotas.of({ read });
});

const headers = { "cache-control": "no-store" };
const encodeQuota = Response.schemaJson(HttpQuotaResponse);
const encoder = new TextEncoder();

/**
 * Build the authenticated snapshot handler.
 *
 * **Example** (Construct a handler)
 *
 * ```ts
 * import { accountQuotaHandler } from "@beep/repo-cli/test/Accounts"
 * import * as Redacted from "effect/Redacted"
 *
 * const handler = accountQuotaHandler(Redacted.make("example"))(300000)
 * ```
 *
 * @param key - Bearer credential supplied by the server process.
 * @returns A handler factory taking the maximum age in milliseconds.
 * @category constructors
 * @since 0.0.0
 */
export const accountQuotaHandler = (key: Redacted.Redacted<string>) => (maxAgeMs: number) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (request.method !== "GET" || request.url !== "/usage") return Response.empty({ status: 404 });
    if (
      !Mac.timingSafeEqual(
        encoder.encode(request.headers.authorization ?? ""),
        encoder.encode(`Bearer ${Redacted.value(key)}`)
      )
    ) {
      return Response.empty({ status: 401, headers: { ...headers, "www-authenticate": "Bearer" } });
    }
    const result = yield* AccountQuotas.use((service) => service.read);
    if (O.isNone(result)) return Response.empty({ status: 503, headers });
    return yield* encodeQuota(result.value, {
      status: A.isReadonlyArrayEmpty(result.value.accounts) ? 503 : 200,
      headers,
    });
  }).pipe(Effect.provideServiceEffect(AccountQuotas, makeQuotas(maxAgeMs)));

/**
 * Serve anonymous account quotas on loopback.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { accountsServeCommand } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountsServeCommand.name) // "serve"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const accountsServeCommand = Command.make(
  "serve",
  {
    t3: Flag.Boolean("t3"),
    port: Flag.Int("port").pipe(Flag.withDefault(18518)),
    maxAge: Flag.Int("max-age").pipe(
      Flag.withDefault(Duration.toSeconds(AccountHeadroomSpec.freshnessBound)),
      Flag.withDescription("Maximum snapshot and reading age in seconds")
    ),
  },
  Effect.fn("Accounts.serve")(function* ({ t3, port, maxAge }) {
    if (!t3 || port < 1 || port > 65535 || maxAge < 1)
      return yield* failWithPrintedExit("Use --t3, a port from 1 to 65535 and a positive --max-age.");
    const key = yield* Config.Redacted("BEEP_ACCOUNTS_T3_KEY").pipe(Effect.option);
    if (O.isNone(key) || !/^[!-~]+$/.test(Redacted.value(key.value)))
      return yield* failWithPrintedExit("Set BEEP_ACCOUNTS_T3_KEY to a nonempty bearer token without whitespace.");
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const server = yield* BunHttpServer.make({ hostname: "127.0.0.1", port });
        yield* server.serve(accountQuotaHandler(key.value)(maxAge * 1000));
        return yield* Effect.never;
      })
    );
  })
).pipe(Command.withDescription("Serve the Palantiri snapshot as T3 HTTP quotas on loopback"));
