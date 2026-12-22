/**
 * Loopback HTTP quota source for T3 Code.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { AccountHeadroomSpec } from "@beep/palantiri";
import { failWithPrintedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Response from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as S from "effect/Schema";
import { HttpQuotaResponse } from "./AccountsServe.schemas.ts";
import { AccountQuotas } from "./AccountsServe.service.ts";

/**
 * Loopback bind address and request limits for the T3 quota listener.
 *
 * **Example** (Inspect the idle timeout in seconds)
 *
 * ```ts
 * import { accountQuotaListener } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountQuotaListener.idleTimeout) // 10
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const accountQuotaListener = Object.freeze({ hostname: "127.0.0.1", idleTimeout: 10, maxRequestBodySize: 1024 });

const headers = { "cache-control": "no-store" };
const encodeQuota = Response.schemaJson(HttpQuotaResponse);

const isBearer = S.is(S.String.check(S.isPattern(/^(?!.*op:\/\/)[!-~]{32,}$/i)));
const badProjection = Effect.logError("Account quota projection failed validation").pipe(
  Effect.as(Response.empty({ status: 500, headers }))
);
const timedOut = Response.empty({ status: 504, headers });
/**
 * Handle a T3 quota request using the listener's authenticated reader.
 *
 * **Example** (Use accountQuotaHandler)
 *
 * ```ts
 * import { accountQuotaHandler } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(typeof accountQuotaHandler)
 * ```
 *
 * @param quotas - Authenticated snapshot reader shared by the listener.
 * @returns An HTTP response effect for the current request.
 * @category constructors
 * @since 0.0.0
 */
export const accountQuotaHandler = Effect.fn("Accounts.accountQuotaHandler")(
  function* (quotas: typeof AccountQuotas.Service) {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (request.method !== "GET" || request.url !== "/usage") return Response.empty({ status: 404 });
    const authorized = yield* quotas.authorized(request.headers.authorization ?? "");
    if (!authorized) return Response.empty({ status: 401, headers: { ...headers, "www-authenticate": "Bearer" } });
    const result = yield* quotas.read;
    if (O.isNone(result)) return Response.empty({ status: 503, headers });
    return yield* encodeQuota(result.value, {
      status: A.isReadonlyArrayEmpty(result.value.accounts) ? 503 : 200,
      headers,
    });
  },
  Effect.catchTag("SchemaError", () => badProjection),
  Effect.interruptible,
  Effect.timeoutOrElse({ duration: "8 seconds", orElse: () => Effect.succeed(timedOut) })
);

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
    t3: Flag.Boolean("t3").pipe(Flag.withDefault(false)),
    port: Flag.Int("port").pipe(
      Flag.withSchema(S.Int.check(S.isBetween({ minimum: 1, maximum: 65535 }))),
      Flag.withDefault(18518)
    ),
    maxAge: Flag.Int("max-age").pipe(
      Flag.withSchema(S.Int.check(S.isGreaterThanOrEqualTo(1))),
      Flag.withDefault(Duration.toSeconds(AccountHeadroomSpec.freshnessBound)),
      Flag.withDescription("Maximum snapshot and reading age in seconds")
    ),
  },
  Effect.fn("Accounts.serve")(function* ({ t3, port, maxAge }) {
    if (!t3) return yield* failWithPrintedExit("Use --t3 to serve T3 account quotas.");
    const key = yield* Config.Redacted("BEEP_ACCOUNTS_T3_KEY").pipe(Effect.option);
    if (O.isNone(key) || !key.value.pipe(Redacted.value, isBearer))
      return yield* failWithPrintedExit(
        "Set BEEP_ACCOUNTS_T3_KEY to a resolved bearer token of at least 32 printable ASCII characters without whitespace."
      );
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const layer = AccountQuotas.layer(key.value)(Duration.seconds(maxAge));
        const services = yield* Layer.build(layer);
        const server = yield* BunHttpServer.make({
          ...accountQuotaListener,
          port,
        });
        yield* server.serve(accountQuotaHandler(Context.get(services, AccountQuotas)));
        return yield* Effect.never;
      })
    );
  })
).pipe(Command.withDescription("Serve the Palantiri snapshot as T3 HTTP quotas on loopback"));
