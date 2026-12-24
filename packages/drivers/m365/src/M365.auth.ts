/**
 * Microsoft Graph token acquisition for the Microsoft 365 driver: the
 * delegated lane below, and the app-only lane (`M365Auth.makeAppOnlyLayer`,
 * client-credentials against Graph `/.default`, certificate-first).
 *
 * **Details**
 *
 * The delegated lane is a public client of `@azure/msal-node`. It refreshes the
 * token of the one account in the MSAL token cache and never signs a user in: a
 * cache without an account fails as `"auth"`. The cache is persisted encrypted
 * via `@azure/msal-node-extensions` when `tokenCachePath` is configured (DPAPI /
 * Keychain / libsecret). That extension is an optional peer
 * dependency the host installs; `MsalNodeExtensions` below is the package-private
 * surface the driver relies on, so no ambient module declaration shadows the real
 * package types in any host program.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $M365Id } from "@beep/identity";
import { getSomesStruct } from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as S from "effect/Schema";
import {
  M365AppOnlyCredential,
  m365AppOnlyScope,
  ResolvedM365Config,
  resolveM365AppOnlyAuthority,
  resolveM365Config,
} from "./M365.config.ts";
import { M365Error } from "./M365.errors.ts";
import type {
  AccountInfo,
  AuthenticationResult,
  ConfidentialClientApplication,
  Configuration,
  PublicClientApplication,
} from "@azure/msal-node";
import type { M365AppOnlyConfigInput, M365ConfigInput } from "./M365.config.ts";

const $I = $M365Id.create("M365.auth");

type ICachePlugin = NonNullable<NonNullable<Configuration["cache"]>["cachePlugin"]>;

// decision: msal-extensions-loaded-unresolved
const MSAL_NODE_EXTENSIONS_SPECIFIER = "@azure/msal-node-extensions";

interface MsalPersistence {
  readonly load: () => Promise<string | null>;
  readonly save: (contents: string) => Promise<void>;
}

interface MsalNodeExtensions {
  readonly DataProtectionScope: {
    readonly CurrentUser: "CurrentUser";
    readonly LocalMachine: "LocalMachine";
  };
  readonly PersistenceCachePlugin: new (persistence: MsalPersistence) => ICachePlugin;
  readonly PersistenceCreator: {
    readonly createPersistence: (config: {
      readonly accountName?: string;
      readonly cachePath?: string;
      readonly dataProtectionScope?: "CurrentUser" | "LocalMachine";
      readonly serviceName?: string;
      readonly usePlaintextFileOnLinux?: boolean;
    }) => Promise<MsalPersistence>;
  };
}

const loadMsalNodeExtensions = (): Promise<MsalNodeExtensions> =>
  import(MSAL_NODE_EXTENSIONS_SPECIFIER) as Promise<MsalNodeExtensions>;

const PublicClientApplicationFromSelf = S.declare((u: unknown): u is PublicClientApplication => P.isObject(u)).pipe(
  $I.annoteSchema("PublicClientApplicationFromSelf", {
    description:
      "In-process MSAL PublicClientApplication handle carried through the auth runtime. MSAL is imported dynamically, so no static constructor exists for S.instanceOf; the handle is never decoded from external input.",
  })
);

class M365AuthRuntime extends S.Opaque<M365AuthRuntime, { readonly brand: unique symbol }>()(
  S.Struct({
    pca: PublicClientApplicationFromSelf,
    resolved: ResolvedM365Config,
  }).pipe(
    $I.annoteSchema("M365AuthRuntime", {
      description: "In-process MSAL auth runtime: public client and resolved config.",
    })
  )
) {}

const importMsalNode = Effect.tryPromise({
  try: () => import("@azure/msal-node"),
  catch: (cause) => M365Error.fromReason("config", { cause }),
});

const nullAuthenticationResultCause = { _tag: "NullAuthenticationResult" };
const ambiguousCachedAccountsCause = { _tag: "AmbiguousCachedAccounts" };

const requireAuthenticationResult = (
  result: AuthenticationResult | null
): Effect.Effect<AuthenticationResult, M365Error> =>
  pipe(
    O.fromNullishOr(result),
    O.match({
      onNone: () => M365Error.failEffectFromReason("auth", { cause: nullAuthenticationResultCause }),
      onSome: Effect.succeed,
    })
  );

const cachedAccount = (accounts: ReadonlyArray<AccountInfo>): Effect.Effect<O.Option<AccountInfo>, M365Error> =>
  A.length(accounts) > 1
    ? M365Error.failEffectFromReason("auth", { cause: ambiguousCachedAccountsCause })
    : Effect.succeed(A.head(accounts));

const buildPathCachePlugin = (resolved: ResolvedM365Config): Effect.Effect<O.Option<ICachePlugin>, M365Error> =>
  O.match(resolved.tokenCachePath, {
    onNone: () => Effect.succeed(O.none<ICachePlugin>()),
    onSome: (cachePath) =>
      Effect.tryPromise({
        try: loadMsalNodeExtensions,
        catch: (cause) => M365Error.fromReason("config", { cause }),
      }).pipe(
        Effect.flatMap((Ext) =>
          Effect.tryPromise({
            try: () =>
              Ext.PersistenceCreator.createPersistence({
                accountName: "beep-m365-token-cache",
                cachePath,
                dataProtectionScope: Ext.DataProtectionScope.CurrentUser,
                serviceName: "beep-m365",
                usePlaintextFileOnLinux: false,
              }).then((persistence) => O.some<ICachePlugin>(new Ext.PersistenceCachePlugin(persistence))),
            catch: (cause) => M365Error.fromReason("config", { cause }),
          })
        )
      ),
  });

const acquireToken = Effect.fn("M365Auth.acquireToken")(function* (
  runtime: M365AuthRuntime
): Effect.fn.Return<Redacted.Redacted<string>, M365Error> {
  const accounts = yield* Effect.tryPromise({
    try: () => runtime.pca.getTokenCache().getAllAccounts(),
    catch: (cause) => M365Error.fromReason("auth", { cause }),
  });
  const account = yield* cachedAccount(accounts);
  const result = yield* pipe(
    account,
    O.match({
      onNone: () => M365Error.failEffectFromReason("auth"),
      onSome: (account) =>
        Effect.tryPromise({
          try: () => runtime.pca.acquireTokenSilent({ account, scopes: [...runtime.resolved.scopes] }),
          catch: (cause) => M365Error.fromReason("auth", { cause }),
        }).pipe(Effect.flatMap(requireAuthenticationResult)),
    })
  );
  return Redacted.make(result.accessToken);
});

type ConfidentialClientAuth = Pick<NonNullable<Configuration["auth"]>, "clientCertificate" | "clientSecret">;

const confidentialClientAuth: (credential: M365AppOnlyCredential) => ConfidentialClientAuth =
  M365AppOnlyCredential.match({
    M365CertificateCredential: (credential) => ({
      clientCertificate: {
        privateKey: Redacted.value(credential.privateKey),
        thumbprintSha256: credential.thumbprintSha256,
      },
    }),
    M365ClientSecretCredential: (credential) => ({ clientSecret: Redacted.value(credential.clientSecret) }),
  });

const acquireAppOnlyToken = Effect.fn("M365Auth.acquireAppOnlyToken")(function* (
  cca: ConfidentialClientApplication,
  scope: string
): Effect.fn.Return<Redacted.Redacted<string>, M365Error> {
  const result = yield* Effect.tryPromise({
    try: () => cca.acquireTokenByClientCredential({ scopes: [scope] }),
    catch: (cause) => M365Error.fromReason("auth", { cause }),
  }).pipe(Effect.flatMap(requireAuthenticationResult));
  return Redacted.make(result.accessToken);
});

/**
 * The token-provider contract consumed by the {@link M365} service: a
 * re-runnable Effect yielding a redacted Graph access token.
 *
 * **Example** (Satisfy auth shape contract)
 *
 * ```ts
 * import type { M365AuthShape } from "@beep/m365"
 * import * as Effect from "effect/Effect";
 * import * as Redacted from "effect/Redacted";
 * const auth = { acquireToken: Effect.succeed(Redacted.make("token")) } satisfies M365AuthShape
 * console.log(auth)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export type M365AuthShape = {
  readonly acquireToken: Effect.Effect<Redacted.Redacted<string>, M365Error>;
};

/**
 * Delegated Microsoft Graph token provider service.
 *
 * **Example** (Create static token layer)
 *
 * ```ts
 * import { M365Auth } from "@beep/m365"
 * import * as Redacted from "effect/Redacted";
 * const layer = M365Auth.layerStatic(Redacted.make("graph-access-token"))
 * console.log(layer)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class M365Auth extends Context.Service<M365Auth, M365AuthShape>()($I`M365Auth`) {
  /**
   * Build a token provider that returns a fixed token. Use for tests or when an
   * external component already minted a delegated Graph token.
   *
   * **Example** (Build fixed token provider)
   *
   * ```ts
   * import { M365Auth } from "@beep/m365"
   * import * as Redacted from "effect/Redacted";
   * const layer = M365Auth.layerStatic(Redacted.make("graph-access-token"))
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly layerStatic = (token: Redacted.Redacted<string>): Layer.Layer<M365Auth> =>
    Layer.succeed(M365Auth, M365Auth.of({ acquireToken: Effect.succeed(token) }));

  /**
   * Build the live MSAL-backed token provider (silent refresh of the cached
   * account, with an encrypted cache when `tokenCachePath` is configured).
   *
   * **Example** (Build live MSAL layer)
   *
   * ```ts
   * import { M365Auth, M365ConfigInput } from "@beep/m365"
   *
   * const layer = M365Auth.makeLayer(
   *   M365ConfigInput.make({ tenantId: "common", clientId: "client-id" })
   * )
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeLayer = (config: M365ConfigInput): Layer.Layer<M365Auth, M365Error> =>
    Layer.effect(
      M365Auth,
      Effect.gen(function* () {
        const resolved = resolveM365Config(config);
        const Msal = yield* importMsalNode;
        const cachePlugin = yield* buildPathCachePlugin(resolved);
        const pca = new Msal.PublicClientApplication({
          auth: { authority: resolved.authority, clientId: resolved.clientId },
          cache: getSomesStruct({ cachePlugin }),
          system: {
            loggerOptions: {
              logLevel: Msal.LogLevel.Error,
              loggerCallback: () => {},
              piiLoggingEnabled: false,
            },
          },
        });
        return M365Auth.of({ acquireToken: acquireToken(M365AuthRuntime.make({ pca, resolved })) });
      })
    );

  /**
   * Build the live app-only token provider (client-credentials grant against
   * Graph `/.default`, certificate-first).
   *
   * **Details**
   *
   * There is no user, redirect or persisted cache on this lane; MSAL serves
   * `acquireToken` from its in-memory cache until the token nears expiry. The token's
   * reach is whatever the service principal has been assigned; for mailbox
   * access that should be an Exchange RBAC-for-Applications assignment scoped
   * to specific mailboxes, never a tenant-wide application permission.
   *
   * **Example** (Build app-only MSAL layer)
   *
   * ```ts
   * import { M365AppOnlyConfigInput, M365Auth, M365CertificateCredential } from "@beep/m365"
   * import * as Redacted from "effect/Redacted";
   * const layer = M365Auth.makeAppOnlyLayer(
   *   M365AppOnlyConfigInput.make({
   *     clientId: "client-id",
   *     credential: M365CertificateCredential.make({
   *       privateKey: Redacted.make("pem-private-key-from-a-protected-store"),
   *       thumbprintSha256: "AB12"
   *     }),
   *     tenantId: "tenant-id"
   *   })
   * )
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeAppOnlyLayer = (config: M365AppOnlyConfigInput): Layer.Layer<M365Auth, M365Error> =>
    Layer.effect(
      M365Auth,
      Effect.gen(function* () {
        const Msal = yield* importMsalNode;
        const cca = yield* Effect.try({
          try: () =>
            new Msal.ConfidentialClientApplication({
              auth: {
                authority: resolveM365AppOnlyAuthority(config),
                clientId: config.clientId,
                ...confidentialClientAuth(config.credential),
              },
              system: {
                loggerOptions: {
                  logLevel: Msal.LogLevel.Error,
                  loggerCallback: () => {},
                  piiLoggingEnabled: false,
                },
              },
            }),
          catch: (cause) => M365Error.fromReason("config", { cause }),
        });
        return M365Auth.of({ acquireToken: acquireAppOnlyToken(cca, m365AppOnlyScope(config.graphBaseUrl)) });
      })
    );
}
