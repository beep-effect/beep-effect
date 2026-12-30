/**
 * Live transport wiring for token and GitHub App clients.
 *
 * @packageDocumentation
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import type * as Redacted from "effect/Redacted"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"

import { getSomesStruct } from "@beep/utils/Option"

import type { GitHubClientOptions, GitHubClientShape } from "../GitHubClient.ts"
import { GitHubError } from "../GitHubError.ts"
import type { GraphQLDocument } from "../GraphQL.ts"
import { GitHubGraphQLError } from "../GraphQL.ts"
import { RetryPolicy } from "../Resilience.ts"
import type * as Rest from "../Rest.ts"
import type { PageOptions } from "../Rest.ts"
import { makeTransport } from "./octokit.ts"
import { paginate } from "./paginate.ts"

const DEFAULT_PER_PAGE = 100

const resolvePolicy = (retry: RetryPolicy | "off" | undefined): RetryPolicy =>
  retry === undefined ? RetryPolicy.default : retry === "off" ? RetryPolicy.none : retry

/**
 * Page size shared by live requests and recorded fixtures.
 *
 * **Example** (Use the default page size)
 *
 * ```ts
 * import { perPageOf } from "@beep/github/internal/client"
 * console.log(perPageOf(undefined)) // 100
 * ```
 *
 * @category pagination
 */
export const perPageOf = (options: PageOptions | undefined): number => options?.perPage ?? DEFAULT_PER_PAGE

/**
 * Builds the live shape over a constructed transport.
 *
 * **Details**
 *
 * Exported for `GitHubApp`, which builds clients of its own — one speaking as
 * the app (JWT), one as an installation, and one unauthenticated for the bot-user
 * lookup that rejects an app JWT. Not part of the public surface.
 *
 * **Example** (Construct a live transport effect)
 *
 * ```ts
 * import { makeClientShape } from "@beep/github/internal/client";
 * import * as Effect from "effect/Effect";
 *
 * console.log(Effect.isEffect(makeClientShape({ retry: "off" }))) // true
 * ```
 *
 * @category constructors
 */
export const makeClientShape = Effect.fn("GitHubClient.makeClientShape")(function* (
  options: Omit<GitHubClientOptions.Encoded, "token"> & { readonly token?: Redacted.Redacted<string> | undefined }
): Effect.fn.Return<GitHubClientShape> {
  const transport = yield* makeTransport({
    retry: resolvePolicy(options.retry),
    ...getSomesStruct({
      token: O.fromUndefinedOr(options.token),
      baseUrl: O.fromUndefinedOr(options.baseUrl),
      userAgent: O.fromUndefinedOr(options.userAgent),
      fetch: O.fromUndefinedOr(options.fetch)
    })
  })

  const request: GitHubClientShape["request"] = dual(
    2,
    Effect.fn("GitHubClient.request")(function* <R extends Rest.Route>(route: R, params: Rest.Params<R>) {
      yield* Effect.annotateCurrentSpan({ route })
      const response = yield* transport.request<Rest.Data<R>>(route, route, { ...params })
      return response.data
    })
  )

  const requestDecoded: GitHubClientShape["requestDecoded"] = dual(
    3,
    Effect.fn("GitHubClient.requestDecoded")(function* <A, I>(
      route: string,
      params: Record<string, unknown> & Rest.RequestExtras.Encoded,
      schema: S.Codec<A, I>
    ) {
      yield* Effect.annotateCurrentSpan({ route })
      const response = yield* transport.request<unknown>(route, route, params)
      return yield* S.decodeUnknownEffect(schema)(response.data).pipe(
        Effect.catchTag("SchemaError", (error) =>
          Effect.fail(GitHubError.decode(route, "response did not match its schema", error))
        )
      )
    })
  )

  const paginateStream: GitHubClientShape["paginateStream"] = dual(
    (args) => P.isString(args[0]),
    <R extends Rest.PaginatingRoute>(
      route: R,
      params: Rest.Params<R>,
      options?: PageOptions
    ): Stream.Stream<Rest.Item<R>, GitHubError> =>
      paginate<Rest.Item<R>>(
        () =>
          transport.pageSource<Rest.Item<R>>(route, route, {
            per_page: perPageOf(options),
            ...params
          }),
        options?.maxPages
      )
  )

  const paginateAll: GitHubClientShape["paginate"] = dual(
    (args) => P.isString(args[0]),
    Effect.fn("GitHubClient.paginate")(function* <R extends Rest.PaginatingRoute>(
      route: R,
      params: Rest.Params<R>,
      options?: PageOptions
    ) {
      yield* Effect.annotateCurrentSpan({ route, perPage: perPageOf(options), maxPages: options?.maxPages ?? -1 })
      return yield* Stream.runCollect(paginateStream(route, params, options))
    })
  )

  const graphql: GitHubClientShape["graphql"] = dual(
    2,
    Effect.fn("GitHubClient.graphql")(function* <A, V extends Record<string, unknown>>(
      document: GraphQLDocument<A, V>,
      variables: V
    ) {
      yield* Effect.annotateCurrentSpan({ document: document.name })
      const raw = yield* transport.graphql(document.name, document.document, document.encodeVariables(variables))
      return yield* document
        .decode(raw)
        .pipe(
          Effect.catchTag("SchemaError", (error) =>
            Effect.fail(GitHubGraphQLError.decode(document.name, "response did not match its schema", error))
          )
        )
    })
  )

  return {
    request,
    requestDecoded,
    paginate: paginateAll,
    paginateStream,
    graphql,
    rateLimit: transport.rateLimit
  }
})
