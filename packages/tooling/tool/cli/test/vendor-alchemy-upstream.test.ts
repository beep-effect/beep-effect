import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as N from "effect/Number"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as Str from "effect/String"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as TestClock from "effect/testing/TestClock"
import * as TestConsole from "effect/testing/TestConsole"

import { Git, GitCommandError, LsRemoteEntry } from "@beep/git/Git"
import type { AlchemyUpstreamShape } from "@beep/repo-cli/test/Vendor"
import { AlchemyUpstream, writeJson } from "@beep/repo-cli/test/Vendor"
import type { DomainError } from "@beep/repo-utils"

import { DISTILLED, PINNED, failureMessage, isText } from "./support/VendorAlchemy.ts"

interface Answer {
  readonly kind: "answer"
  readonly status: number
  readonly body?: string
  readonly location?: string
}

type Reply = Answer | { readonly kind: "unreachable" } | { readonly kind: "silent" }

interface Asked {
  readonly url: string
  readonly redirect: string
  readonly accept: O.Option<string>
}

interface Remote {
  readonly entries: ReadonlyArray<LsRemoteEntry>
  readonly fails: boolean
}

const answer = (status: number, rest: Omit<Answer, "kind" | "status"> = {}): Reply => ({
  kind: "answer",
  status,
  ...rest
})
const unreachable: Reply = { kind: "unreachable" }
const silent: Reply = { kind: "silent" }
const registry = "https://pkg.alchemy.run"
const github = "https://api.github.com/repos/alchemy-run/alchemy"
const repository = "https://github.com/alchemy-run/alchemy"
const archive = `${registry}/alchemy/-/alchemy-2.0.0-beta.2.tgz`
const noRemote: Remote = { entries: [], fails: false }

const replied = (reply: Reply, request: HttpClientRequest.HttpClientRequest) =>
  reply.kind === "answer"
    ? Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(reply.body ?? null, {
            status: reply.status,
            headers: R.getSomes({ location: O.fromUndefinedOr(reply.location) })
          })
        )
      )
    : reply.kind === "unreachable"
      ? Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, description: "connection refused" })
          })
        )
      : Effect.never

const upstreamOf = Effect.fnUntraced(function* ({
  replies,
  remote = noRemote
}: {
  readonly replies: ReadonlyArray<Reply>
  readonly remote?: Remote
}) {
  const asked = yield* Ref.make<ReadonlyArray<Asked>>([])
  const listed = yield* Ref.make<ReadonlyArray<readonly [string, ReadonlyArray<string>]>>([])
  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const init = yield* Effect.serviceOption(FetchHttpClient.RequestInit)
      const before = yield* Ref.getAndUpdate(
        asked,
        A.append({
          url: url.toString(),
          redirect: O.getOrElse(
            O.flatMapNullishOr(init, (one) => one.redirect),
            () => "follow"
          ),
          accept: O.fromUndefinedOr(request.headers.accept)
        })
      )
      const reply = O.getOrThrow(A.get(replies, N.min(A.length(before), A.length(replies) - 1)))
      return yield* replied(reply, request)
    })
  )
  const git = Git.layerTest({
    lsRemote: (_cwd, address, options) =>
      Ref.update(listed, A.append([address, options?.patterns ?? []] as const)).pipe(
        Effect.andThen(
          remote.fails
            ? Effect.fail(
                GitCommandError.make({ kind: "failed", args: ["ls-remote"], cwd: "/repo", stderr: "no network" })
              )
            : Effect.succeed(remote.entries)
        )
      )
  })
  const services = yield* Layer.build(
    AlchemyUpstream.layer.pipe(Layer.provide([Layer.succeed(HttpClient.HttpClient, client), git, NodeFileSystem.layer]))
  )
  return { upstream: Context.get(services, AlchemyUpstream), asked, listed }
})

const settled = Effect.fnUntraced(function* <A>(asked: Effect.Effect<A, DomainError>) {
  const fiber = yield* Effect.forkChild(Effect.exit(asked))
  yield* TestClock.adjust("30 minutes")
  return yield* Fiber.join(fiber)
})

const ask = Effect.fnUntraced(
  function* <A>({
    replies,
    remote,
    use
  }: {
    readonly replies: ReadonlyArray<Reply>
    readonly remote?: Remote
    readonly use: (upstream: AlchemyUpstreamShape) => Effect.Effect<A, DomainError>
  }) {
    const { upstream, asked, listed } = yield* upstreamOf({ replies, ...(remote === undefined ? {} : { remote }) })
    const exit = yield* settled(use(upstream))
    const printed = yield* TestConsole.errorLines
    const requests = yield* Ref.get(asked)
    const lookups = yield* Ref.get(listed)
    return { exit, asked: requests, listed: lookups, errors: A.filter(printed, isText) }
  },
  Effect.provideServiceEffect(Console.Console, TestConsole.make)
)

const buildOf = (replies: ReadonlyArray<Reply>) =>
  ask({ replies, use: (upstream) => upstream.buildAddress({ name: "alchemy", commit: PINNED }) })

const downloadOf = (replies: ReadonlyArray<Reply>) =>
  ask({ replies, use: (upstream) => upstream.download({ address: archive, name: "alchemy" }) })

describe("vendor alchemy upstream", () => {
  describe("build addresses", () => {
    it.effect("asks the registry without following redirects and reads a relative redirect", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* buildOf([answer(302, { location: "/alchemy/-/alchemy-2.0.0-beta.2.tgz" })])
        expect(exit).toStrictEqual(Exit.succeed(O.some(archive)))
        expect(asked).toEqual([{ url: `${registry}/alchemy/${PINNED}`, redirect: "manual", accept: O.none() }])
      })
    )

    it.effect("keeps an absolute redirect as it is", () =>
      Effect.gen(function* () {
        const { exit } = yield* buildOf([answer(307, { location: archive })])
        expect(exit).toStrictEqual(Exit.succeed(O.some(archive)))
      })
    )

    it.effect("answers nothing for a build the registry does not have", () =>
      Effect.gen(function* () {
        const { exit } = yield* buildOf([answer(404)])
        expect(exit).toStrictEqual(Exit.succeed(O.none()))
      })
    )

    const refused: ReadonlyArray<readonly [string, Reply, string]> = [
      [
        "an answer that is not a redirect",
        answer(200, { body: "{}" }),
        `alchemy: ${registry}/alchemy/${PINNED} did not redirect to an archive`
      ],
      [
        "a location on an answer that is not a redirect",
        answer(201, { location: archive }),
        `alchemy: ${registry}/alchemy/${PINNED} did not redirect to an archive`
      ],
      ["a redirect without a location", answer(301), `alchemy: ${registry}/alchemy/${PINNED} answered HTTP 301`],
      ["a refusal", answer(403), `alchemy: ${registry}/alchemy/${PINNED} answered HTTP 403 Forbidden`],
      ["a status without a reason", answer(418), `alchemy: ${registry}/alchemy/${PINNED} answered HTTP 418`]
    ]

    for (const [title, reply, message] of refused) {
      it.effect(`fails on ${title} without asking again`, () =>
        Effect.gen(function* () {
          const { exit, asked } = yield* buildOf([reply])
          expect(failureMessage(exit)).toBe(message)
          expect(A.length(asked)).toBe(1)
        })
      )
    }
  })

  describe("asking again", () => {
    it.effect("asks a busy registry again after a pause and takes the next answer", () =>
      Effect.gen(function* () {
        const { exit, asked, errors } = yield* buildOf([answer(503), answer(302, { location: archive })])
        expect(exit).toStrictEqual(Exit.succeed(O.some(archive)))
        expect(A.length(asked)).toBe(2)
        expect(errors).toEqual([`  alchemy: ${registry}/alchemy/${PINNED} answered HTTP 503; asking again (2 of 3)`])
      })
    )

    it.effect("stops after three busy answers", () =>
      Effect.gen(function* () {
        const { exit, asked, errors } = yield* buildOf([answer(502)])
        expect(failureMessage(exit)).toBe(
          `alchemy: ${registry}/alchemy/${PINNED} answered HTTP 502 Bad Gateway, 3 times`
        )
        expect(A.length(asked)).toBe(3)
        expect(A.length(errors)).toBe(2)
      })
    )

    it.effect("stops after three failed connections and says why", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* buildOf([unreachable])
        const message = failureMessage(exit)
        expect(Str.startsWith(`alchemy: ${registry}/alchemy/${PINNED} could not be reached, 3 times: `)(message)).toBe(
          true
        )
        expect(message).toContain("connection refused")
        expect(A.length(asked)).toBe(3)
      })
    )

    it.effect("gives up on a registry that never answers", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* buildOf([silent])
        expect(failureMessage(exit)).toContain("could not be reached, 3 times")
        expect(failureMessage(exit)).toContain("timed out")
        expect(A.length(asked)).toBe(3)
      })
    )
  })

  describe("archives", () => {
    it.effect("follows redirects to the archive and returns its bytes", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* downloadOf([answer(200, { body: "archive bytes" })])
        expect(failureMessage(exit)).toBe("succeeded")
        expect(exit).toStrictEqual(Exit.succeed(new TextEncoder().encode("archive bytes")))
        expect(asked).toEqual([{ url: archive, redirect: "follow", accept: O.none() }])
      })
    )

    it.effect("fails on an archive that is not there", () =>
      Effect.gen(function* () {
        const { exit } = yield* downloadOf([answer(404)])
        expect(failureMessage(exit)).toBe(`alchemy: ${archive} answered HTTP 404 Not Found`)
      })
    )

    it.effect("fails on a redirect it was told to follow", () =>
      Effect.gen(function* () {
        const { exit } = yield* downloadOf([answer(302, { location: archive })])
        expect(failureMessage(exit)).toBe(`alchemy: ${archive} answered HTTP 302 Found`)
      })
    )
  })

  describe("commits", () => {
    const main = LsRemoteEntry.make({ sha: PINNED, ref: "refs/heads/main" })
    const head = LsRemoteEntry.make({ sha: DISTILLED, ref: "refs/pull/12/head" })

    it.effect("reads the main commit the repository advertises", () =>
      Effect.gen(function* () {
        const { exit, listed } = yield* ask({
          replies: [],
          remote: { entries: [head, main], fails: false },
          use: (upstream) => upstream.mainCommit
        })
        expect(exit).toStrictEqual(Exit.succeed(PINNED))
        expect(listed).toEqual([[`${repository}.git`, ["refs/heads/main"]]])
      })
    )

    it.effect("reads the head of a pull request", () =>
      Effect.gen(function* () {
        const { exit, listed } = yield* ask({
          replies: [],
          remote: { entries: [main, head], fails: false },
          use: (upstream) => upstream.pullRequestHead(12)
        })
        expect(exit).toStrictEqual(Exit.succeed(DISTILLED))
        expect(listed).toEqual([[`${repository}.git`, ["refs/pull/12/head"]]])
      })
    )

    it.effect("fails when the repository advertises no such ref", () =>
      Effect.gen(function* () {
        const { exit } = yield* ask({ replies: [], use: (upstream) => upstream.mainCommit })
        expect(failureMessage(exit)).toBe(`${repository} advertises no refs/heads/main`)
      })
    )

    it.effect("fails when the repository cannot be asked", () =>
      Effect.gen(function* () {
        const { exit } = yield* ask({
          replies: [],
          remote: { entries: [], fails: true },
          use: (upstream) => upstream.mainCommit
        })
        expect(failureMessage(exit)).toContain(`Failed to ask ${repository} for refs/heads/main`)
      })
    )

    it.effect("reads the full commit from GitHub with its headers", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* ask({
          replies: [answer(200, { body: writeJson({ sha: PINNED }) })],
          use: (upstream) => upstream.fullCommit("2222222")
        })
        expect(exit).toStrictEqual(Exit.succeed(PINNED))
        expect(asked).toEqual([
          { url: `${github}/commits/2222222`, redirect: "follow", accept: O.some("application/vnd.github+json") }
        ])
      })
    )

    it.effect("fails on a commit GitHub does not have", () =>
      Effect.gen(function* () {
        const { exit } = yield* ask({ replies: [answer(404)], use: (upstream) => upstream.fullCommit("2222222") })
        expect(failureMessage(exit)).toBe(`${repository} has no commit 2222222`)
      })
    )

    it.effect("fails on an answer that is not a commit", () =>
      Effect.gen(function* () {
        const { exit } = yield* ask({
          replies: [answer(200, { body: writeJson({ sha: "not a commit" }) })],
          use: (upstream) => upstream.fullCommit("2222222")
        })
        expect(failureMessage(exit)).toContain("GitHub's answer for commit 2222222 is not a commit")
      })
    )
  })

  describe("the Distilled submodule", () => {
    const distilledAt = (replies: ReadonlyArray<Reply>) =>
      ask({ replies, use: (upstream) => upstream.distilledCommit(PINNED) })

    it.effect("reads the commit the submodule pins", () =>
      Effect.gen(function* () {
        const { exit, asked } = yield* distilledAt([
          answer(200, { body: writeJson({ type: "submodule", sha: DISTILLED }) })
        ])
        expect(exit).toStrictEqual(Exit.succeed(O.some(DISTILLED)))
        expect(A.map(asked, (one) => one.url)).toEqual([`${github}/contents/submodules/distilled?ref=${PINNED}`])
      })
    )

    it.effect("answers nothing for a commit without the submodule", () =>
      Effect.gen(function* () {
        const { exit } = yield* distilledAt([answer(404)])
        expect(exit).toStrictEqual(Exit.succeed(O.none()))
      })
    )

    it.effect("fails on a path that is not a submodule", () =>
      Effect.gen(function* () {
        const { exit } = yield* distilledAt([answer(200, { body: writeJson({ type: "file", sha: DISTILLED }) })])
        expect(failureMessage(exit)).toContain(`submodules/distilled at ${PINNED} is not a submodule`)
      })
    )
  })
})
