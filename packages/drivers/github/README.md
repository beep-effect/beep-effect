# @beep/github

Typed GitHub REST and GraphQL for [Effect](https://effect.website) v4. `client.request("GET /repos/{owner}/{repo}", { owner, repo })` types both the parameters and the returned `data` from the route literal alone — no `operation: string`, no callback, no cast. One `GitHubError` covers every REST failure with a `kind` you branch on instead of grepping a message, one pagination engine backs every paginating route and `client.request`'s `Stream` form, and a set of resource services (`PullRequest`, `PullRequestComment`, `ReviewThread`, `GitHubContent`, `GitHubRepository`) turn multi-call dances — "is there already an open pull request?", "find the sticky comment and edit it" — into one call. `GitHubApp` mints and revokes installation tokens for App auth.

## Why @beep/github

Hand-rolled octokit wrappers tend to converge on the same shape: a `rest<T>(operation: string, fn: (octokit) => Promise<{ data: T }>)` helper where `T` is whatever the caller wrote and nothing connects it to the endpoint. This package's route-keyed `request` closes that gap — `@octokit/types` already generates a map from GitHub's own OpenAPI description, and `@octokit/core`'s `request` already consumes it, so there was no reason to reinvent either.

The error model gets the same treatment. `GitHubError.kind` is a literal union (`notFound`, `alreadyExists`, `rejected`, `unauthorized`, `rateLimited`, `transport`, `decode`) produced by one classification step, `GitHubError.fromOctokit`, instead of one hand-written mapper per resource.

This package also owns the octokit runtime so nothing downstream has to. `@octokit/rest` and `@octokit/auth-app` are deliberately absent — the rest wrapper is a request-logging plugin plus 1.4 MB of duplicate endpoint types, and `auth-app` drags in `createOAuthUserAuth`, roughly 492 KB of OAuth machinery this package never calls. GitHub App JWTs are signed by `universal-github-app-jwt` instead, the same zero-dependency signer `@octokit/auth-app` itself uses. A consumer that only authenticates with a token it already holds never links the JWT signer at all: the App-authenticated layer lives in its own module (`GitHubApp`), and nothing here is gathered into a namespace object that would defeat that split.

The package is ESM-only (`"type": "module"`), so import it from an ES module. Every symbol is exported by name from a leaf module (`@beep/github/GitHubClient`, `@beep/github/PullRequest`, ...); there is no namespace object, so a bundler drops what a consumer does not use.

## Quick start

```ts
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo, RepoRef } from "@beep/github/Repo";
import * as Effect from "effect/Effect";

const program = Effect.gen(function* () {
  const client = yield* GitHubClient;
  const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" });
  return repo.default_branch; // string — typed from the route literal, no cast
});

const ClientLayer = GitHubClient.layerFromConfig(); // reads GITHUB_TOKEN through the ambient ConfigProvider
const RepoLayer = Repo.layer(RepoRef.make({ owner: "effect-ts", repo: "effect" }));

Effect.runPromise(program.pipe(Effect.provide(ClientLayer), Effect.provide(RepoLayer))).then(console.log);
// the repository's default branch name, e.g. "main"
```

`Repo` carries the `{ owner, repo }` coordinate in `R` rather than as a per-call argument, so every resource method below reads as a single expression. A program acting on more than one repository uses `Repo.provide(otherRef)` around the part that needs it.

## Resource services

Each resource is a service over `GitHubClient`, with its own `layer`, `makeTest` and `layerTest`:

```ts
import { PullRequest } from "@beep/github/PullRequest";
import * as Effect from "effect/Effect";

const program = Effect.gen(function* () {
  const pulls = yield* PullRequest;
  return yield* pulls.upsert({ head: "release/1.2", base: "main", title: "Release 1.2" });
});
// creates the pull request, or updates the open one with the same head and base
```

`PullRequestComment.upsert` (a marker-tagged sticky comment) follows the same one-call-one-intent shape.

## Review threads

`ReviewThread` is the GraphQL-only pull-request surface: REST review comments carry no `isResolved`, so the thread list, the reply and the resolve/unresolve mutations all go through `GitHubClient.graphql`. `list(pullNumber)` walks every page of `reviewThreads(first: 100)` and reads one `comments(first: 100)` page per thread. A thread with more comments than that comes back with `commentsTruncated: true` and is named in one warning per page; its `newestComment` is read separately (`comments(last: 1)`), so the merge-gate rule still sees who spoke last. `listByNodeId` is the same read for callers that already hold the pull request's node id and have no `Repo` in scope.

```ts
import { outstanding, ReviewThread } from "@beep/github/ReviewThread";
import * as Effect from "effect/Effect";

const answerAndGate = (pullNumber: number) =>
  Effect.gen(function* () {
    const threads = yield* ReviewThread;
    const read = yield* threads.list(pullNumber);
    for (const thread of read.threads) {
      if (!thread.isResolved && !thread.isOutdated) {
        yield* threads.reply(thread.id, "Fixed in the latest push.");
        yield* threads.resolve(thread.id);
      }
    }
    return outstanding(yield* threads.list(pullNumber));
  });
// Effect<number, GitHubGraphQLError, ReviewThread | Repo>
```

`outstanding` is the merge-gate count: an unresolved thread always counts, and a resolved one counts only when the pull request author resolved it and a human other than the author has commented since (a bot's later comment is an acknowledgement, not a follow-up). `reply` refuses a blank body before any request is made.

## Repository settings

`GitHubRepository` owns the repository's own settings. `updateSettings` is the faithfully typed `PATCH`; `applySettings` is the applicator above it, taking an open map, routing each key to whichever API can actually set it, and reporting what went out:

```ts
import { GitHubRepository } from "@beep/github/GitHubRepository";
import * as Effect from "effect/Effect";

const program = Effect.gen(function* () {
  const repository = yield* GitHubRepository;
  return yield* repository.applySettings({
    has_issues: true,
    has_sponsorships: false, // GraphQL-only: costs one extra read for the node id
    security_and_analysis: { secret_scanning: "enabled" },
  });
});
// AppliedSettings — { rest: [...], graphql: [...] }, in the caller's own key names.
// The two lists agree with the input right up until preparation drops a field
// GitHub would reject, which is what a person reading a dry run is checking for.
```

`security_and_analysis` accepts both the bare `"enabled"` a human writes in a config file and the `{ status: "enabled" }` GitHub's own parameter type declares. A map touching neither GraphQL-only setting never reads the node id, so the common case stays one request. `ownerType` answers `"User"` or `"Organization"` for the repository in `Repo`, which is how a shared settings template drops the fields GitHub accepts only on an organization-owned repository before applying itself to a personal one.

## GitHub App authentication

`GitHubApp.clientLayer` builds a `GitHubClient` authenticated as an app installation. The token is minted on build, re-minted a minute before it expires, and revoked on release — best effort — so a workflow does not leave live credentials behind:

```ts
import { GitHubApp } from "@beep/github/GitHubApp";
import * as Redacted from "effect/Redacted";

// bind once — layers memoize by reference
const AppClient = GitHubApp.clientLayer({
  appId: "123456",
  privateKey: Redacted.make(process.env.GITHUB_APP_PRIVATE_KEY as string),
  owner: "effect-ts",
});
// Layer<GitHubClient, GitHubAppError> — provide it wherever a GitHubClient is needed
```

`refreshSkew` in the options moves the re-mint earlier (`GitHubApp.clientLayer(request, { refreshSkew: Duration.minutes(5) })`), and refreshes are serialized behind one permit: concurrent requests that find the token spent mint one replacement and share it.

### Down-scoped installation tokens

An installation token holds everything the installation was granted unless the request narrows it. `TokenRequest.permissions`, `repositories` and `repositoryIds` become the JSON body of `POST /app/installations/{id}/access_tokens`, spelled as GitHub spells them (`repository_ids`); a request that sets none of them sends no body at all. Repositories go by name without owner or by id, never both — a request naming both fails with `GitHubAppError { kind: "request" }` before a JWT is signed, as does an owner-qualified name or a malformed permission key (anything but lowercase snake_case). Well-formed names are accepted even when GitHub has not published them, so the schema keeps working as GitHub adds permissions; GitHub itself rejects a name it does not know when the token is minted:

```ts
import { assertPermissions, GitHubApp } from "@beep/github/GitHubApp";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

const required = { checks: "write", pull_requests: "write", contents: "read", metadata: "read" } as const;

const reviewerToken = Effect.gen(function* () {
  const app = yield* GitHubApp;
  const token = yield* app.token({
    appId: "123456",
    privateKey: Redacted.make(process.env.GITHUB_APP_PRIVATE_KEY as string),
    installationId: 42,
    repositories: ["beep-effect"],
    permissions: required,
  });
  // GitHub intersects the request with the installation's grant; fail closed on a shortfall.
  return yield* assertPermissions(token, required);
});
```

`assertPermissions(token, required)` reads `InstallationToken.permissions` through `TokenPermissions.fromGitHub` and fails with `TokenPermissionError { kind: "insufficient" }` unless every required permission is held at least at the level asked for; it passes the token through on success so it composes after `token`. Use `TokenPermissions.assertExact` when a broader grant is also a misconfiguration. `scopedToken` and `clientLayer` take the same request shape, so the down-scope applies to a scope-bound token and to every token the client layer mints and re-mints; the layer itself does not check the grant, so a program that must fail closed asserts once through `token` before building it.

Only `GitHubApp` and its statics import the JWT signer — a consumer authenticating with a plain token never reaches it.

## Errors

`GitHubError` covers REST, `GitHubGraphQLError` covers GraphQL, `GitHubAppError` covers app authentication, and `TokenPermissions` produces its own `TokenPermissionError` — four kinds, not one per resource:

```ts
import { GitHubError } from "@beep/github/GitHubError";
import * as Effect from "effect/Effect";

declare const readSettings: Effect.Effect<void, GitHubError>;

const program = readSettings.pipe(
  Effect.catchIf(GitHubError.hasKind("rateLimited"), (error) => Effect.logWarning(`retry after ${error.retryAfterMillis}ms`)),
);
```

A 422 also carries GitHub's validation entries as `validation`, each a `GitHubValidationEntry` with the `resource`, `field`, `code` and `message` GitHub sent. Only `already_exists` gets a `kind` of its own; for the other documented codes (`GitHubValidationCode`), branch with `hasValidationCode` rather than reading `reason`:

```ts
import { GitHubError } from "@beep/github/GitHubError";
import * as Effect from "effect/Effect";

declare const openPullRequest: Effect.Effect<void, GitHubError>;

const program = openPullRequest.pipe(
  Effect.catchIf(GitHubError.hasValidationCode("missing_field", "invalid"), (error) =>
    Effect.logError(`bad pull request parameters: ${error.validation?.map((entry) => entry.field).join(", ")}`),
  ),
);
```

Retrying is handled once, in the client: `RetryPolicy.default` retries a `transport` or `rateLimited` failure with full-jitter backoff, honoring GitHub's `retry-after` header up to a configurable ceiling. `RetryPolicy.none` disables it. A `notFound`, `rejected` or `unauthorized` failure never retries — it cannot change its mind between attempts.

## Testing

Every resource ships `makeTest(overrides?)` and `layerTest(overrides?)`: stub the members a test exercises, and every other member dies naming itself, so a test proves it touches nothing it did not stub:

```ts
import { GitHubRepository } from "@beep/github/GitHubRepository";
import * as Effect from "effect/Effect";

const TestRepository = GitHubRepository.layerTest({
  defaultBranch: Effect.succeed("main"),
});
```

`GitHubClient.layerFixture(fixtures)` is the one recorded-response double that pages for real: it builds a `PageSource` over the recorded array and hands it to the same pagination engine the live client uses, so a truncation path behaves identically under test and in production. Three things about its contract are worth knowing before you write against it:

```ts
import { GitHubClient, GitHubFixtures } from "@beep/github/GitHubClient";
import { GitHubError } from "@beep/github/GitHubError";
import * as Result from "effect/Result";

const fixtures = GitHubFixtures.make({
  request: {
    "GET /repos/{owner}/{repo}/languages": Result.succeed({ TypeScript: 12000 }),
    // A recorded Result failure answers this route with a typed error.
    "PATCH /repos/{owner}/{repo}": Result.fail(GitHubError.notFound("updateSettings", "repo")),
  },
  paginate: {
    "GET /repos/{owner}/{repo}/issues/{issue_number}/comments": Result.succeed([]),
  },
  requested: [], // filled in as the test runs
});

const TestClient = GitHubClient.layerFixture(fixtures);
// A route with no entry above DIES naming itself, rather than failing typed.
```

- **An unstubbed route dies by default.** A missing fixture is test wiring rather than a domain outcome, and a typed failure is only loud in code that does not catch — a program handling `GitHubError` per resource turns a missing stub into a different execution path, and the assertions then fail for reasons that name no fixture. `unstubbed: "fail"` fails the route with a typed not-found instead, and `"empty"` returns no items for pagination but a typed not-found for a missing single request.
- **A recorded `Result.fail(GitHubError)` is the response.** That is how a suite stubs a 404, a 422 or a rate limit deliberately. Leaning on a route's absence says only "unwired"; a recorded error says which route fails and why.
- **`fixtures.requested` records every call.** Each `RecordedCall` carries the `kind` of surface used, the `route` (the document name for `graphql`), the `params` the call was made with, and `perPage` for a paginated read. Params are what let a test assert what a method *sent*, which is the question any normalising write turns on.

## Features

- `GitHubClient` — the typed transport: `request`, `requestDecoded` (a mandatory-schema escape hatch for routes outside the generated map), `paginate` / `paginateStream`, `graphql`, and `rateLimit` (observation only — nothing here throttles on your behalf).
- `Repo` / `RepoRef` — the `{ owner, repo }` coordinate, resolved per call through `R`, with `Repo.provide` for multi-repository programs.
- `GitHubRepository` — the repository's settings as GitHub's own generated type, plus `defaultBranch`, `nodeId`, `ownerType` for gating organization-only fields, and `applySettings` reporting the keys it actually sent.
- `GitHubError` / `GitHubGraphQLError` — one error per transport, `kind`-routed with `hasKind` for `Effect.catchIf`; a REST 422's validation entries ride on `validation`, matched with `hasValidationCode`.
- `RetryPolicy` — the client's one retry policy: full-jitter backoff, server-advised delays honored up to a ceiling.
- `GitHubApp` — App JWT signing, installation token minting/revocation, app and installation identity, and `clientLayer` for an App-authenticated `GitHubClient`.
- `PullRequest` / `PullRequestComment` — upserts for both, `listFiles` answering with full `CommitFile` records, `headSha`/`baseSha` on `PullRequestInfo`, plus `CommentMarker` for finding a sticky comment again.
- `ReviewThread` — pull request review threads over GraphQL: every page of threads with their first 100 comments and a `commentsTruncated` flag, `reply`, `resolve` and `unresolve`, plus `outstanding`, the merge-gate count.
- `BotIdentity` — the author and committer a bot commits as, with `signoff` rendering the DCO trailer that a commit made through the Git Data API never gets from `git commit -s`.
- `TokenPermissions` — a pure comparator between granted and required permissions, reaching nothing but `effect`.

## Importers

`@beep/github` is the workspace's GitHub API client; no other live source talks to `api.github.com` or links octokit. It is a driver, so the capability two-importer gate does not apply, but its consumers are:

- `@beep/repo-cli`: the `internal/github` REST, GraphQL and identity modules, and the Yeet `GhOps` pull-request operations.

## Development

```bash
# from the repository root
bun run beep quality package-verify @beep/github

# from packages/drivers/github
bun run check
bun run test
```

The suites run sequentially (`vitest.config.ts`): several share per-file fixture state written for the lab's sequential runner.

## Provenance

`@beep/github` is ported from upstream `@effected/github` 0.15.1
(MIT, C. Spencer Beggs) at commit `af7566a9da2eff169cb74955efcc5ede1e5de9f8`. It was carried through
the effected port and promoted into this workspace package.
The package [LICENSE](./LICENSE) carries both the beep-effect and the upstream copyright notices.
[KNOWLEDGE.md](./KNOWLEDGE.md) holds the upstream knowledge bundle verbatim; its relative links
point into the upstream checkout.

Promotion changes, beyond the lab port recorded below:

- The compatibility re-export of the six issue-reference names is dropped, along with its test. The test-only `readHeaderString` alias is dropped too; its property test imports `headerString` from `@beep/github/internal/headers`.

## Port notes

### Attribution

- Upstream package: `@effected/github` 0.15.1
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` (~/YeeBois/references/effect/effected)
- License: [LICENSE](./LICENSE) (beep-effect notice plus the verbatim upstream MIT notice)
- Vendored-engine notices: none found in source headers.

### Added exports

None.

### Deviations

One entry per class of change (law- or ruling-forced) and one per behavioural divergence; the full test, upstream behaviour, lab behaviour and reason are on the module's ledger row.

- **native-runtime** — Native sets, Object helpers and Date timestamps become HashSet, Record and DateTime, with Effect-clock check timestamps and a public HashSet field set. (packages/drivers/github/test/GitHubRepository.test.ts; packages/drivers/github/test/GitHubClient.test.ts; packages/drivers/github/test/resources2.test.ts; module suite packages/drivers/github/test/**)
- **tagged-errors** — Native stub/fixture errors and raw transport failures acquire schema-tagged carriers while retaining messages and original classified causes. (packages/drivers/github/test/GitHubClient.test.ts:557; packages/drivers/github/test/GitHubClient.test.ts:646; packages/drivers/github/test/transport.test.ts:93; module suite packages/drivers/github/test/**)
- **schema-first** — Erased models and handwritten domains gain schemas, LiteralKit and JSON codecs, preserving open plain-object contracts while the status guard rejects arrays. (packages/drivers/github/test/GitHubRepository.test.ts; packages/drivers/github/test/resources2.test.ts; module suite packages/drivers/github/test/**)
- **type-safety** — Cast-based fixtures and transport boundaries become route-typed Results and safe narrowing, with notFound for empty single requests and no snapshots from thrown header arrays. (packages/drivers/github/test/GitHubClient.test.ts:631; packages/drivers/github/test/GitHubClient.test.ts:759; packages/drivers/github/test/GitHubRepository.test.ts:154; packages/drivers/github/test/transport.test.ts:84)
- **tsgo-diagnostics** — Tsgo diagnostics force Effect-valued read members, dual helper overloads and schema make/decoding forms, with adjusted suite call shapes. (module suite packages/drivers/github/test/**)
- **effect-first** — Effect-native functions, helpers and scoped layer composition replace wrappers, and malformed commit files become typed operation-specific decode failures. (packages/drivers/github/test/resources2.test.ts:199; packages/drivers/github/test/GitHubRepository.test.ts:34; module suite packages/drivers/github/test/**)
- **effect-imports** — Root Effect barrel imports become per-module effect/* imports throughout source, tests and examples. (module suite packages/drivers/github/test/**)
- **identity-annotations** — Local schema names and upstream service keys become composed @beep/identity identifiers with owning schema and field metadata. (module suite packages/drivers/github/test/**)
- **test-environment** — Manifest reads and workflow fixtures target the lab layout and the repaired endpoints while preserving their original assertions. (packages/drivers/github/test/reachability.test.ts:146; packages/drivers/github/test/reachability.test.ts:197; packages/drivers/github/test/resources2.test.ts)
- **reachability** — Reachability follows lab source paths, .ts exports and the per-module Effect/Beep import graph while retaining dependency and side-effect checks. (packages/drivers/github/test/reachability.test.ts:29; packages/drivers/github/test/reachability.test.ts:134; packages/drivers/github/test/reachability.test.ts:138; packages/drivers/github/test/reachability.test.ts:192)
- **upstream-bug** — Concurrent token refresh shares one replacement and cleans up every minted token instead of overwriting and leaking a replacement. (packages/drivers/github/test/GitHubApp.test.ts:352)
- **upstream-bug** — Permission construction preserves __proto__ as an own grant instead of dropping it. (packages/drivers/github/test/TokenPermissions.test.ts:19)
- **upstream-bug** — Missing permission checks reject inherited prototype properties instead of accepting them as grants. (packages/drivers/github/test/TokenPermissions.test.ts:33; packages/drivers/github/test/TokenPermissions.test.ts:66)
- **upstream-bug** — Exact permission checks report surplus prototype-name grants instead of treating inherited properties as requirements. (packages/drivers/github/test/TokenPermissions.test.ts:44; packages/drivers/github/test/TokenPermissions.test.ts:82)
- **upstream-bug** — Pagination preserves per-request fetch and redirect options that the upstream iterator dropped. (packages/drivers/github/test/transport.test.ts:114)
- **upstream-bug** — Interrupted pagination aborts the pending fetch instead of leaving it running. (packages/drivers/github/test/transport.test.ts:176 (pagination case))
- **upstream-bug** — Interrupted GraphQL requests abort the pending fetch instead of leaving it running. (packages/drivers/github/test/transport.test.ts:176 (graphql case))
- **upstream-bug** — Bodyless Rest.Data routes expose their actual empty-string success type while resource void methods retain undefined results. (packages/drivers/github/test/Rest.test.ts:9; packages/drivers/github/test/GitHubApp.test.ts:177)
- **upstream-bug** — Lab drops invalid numeric HTTP statuses and returns a typed transport error where upstream throws during error construction. (packages/drivers/github/test/GitHubError.test.ts:54)
- **upstream-bug** — Lab recognizes duplicate-resource prose before display truncation where upstream can misclassify the same long message. (packages/drivers/github/test/GitHubError.test.ts:65)
- **upstream-bug** — Lab saturates oversized retry delays and preserves typed rate-limit failures where upstream can construct unsafe or infinite milliseconds and defect. (packages/drivers/github/test/internal/headers.coverage.test.ts:15; packages/drivers/github/test/transport.test.ts:92)
- **upstream-bug** — Lab supplies a stable GraphQL description for failed string coercion where upstream throws TypeError. (packages/drivers/github/test/GraphQL.coverage.test.ts:148)
- **upstream-bug** — Lab refreshes rate-limit snapshots from top-level GraphQL failure headers where upstream reads only nested response headers. (packages/drivers/github/test/transport.test.ts:123; packages/drivers/github/test/internal/octokit.coverage.test.ts:21)
- **upstream-bug** — Lab rejects slash-containing repository coordinates where upstream accepts colliding, unparseable slugs. (packages/drivers/github/test/Repo.coverage.test.ts:15; packages/drivers/github/test/Repo.property.test.ts:21)
- **type-safety** — Lab excludes arrays at newly repaired record boundaries where upstream casts accept them, changing malformed-array classification. (packages/drivers/github/test/GitHubError.test.ts:23; packages/drivers/github/test/GraphQL.coverage.test.ts:25; packages/drivers/github/test/internal/octokit.coverage.test.ts:21)
- **effect-first** — Lab decodes the newly repaired external projections into typed failures and preserves interruptible token refresh with explicit ownership, while upstream uses throwing or unchecked projections and lacks serialized ownership. (packages/drivers/github/test/GitHubApp.test.ts:304; packages/drivers/github/test/PullRequestComment.test.ts:27)
- **upstream-bug** — The lab returns a typed transport error with preserved cause for uncoercible REST throwables where upstream unchecked conversion throws (packages/drivers/github/test/GitHubError.test.ts:23)
- **upstream-bug** — The lab returns typed decode failures for malformed content payloads where upstream property access or base64 string processing defects (packages/drivers/github/test/GitHubContent.coverage.test.ts:10)
- **upstream-bug** — The lab preserves own __proto__ permission grants during GitHubApp normalization where upstream inherited-setter assignment loses them (packages/drivers/github/test/GitHubApp.test.ts:131)
- **upstream-bug** — The lab ignores invalid rate-limit snapshots while retaining payloads, typed errors and prior metadata where upstream snapshot construction defects (packages/drivers/github/test/transport.test.ts:205; packages/drivers/github/test/internal/octokit.coverage.test.ts:12)
- **upstream-bug** — The lab skips undefined settings with no writes or applied-key reports where upstream sends unnecessary requests and reports omitted values as applied (packages/drivers/github/test/GitHubRepository.test.ts:357)
- **effect-first** — The lab validates newly touched external responses into typed errors instead of upstream unchecked projections, and repairs prior lab rotation cleanup by interrupting active work and owning observed credentials before decoding (packages/drivers/github/test/**; GitHubApp.test.ts:441,469,503)

### Dependency backlog

None.

Fixture successes must contain complete response values for their route. Use `Result.succeed("")` for a bodyless response, matching Octokit's runtime. Raw payloads for `requestDecoded` belong in `fixtures.requestDecoded`; the supplied schema checks them, while GraphQL continues to use `fixtures.graphql`.

## License

[MIT](LICENSE)
