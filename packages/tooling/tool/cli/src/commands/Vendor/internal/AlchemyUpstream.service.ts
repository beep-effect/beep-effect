/**
 * What a repin asks upstream: the build registry for an address and an archive, Git for the head of `main` or of a
 * pull request, and GitHub for a full commit and the Distilled commit an Alchemy commit pins.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"

import { Git } from "@beep/git/Git"
import { DomainError, findRepoRoot } from "@beep/repo-utils"

import { $RepoCliId } from "../../../internal/RepoCliId.ts"
import type { PullRequestNumber } from "../Vendor.schemas.ts"
import { FullCommit } from "../Vendor.schemas.ts"
import { alchemyRepository, registry } from "./AlchemyVendor.rules.ts"

const $I = $RepoCliId.create("commands/Vendor/internal/AlchemyUpstream.service")

const github = "https://api.github.com/repos/alchemy-run/alchemy"
const busy = [500, 502, 503, 504]
const redirects = [301, 302, 307, 308]
const tries = 3
const reasons: Readonly<Record<number, string>> = {
  302: "Found",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  410: "Gone",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout"
}
const statusText = (status: number): string => Str.trimEnd(`HTTP ${status} ${reasons[status] ?? ""}`)

interface Answer {
  readonly status: number
  readonly location: O.Option<string>
  readonly body: Uint8Array
}

type Reply = Data.TaggedEnum<{
  readonly Unreachable: { readonly why: string }
  readonly Busy: { readonly status: number }
  readonly Redirect: { readonly status: number; readonly location: string }
  readonly NotFound: {}
  readonly Answered: { readonly status: number; readonly body: Uint8Array }
  readonly Refused: { readonly status: number }
}>
const Reply = Data.taggedEnum<Reply>()
type Handed = Data.TaggedEnum<{
  readonly Redirect: { readonly status: number; readonly location: string }
  readonly NotFound: {}
  readonly Answered: { readonly status: number; readonly body: Uint8Array }
}>
const Handed = Data.taggedEnum<Handed>()

const replyOf: (outcome: Result.Result<Answer, string>) => Reply = Result.match({
  onFailure: (why) => Reply.Unreachable({ why }),
  onSuccess: ({ status, location, body }) =>
    A.contains(busy, status)
      ? Reply.Busy({ status })
      : status === 404
        ? Reply.NotFound()
        : O.match(
            O.filter(location, () => A.contains(redirects, status)),
            {
              onSome: (target) => Reply.Redirect({ status, location: target }),
              onNone: () =>
                status >= 200 && status < 300 ? Reply.Answered({ status, body }) : Reply.Refused({ status })
            }
          )
})

const GithubCommit = S.Struct({ sha: FullCommit })
const GithubSubmodule = S.Struct({ type: S.Literal("submodule"), sha: FullCommit })
const decodeCommit = S.decodeUnknownEffect(S.fromJsonString(GithubCommit))
const decodeSubmodule = S.decodeUnknownEffect(S.fromJsonString(GithubSubmodule))
const githubHeaders = { accept: "application/vnd.github+json", "user-agent": "beep-repo-cli" }

/**
 * The upstream reads of a repin.
 *
 * @category services
 * @since 0.0.0
 */
export interface AlchemyUpstreamShape {
  readonly buildAddress: (build: {
    readonly name: string
    readonly commit: string
  }) => Effect.Effect<O.Option<string>, DomainError>
  readonly download: (archive: {
    readonly address: string
    readonly name: string
  }) => Effect.Effect<Uint8Array, DomainError>
  readonly mainCommit: Effect.Effect<string, DomainError>
  readonly pullRequestHead: (number: PullRequestNumber) => Effect.Effect<string, DomainError>
  readonly fullCommit: (commit: string) => Effect.Effect<string, DomainError>
  readonly distilledCommit: (commit: string) => Effect.Effect<O.Option<string>, DomainError>
}

/**
 * The build registry, Git and GitHub, as a repin reads them.
 *
 * **Details**
 *
 * A request the registry answers with HTTP 500, 502, 503 or 504, or that does not reach it, is asked again up to three
 * times, two seconds longer apart each time. An address waits a minute at most and an archive five.
 *
 * **Example** (Read the head of main)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { AlchemyUpstream } from "@beep/repo-cli/test/Vendor"
 *
 * const head = AlchemyUpstream.use((upstream) => upstream.mainCommit)
 * console.log(Effect.isEffect(head)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class AlchemyUpstream extends Context.Service<AlchemyUpstream, AlchemyUpstreamShape>()($I`AlchemyUpstream`) {
  static readonly layer = Layer.effect(
    AlchemyUpstream,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const git = yield* Git
      const files = yield* FileSystem.FileSystem
      const root = findRepoRoot().pipe(
        Effect.provideService(FileSystem.FileSystem, files),
        Effect.mapError(DomainError.newCauseMessage("No repository root was found"))
      )
      const once = ({
        address,
        follow,
        timeout,
        headers
      }: {
        readonly address: string
        readonly follow: boolean
        readonly timeout: Duration.Duration
        readonly headers: Readonly<Record<string, string>>
      }): Effect.Effect<Result.Result<Answer, string>> =>
        client.get(address, { headers }).pipe(
          Effect.flatMap((response) =>
            Effect.map(response.arrayBuffer, (body): Answer => ({
              status: response.status,
              location: O.fromNullishOr(response.headers.location),
              body: new Uint8Array(body)
            }))
          ),
          Effect.provideService(FetchHttpClient.RequestInit, follow ? {} : { redirect: "manual" }),
          Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail("timed out") }),
          Effect.map(Result.succeed),
          Effect.catch((failure) => Effect.succeed(Result.fail(Formatter.format(failure))))
        )
      const asked = Effect.fnUntraced(function* (request: {
        readonly what: string
        readonly address: string
        readonly follow: boolean
        readonly timeout: Duration.Duration
        readonly headers: Readonly<Record<string, string>>
        readonly attempt: number
      }): Effect.fn.Return<Handed, DomainError> {
        const { what, address, attempt } = request
        const outcome = yield* once(request)
        const again = ({ said, last }: { readonly said: string; readonly last: string }) =>
          attempt === tries
            ? Effect.fail(DomainError.newMessage(last))
            : Console.error(`  ${what}: ${address} answered ${said}; asking again (${attempt + 1} of ${tries})`).pipe(
                Effect.andThen(Effect.sleep(Duration.times(Duration.seconds(2), attempt))),
                Effect.andThen(asked({ ...request, attempt: attempt + 1 }))
              )
        return yield* Reply.$match(replyOf(outcome), {
          Unreachable: ({ why }): Effect.Effect<Handed, DomainError> =>
            again({ said: why, last: `${what}: ${address} could not be reached, ${attempt} times: ${why}` }),
          Busy: ({ status }): Effect.Effect<Handed, DomainError> =>
            again({
              said: `HTTP ${status}`,
              last: `${what}: ${address} answered ${statusText(status)}, ${tries} times`
            }),
          Refused: ({ status }): Effect.Effect<Handed, DomainError> =>
            Effect.fail(DomainError.newMessage(`${what}: ${address} answered ${statusText(status)}`)),
          Redirect: ({ status, location }): Effect.Effect<Handed, DomainError> =>
            Effect.succeed(Handed.Redirect({ status, location })),
          NotFound: (): Effect.Effect<Handed, DomainError> => Effect.succeed(Handed.NotFound()),
          Answered: ({ status, body }): Effect.Effect<Handed, DomainError> =>
            Effect.succeed(Handed.Answered({ status, body }))
        })
      })
      const answered = Effect.fnUntraced(function* (request: {
        readonly what: string
        readonly address: string
        readonly headers: Readonly<Record<string, string>>
      }): Effect.fn.Return<O.Option<Uint8Array>, DomainError> {
        const reply = yield* asked({ ...request, follow: true, timeout: Duration.minutes(5), attempt: 1 })
        return yield* Handed.$match(reply, {
          NotFound: () => Effect.succeedNone,
          Answered: ({ body }) => Effect.succeedSome(body),
          Redirect: ({ status }) =>
            Effect.fail(DomainError.newMessage(`${request.what}: ${request.address} answered ${statusText(status)}`))
        })
      })
      const buildAddress: AlchemyUpstreamShape["buildAddress"] = Effect.fn("RepoCli.Vendor.buildAddress")(function* ({
        name,
        commit
      }) {
        const address = `${registry}/${name}/${commit}`
        const reply = yield* asked({
          what: name,
          address,
          follow: false,
          timeout: Duration.minutes(1),
          headers: {},
          attempt: 1
        })
        return yield* Handed.$match(reply, {
          Redirect: ({ location }) =>
            Effect.succeedSome(Str.startsWith("/")(location) ? `${registry}${location}` : location),
          NotFound: () => Effect.succeedNone,
          Answered: () => Effect.fail(DomainError.newMessage(`${name}: ${address} did not redirect to an archive`))
        })
      })
      const download: AlchemyUpstreamShape["download"] = Effect.fn("RepoCli.Vendor.download")(function* ({
        address,
        name
      }) {
        const body = yield* answered({ what: name, address, headers: {} })
        return yield* Effect.fromOption(body, () =>
          DomainError.newMessage(`${name}: ${address} answered ${statusText(404)}`)
        )
      })
      const advertised = Effect.fnUntraced(function* (ref: string): Effect.fn.Return<string, DomainError> {
        const cwd = yield* root
        const entries = yield* git
          .lsRemote(cwd, `${alchemyRepository}.git`, { patterns: [ref] })
          .pipe(Effect.mapError(DomainError.newCauseMessage(`Failed to ask ${alchemyRepository} for ${ref}`)))
        return yield* Effect.fromOption(
          O.map(
            A.findFirst(entries, (entry) => entry.ref === ref),
            (entry) => entry.sha
          ),
          () => DomainError.newMessage(`${alchemyRepository} advertises no ${ref}`)
        )
      })
      const mainCommit: AlchemyUpstreamShape["mainCommit"] = advertised("refs/heads/main")
      const pullRequestHead: AlchemyUpstreamShape["pullRequestHead"] = (number) =>
        advertised(`refs/pull/${number}/head`)
      const fullCommit: AlchemyUpstreamShape["fullCommit"] = Effect.fn("RepoCli.Vendor.fullCommit")(function* (commit) {
        const address = `${github}/commits/${commit}`
        const body = yield* answered({ what: `commit ${commit}`, address, headers: githubHeaders })
        const text = yield* Effect.fromOption(body, () =>
          DomainError.newMessage(`${alchemyRepository} has no commit ${commit}`)
        )
        const found = yield* decodeCommit(new TextDecoder().decode(text)).pipe(
          Effect.mapError(DomainError.newCauseMessage(`GitHub's answer for commit ${commit} is not a commit`))
        )
        return found.sha
      })
      const distilledCommit: AlchemyUpstreamShape["distilledCommit"] = Effect.fn("RepoCli.Vendor.distilledCommit")(
        function* (commit) {
          const address = `${github}/contents/submodules/distilled?ref=${commit}`
          const body = yield* answered({ what: `submodules/distilled at ${commit}`, address, headers: githubHeaders })
          return yield* Effect.transposeOption(
            O.map(body, (text) =>
              decodeSubmodule(new TextDecoder().decode(text)).pipe(
                Effect.mapBoth({
                  onSuccess: (found) => found.sha,
                  onFailure: DomainError.newCauseMessage(`submodules/distilled at ${commit} is not a submodule`)
                })
              )
            )
          )
        }
      )
      return AlchemyUpstream.of({ buildAddress, download, mainCommit, pullRequestHead, fullCommit, distilledCommit })
    })
  )
}
