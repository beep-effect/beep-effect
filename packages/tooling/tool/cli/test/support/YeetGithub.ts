import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubRepository } from "@beep/github/GitHubRepository";
import { PullRequest } from "@beep/github/PullRequest";
import { Repo, RepoRef } from "@beep/github/Repo";
import { RetryPolicy } from "@beep/github/Resilience";
import { ReviewThread } from "@beep/github/ReviewThread";
import { layerGithubRest } from "@beep/repo-cli/test/SharedInternals";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { GithubRest } from "@beep/repo-cli/test/SharedInternals";

type GithubServices = GithubRest | GitHubClient | Repo | ReviewThread | GitHubRepository | PullRequest;
const UnknownJson = S.fromJsonString(S.Unknown);

const TEST_REPO = RepoRef.make({ owner: "beep-effect", repo: "beep-effect" });

/** One request the transport served. */
export interface GithubCall {
  /** The JSON body, or `undefined` for a body-less request. */
  readonly body: unknown;
  /** The GraphQL document text, when this is a GraphQL call. */
  readonly graphql: O.Option<string>;
  readonly method: string;
  /** The path with the repository prefix replaced by `{repo}`, percent-decoded. */
  readonly path: string;
  readonly query: URLSearchParams;
}

/**
 * What a route answers: an HTTP status (200 by default) and a JSON body, or a
 * request that never reached GitHub (`unreachable`, the network error's text).
 */
export interface GithubAnswer {
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly status?: number;
  readonly unreachable?: string;
}

/** Answers one call, now or later, or `undefined` for a 404. */
export type GithubRoutes = (call: GithubCall) => GithubAnswer | undefined | Promise<GithubAnswer | undefined>;

const repoPrefix = `/repos/${TEST_REPO.owner}/${TEST_REPO.repo}`;

const bodyOf = (text: string): unknown =>
  Str.isEmpty(text) ? undefined : Result.getOrThrowWith(S.decodeResult(UnknownJson)(text), identity);

const graphqlOf = (path: string, body: unknown): O.Option<string> =>
  path === "/graphql" && P.isObject(body) && P.hasProperty(body, "query") && P.isString(body.query)
    ? O.some(body.query)
    : O.none();

const respond = (url: string, answer: GithubAnswer): Response => {
  const status = answer.status ?? 200;
  const response =
    status === 204
      ? new Response(null, { status })
      : P.isString(answer.body) && Str.endsWith("/logs")(new URL(url).pathname)
        ? new Response(answer.body, { status, headers: { "content-type": "text/plain", ...answer.headers } })
        : new Response(Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(answer.body ?? null), identity), {
            status,
            headers: { "content-type": "application/json", ...answer.headers },
          });
  // octokit reads `response.url` back on paginated reads; a hand-built Response has none.
  Object.defineProperty(response, "url", { value: url });
  return response;
};

const githubFetch = (routes: GithubRoutes, calls: Array<GithubCall>): typeof globalThis.fetch =>
  Object.assign(
    (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request =
        input instanceof URL
          ? new Request(input.href, init)
          : P.isString(input)
            ? new Request(input, init)
            : new Request(input, init);
      const url = new URL(request.url);
      const path = Str.replace(repoPrefix, "{repo}")(decodeURIComponent(url.pathname));
      return request.text().then((text) => {
        const body = bodyOf(text);
        const call: GithubCall = {
          body,
          graphql: graphqlOf(path, body),
          method: request.method,
          path,
          query: url.searchParams,
        };
        calls.push(call);
        return Promise.resolve(routes(call)).then((routed) => {
          const answer = routed ?? { status: 404, body: { message: "Not Found" } };
          return answer.unreachable === undefined
            ? respond(request.url, answer)
            : Promise.reject(new TypeError(answer.unreachable));
        });
      });
    },
    { preconnect: () => undefined }
  );

export interface RecordedGithub {
  /** Every call served so far, in order. */
  readonly calls: ReadonlyArray<GithubCall>;
  readonly fetch: typeof globalThis.fetch;
  /** Every `GithubServices` member over the recorded transport, retries off. */
  readonly layer: Layer.Layer<GithubServices>;
  readonly provide: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, GithubServices>>;
}

/**
 * The real `@beep/github` client over a `fetch` that answers from `routes`.
 */
export const recordedGithub = (routes: GithubRoutes): RecordedGithub => {
  const calls: Array<GithubCall> = [];
  const fetch = githubFetch(routes, calls);
  // Fresh: a recorded GitHub provided inside another must not reuse that one's
  // memoized services (`Layer.build` forks the surrounding memo map).
  const layer = Layer.mergeAll(layerGithubRest, ReviewThread.layer, GitHubRepository.layer, PullRequest.layer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        GitHubClient.layerFromToken({
          token: Redacted.make("gho_test"),
          fetch,
          retry: RetryPolicy.none,
        }),
        Repo.layer(TEST_REPO)
      )
    ),
    Layer.fresh
  );
  return {
    calls,
    fetch,
    layer,
    provide: (effect) =>
      layer.pipe(
        Layer.build,
        Effect.flatMap((context) => Effect.provideContext(effect, context)),
        Effect.scoped
      ),
  };
};

/** `METHOD path` for a call, the form suites assert the served calls in. */
export const githubCallLine = (call: GithubCall): string =>
  O.match(call.graphql, {
    onNone: () => `${call.method} ${call.path}`,
    onSome: (document) =>
      `graphql ${O.getOrElse(
        A.findFirst(
          [
            "addPullRequestReviewThreadReply",
            "unresolveReviewThread",
            "resolveReviewThread",
            "node(id",
            "reviewThreads",
            "rateLimit",
          ],
          (name) => Str.includes(name)(document)
        ),
        () => "query"
      )}`,
  });
/**
 * A REST `pulls/{n}` payload in the shape `GithubRest` and the kit's
 * `PullRequest` decode, with GitHub's values for every field a suite does not
 * name.
 */
export const restPullRequest = (overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> => ({
  number: 7,
  node_id: "PR_kw7",
  title: "feat: a change",
  body: "",
  state: "open",
  draft: false,
  merged: false,
  merged_at: null,
  mergeable_state: "clean",
  head: { ref: "feat/a-change", sha: "abc1234def" },
  base: { ref: "main", sha: "base000000" },
  html_url: "https://github.com/beep-effect/beep-effect/pull/7",
  user: { login: "kriegcloud" },
  labels: [],
  created_at: "2026-10-06T10:00:00Z",
  updated_at: "2026-10-06T10:00:00Z",
  ...overrides,
});
