/**
 * Which GitHub identity the repo CLI's in-process GitHub client speaks as.
 *
 * **Details**
 *
 * GitHub GraphQL is a 5,000-point hourly budget per user, shared by every
 * session on the workstation account. A different identity has its own
 * budget: a personal token held in 1Password (`--token-ref op://…` or
 * `BEEP_GH_TOKEN_REF`), or a GitHub App installation token minted through
 * `@beep/github`'s `GitHubApp` (`BEEP_GH_APP_ID`,
 * `BEEP_GH_APP_INSTALLATION_ID`, `BEEP_GH_APP_KEY_REF`). Without either, the
 * client borrows the `gh` CLI login (`gh auth token`). Every token stays a
 * `Redacted` value inside this process; it is never printed or written.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual, pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as ChildProcess from "effect/process/ChildProcess"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import type { CommandFailedError, CommandOutputError } from "@beep/commands/Run"
import { Run } from "@beep/commands/Run"
import { Git } from "@beep/git/Git"
import { GitHubApp } from "@beep/github/GitHubApp"
import type { GitHubClientOptions } from "@beep/github/GitHubClient"
import { GitHubClient } from "@beep/github/GitHubClient"
import { Repo, RepoRef } from "@beep/github/Repo"
import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig"
import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../RepoCliId.ts"
import { GithubAppId, GithubInstallationId, GithubPrivateKeyRef, GithubTokenRef } from "./GithubIdentity.fields.ts"

const $I = $RepoCliId.create("internal/github/GithubIdentity")

const GITHUB_TOKEN_REF_ENV = "BEEP_GH_TOKEN_REF"

const GITHUB_APP_ENV = {
  appId: "BEEP_GH_APP_ID",
  installationId: "BEEP_GH_APP_INSTALLATION_ID",
  privateKeyRef: "BEEP_GH_APP_KEY_REF"
} as const

/**
 * **Example** (List the identity kinds)
 *
 * ```ts
 * import { GithubIdentityKind } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(GithubIdentityKind.literals) // ["gh-cli", "op-ref", "github-app"]
 * ```
 *
 * @category models
 */
export const GithubIdentityKind = LiteralKit(["gh-cli", "op-ref", "github-app"]).pipe(
  $I.annoteSchema("GithubIdentityKind", { description: "Which GitHub identity the in-process client uses." })
)

/**
 * @category models
 */
export type GithubIdentityKind = typeof GithubIdentityKind.Type

/**
 * A selected GitHub identity, holding references only, never a token.
 *
 * **Details**
 *
 * `tokenRef` is set for `op-ref`; `appId`, `installationId`, and
 * `privateKeyRef` are set for `github-app`. The private key and the token are
 * resolved from 1Password only when the client layer is built.
 *
 * **Example** (The default identity)
 *
 * ```ts
 * import { GithubIdentity } from "@beep/repo-cli/test/SharedInternals"
 * import * as O from "effect/Option"
 *
 * const identity = GithubIdentity.make({
 *   kind: "gh-cli",
 *   tokenRef: O.none(),
 *   appId: O.none(),
 *   installationId: O.none(),
 *   privateKeyRef: O.none()
 * })
 * console.log(identity.kind) // "gh-cli"
 * ```
 *
 * @category models
 */
export class GithubIdentity extends S.Opaque<GithubIdentity, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: GithubIdentityKind,
    tokenRef: S.Option(GithubTokenRef),
    appId: S.Option(GithubAppId),
    installationId: S.Option(GithubInstallationId),
    privateKeyRef: S.Option(GithubPrivateKeyRef)
  }).pipe($I.annoteSchema("GithubIdentity", { description: "A selected GitHub identity, as references only." }))
) {}

/**
 * The operator's own `gh` login (`gh auth token`, which also answers `GH_TOKEN`).
 *
 * **Example** (Read the identity kind)
 *
 * ```ts
 * import { GH_LOGIN_IDENTITY } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(GH_LOGIN_IDENTITY.kind) // "gh-cli"
 * ```
 *
 * @category constants
 */
export const GH_LOGIN_IDENTITY = GithubIdentity.make({
  kind: "gh-cli",
  tokenRef: O.none(),
  appId: O.none(),
  installationId: O.none(),
  privateKeyRef: O.none()
})

/**
 * Why a GitHub identity, token, or repository could not be resolved.
 *
 * **Example** (Recognize a missing token)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { GithubIdentityErrorReason } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(S.is(GithubIdentityErrorReason)("token-unavailable")) // true
 * ```
 *
 * @category errors
 */
export const GithubIdentityErrorReason = LiteralKit([
  "token-unavailable",
  "op-read-failed",
  "app-config",
  "app-token-failed",
  "repo-unknown"
]).pipe($I.annoteSchema("GithubIdentityErrorReason", { description: "Why a GitHub identity did not resolve." }))

/**
 * A GitHub identity, token, or repository failed to resolve. The message never
 * carries a token value.
 *
 * **Example** (Build an identity error)
 *
 * ```ts
 * import { GithubIdentityError } from "@beep/repo-cli/test/SharedInternals"
 *
 * const error = GithubIdentityError.make({ reason: "repo-unknown", message: "no origin remote" })
 * console.log(error.reason) // "repo-unknown"
 * ```
 *
 * @category errors
 */
export class GithubIdentityError extends S.TaggedError<GithubIdentityError, { readonly brand: unique symbol }>(
  $I`GithubIdentityError`
)(
  "GithubIdentityError",
  { reason: GithubIdentityErrorReason, message: S.String },
  $I.annoteError<GithubIdentityError>("GithubIdentityError", {
    description: "A GitHub identity, token, or repository failed to resolve."
  })
) {
  /** Process exit code reported when this error reaches the runtime boundary. */
  override readonly [Runtime.errorExitCode] = 1
}

const identityError = (reason: typeof GithubIdentityErrorReason.Type, message: string) =>
  GithubIdentityError.make({ reason, message })

/**
 * Choose the identity: an explicit token reference wins, then
 * `BEEP_GH_TOKEN_REF`, then a complete `BEEP_GH_APP_*` triple, then the `gh`
 * CLI login. A partial App triple is a configuration error, never a silent
 * fallback.
 *
 * - `explicitTokenRef` — The `--token-ref` flag value, if given.
 * - Result — The selected identity.
 *
 * **Example** (Select from an explicit reference)
 *
 * ```ts
 * import { selectGithubIdentity } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * console.log(Effect.isEffect(selectGithubIdentity(O.some("op://vault/item/token")))) // true
 * ```
 *
 * @category constructors
 */
export const selectGithubIdentity = Effect.fn("GithubIdentity.select")(function* (explicitTokenRef: O.Option<string>) {
  const envTokenRef = yield* configStringOption(GITHUB_TOKEN_REF_ENV)
  const tokenRef = pipe(
    explicitTokenRef,
    O.orElse(() => envTokenRef),
    O.map(Str.trim),
    O.filter(Str.isNonEmpty)
  )
  if (O.isSome(tokenRef)) {
    if (!S.is(GithubTokenRef)(tokenRef.value)) {
      return yield* identityError(
        "op-read-failed",
        `the GitHub token reference (--token-ref or ${GITHUB_TOKEN_REF_ENV}) must be an op://vault/item/[section/]field reference; a name with characters other than letters, digits, -, _, . and spaces goes by its 1Password ID`
      )
    }
    return GithubIdentity.make({
      kind: "op-ref",
      tokenRef,
      appId: O.none(),
      installationId: O.none(),
      privateKeyRef: O.none()
    })
  }
  const appId = yield* configStringOption(GITHUB_APP_ENV.appId)
  const installationRaw = yield* configStringOption(GITHUB_APP_ENV.installationId)
  const privateKeyRef = yield* configStringOption(GITHUB_APP_ENV.privateKeyRef)
  const present = A.filter([appId, installationRaw, privateKeyRef], O.isSome).length
  if (present === 0) {
    return GH_LOGIN_IDENTITY
  }
  const installationId = O.flatMap(installationRaw, (raw) => {
    const parsed = Number(Str.trim(raw))
    return Number.isSafeInteger(parsed) && parsed > 0 ? O.some(parsed) : O.none()
  })
  const validKeyRef = O.exists(privateKeyRef, S.is(GithubPrivateKeyRef))
  const validAppId = O.exists(appId, S.is(GithubAppId))
  if (present < 3 || O.isNone(installationId) || !validKeyRef || !validAppId) {
    return yield* identityError(
      "app-config",
      `a GitHub App identity needs ${GITHUB_APP_ENV.appId}, a numeric ${GITHUB_APP_ENV.installationId}, and ${GITHUB_APP_ENV.privateKeyRef} (an op:// reference to the PEM key)`
    )
  }
  return GithubIdentity.make({ kind: "github-app", tokenRef: O.none(), appId, installationId, privateKeyRef })
})

const secretReadFailure = (command: string, what: string, error: CommandFailedError | CommandOutputError): string =>
  error._tag === "CommandFailedError" && error.kind === "spawn"
    ? `could not run ${command} to read ${what}`
    : `${command} did not return ${what} (exit ${error.exitCode ?? "none"})`

const readSecretOutput = Effect.fn("GithubIdentity.readSecretOutput")(function* (
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  reason: typeof GithubIdentityErrorReason.Type,
  what: string
) {
  const value = yield* Run.text(ChildProcess.make(command, args, { cwd })).pipe(
    Effect.mapError((error) => identityError(reason, secretReadFailure(command, what, error)))
  )
  if (Str.isEmpty(value)) {
    return yield* identityError(reason, `${command} did not return ${what} (exit 0)`)
  }
  return Redacted.make(value)
})

const readOpReference = (reference: string, cwd: string, what: string) =>
  readSecretOutput("op", ["read", "--no-newline", reference], cwd, "op-read-failed", what)

/**
 * The `fetch` every client {@link layerGithubClientFor} builds sends its requests through.
 *
 * **Details**
 *
 * `Option.none()` (the default) leaves the `@beep/github` transport on the
 * global `fetch`. A suite that drives a command end to end provides a recording
 * fake here instead of patching the global; an explicit `options.fetch` passed
 * to {@link layerGithubClientFor} still wins.
 *
 * **Example** (Read the default transport)
 *
 * ```ts
 * import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * console.log(O.isNone(Effect.runSync(Effect.service(GithubTransportFetch)))) // true
 * ```
 *
 * @category services
 */
export const GithubTransportFetch: Context.Reference<O.Option<typeof globalThis.fetch>> = Context.Reference(
  $I`GithubTransportFetch`,
  { defaultValue: O.none<typeof globalThis.fetch> }
)

/**
 * The identity to speak as and the working directory for its `gh`/`op` child processes.
 *
 * **Example** (Choose a working directory)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { GithubClientRequest, GithubIdentity } from "@beep/repo-cli/test/SharedInternals"
 *
 * const identity = GithubIdentity.make({
 *   kind: "gh-cli", tokenRef: O.none(), appId: O.none(),
 *   installationId: O.none(), privateKeyRef: O.none()
 * })
 * console.log(GithubClientRequest.make({ identity, cwd: "." }).cwd) // "."
 * ```
 *
 * @category models
 */
export class GithubClientRequest extends S.Opaque<GithubClientRequest, { readonly brand: unique symbol }>()(
  S.Struct({ identity: GithubIdentity, cwd: S.String }).pipe(
    $I.annoteSchema("GithubClientRequest", {
      description: "An identity and the working directory to resolve its token in."
    })
  )
) {}

/**
 * Build the `@beep/github` client layer for an identity.
 *
 * **Details**
 *
 * `gh-cli` reads `gh auth token`; `op-ref` reads the reference through the
 * PATH `op` shim; `github-app` reads the PEM key through `op` and mints an
 * installation token with `GitHubApp.clientLayer`, so the client carries the
 * App's own rate-limit budget. The `gh` and `op` reads run through
 * `@beep/commands` `Run.text`; a failure names the command and its exit code,
 * never the captured output.
 *
 * - `request` — The selected identity and the working directory for the `gh`/`op` child processes.
 * - `options` — Transport settings for the client (retry policy, base URL, `fetch`); the token comes from the identity.
 * - Result — A layer providing `GitHubClient`.
 *
 * **Example** (Build the default client layer)
 *
 * ```ts
 * import { GithubClientRequest, GithubIdentity, layerGithubClientFor } from "@beep/repo-cli/test/SharedInternals"
 * import * as O from "effect/Option"
 *
 * const identity = GithubIdentity.make({
 *   kind: "gh-cli",
 *   tokenRef: O.none(),
 *   appId: O.none(),
 *   installationId: O.none(),
 *   privateKeyRef: O.none()
 * })
 * console.log(typeof layerGithubClientFor(GithubClientRequest.make({ identity, cwd: process.cwd() }))) // "object"
 * ```
 *
 * @category layers
 */
export const layerGithubClientFor: {
  (
    request: GithubClientRequest,
    options?: Omit<GitHubClientOptions.Encoded, "token">
  ): Layer.Layer<GitHubClient, GithubIdentityError, ChildProcessSpawner.ChildProcessSpawner>
  (
    options?: Omit<GitHubClientOptions.Encoded, "token">
  ): (
    request: GithubClientRequest
  ) => Layer.Layer<GitHubClient, GithubIdentityError, ChildProcessSpawner.ChildProcessSpawner>
} = dual(
  (args) => P.hasProperty(args[0], "identity"),
  (
    { identity, cwd }: GithubClientRequest,
    options: Omit<GitHubClientOptions.Encoded, "token"> = {}
  ): Layer.Layer<GitHubClient, GithubIdentityError, ChildProcessSpawner.ChildProcessSpawner> =>
    Layer.unwrap(
      Effect.gen(function* () {
        const GithubTransportFetch1 = yield* GithubTransportFetch
        const base = O.match(GithubTransportFetch1, {
          onNone: () => options,
          onSome: (fetch) => ({ fetch, ...options })
        })
        if (identity.kind === "github-app") {
          const appId = yield* Effect.fromOption(identity.appId, () => identityError("app-config", "missing app id"))
          const installationId = yield* Effect.fromOption(identity.installationId, () =>
            identityError("app-config", "missing installation id")
          )
          const keyRef = yield* Effect.fromOption(identity.privateKeyRef, () =>
            identityError("app-config", "missing private key reference")
          )
          const privateKey = yield* readOpReference(keyRef, cwd, "the GitHub App private key")
          return GitHubApp.clientLayer({ appId, privateKey, installationId }, base).pipe(
            Layer.catchTag("GitHubAppError", (error) =>
              Layer.effect(
                GitHubClient,
                Effect.fail(
                  identityError("app-token-failed", `could not mint a GitHub App installation token: ${error.message}`)
                )
              )
            )
          )
        }
        const token =
          identity.kind === "op-ref"
            ? yield* readOpReference(
                O.getOrElse(identity.tokenRef, () => ""),
                cwd,
                "the GitHub token"
              )
            : yield* readSecretOutput("gh", ["auth", "token"], cwd, "token-unavailable", "a gh login token")
        return GitHubClient.layerFromToken({ ...base, token })
      })
    )
)

const remotePattern =
  /^(?:[^@/\s]+@[^:/\s]+:|ssh:\/\/[^/]+\/|https?:\/\/[^/]+\/)([^/?#\s]+)\/([^/?#\s]+?)(?:\.git)?\/?$/

/**
 * Parse an `owner/repo` slug from a git remote URL.
 *
 * - `remote` — The remote URL.
 * - Result — The slug, or none for an unrecognised URL.
 *
 * **Example** (Parse SSH and HTTPS remotes)
 *
 * ```ts
 * import { repoSlugFromRemote } from "@beep/repo-cli/test/SharedInternals"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrElse(repoSlugFromRemote("https://github.com/beep-effect/beep-effect.git"), () => "")) // "beep-effect/beep-effect"
 * ```
 *
 * @category parsing
 */
export const repoSlugFromRemote = (remote: string): O.Option<string> =>
  pipe(
    Str.match(remotePattern)(Str.trim(remote)),
    O.flatMap((parts) =>
      O.zipWith(O.fromNullishOr(parts[1]), O.fromNullishOr(parts[2]), (owner, name) => `${owner}/${name}`)
    )
  )

/**
 * Resolve the repository the client acts on: `GH_REPO` when set, else the
 * `origin` remote of the checkout.
 *
 * - `cwd` — The checkout to read the remote from.
 * - Result — A layer providing `@beep/github`'s `Repo`.
 *
 * **Example** (Build the repository layer)
 *
 * ```ts
 * import { layerGithubRepoFor } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(typeof layerGithubRepoFor(process.cwd())) // "object"
 * ```
 *
 * @category layers
 */
export const layerGithubRepoFor = (
  cwd: string
): Layer.Layer<Repo, GithubIdentityError, ChildProcessSpawner.ChildProcessSpawner> =>
  Layer.unwrap(
    Effect.gen(function* () {
      const override = yield* configStringOption("GH_REPO")
      const slug = O.isSome(override)
        ? override
        : yield* Git.use((git) => git.remoteUrl(cwd)).pipe(
            Effect.provideServiceEffect(Git, Git.make),
            Effect.map(O.flatMap(repoSlugFromRemote)),
            Effect.orElseSucceed(O.none<string>)
          )
      const value = yield* Effect.fromOption(slug, () =>
        identityError("repo-unknown", "could not resolve the GitHub repository (set GH_REPO or an origin remote)")
      )
      const ref = yield* RepoRef.parse(value).pipe(
        Effect.mapError(() => identityError("repo-unknown", `"${value}" is not an owner/repo slug`))
      )
      return Repo.layer(ref)
    })
  )
