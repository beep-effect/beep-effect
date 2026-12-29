/**
 * GitHub's rate-limit snapshot and the package's single retry policy.
 *
 * **Details**
 *
 * The client parses every response's rate-limit headers into a
 * `RateLimitSnapshot`, and one `RetryPolicy` decides which failures to retry
 * and how long to wait, honouring GitHub's server-advised delays up to a
 * ceiling. Nothing here imports an error class: a policy reads only the two
 * fields `RetryableFailure` describes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $GithubId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Random from "effect/Random";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";

const $I = $GithubId.create("Resilience");

/**
 * **Details**
 *
 * The literal set is the `GET /rate_limit` `resources` keys GitHub documents,
 * plus three keys older documentation and live responses still carry
 * (`code_scanning_upload`, `audit_log`, `audit_log_streaming`), plus a closed
 * `unknown` for an absent or unrecognised `x-ratelimit-resource` header. A
 * GraphQL request always counts against `graphql`.
 *
 * **Example** (Recognise a documented bucket)
 *
 * ```ts
 * import { GitHubRateLimitResource } from "@beep/github/Resilience";
 *
 * console.log(GitHubRateLimitResource.is.graphql("graphql")) // true
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const GitHubRateLimitResource = LiteralKit([
  "core",
  "graphql",
  "search",
  "code_search",
  "source_import",
  "integration_manifest",
  "code_scanning_upload",
  "code_scanning_autofix",
  "actions_runner_registration",
  "scim",
  "dependency_snapshots",
  "dependency_sbom",
  "audit_log",
  "audit_log_streaming",
  "copilot_usage_records",
  "unknown",
]).pipe(
  $I.annoteSchema("GitHubRateLimitResource", {
    description: "The GitHub rate-limit bucket a request counted against (x-ratelimit-resource).",
  })
);

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type GitHubRateLimitResource = typeof GitHubRateLimitResource.Type;

/**
 * **Details**
 *
 * Every REST response carries `x-ratelimit-remaining`, `x-ratelimit-limit` and
 * `x-ratelimit-reset`; the client parses them into this and keeps the latest
 * one. Read it through the client's `rateLimit` member when you want to pace
 * yourself — **nothing in this package throttles on your behalf.**
 *
 * The cell lives inside the client layer that writes it, so there is nothing
 * extra to provide: reading it through the client is the only way.
 *
 * **Example** (Inspect a spent rate-limit budget)
 *
 * ```ts
 * import { RateLimitSnapshot } from "@beep/github/Resilience";
 *
 * const snapshot = RateLimitSnapshot.make({ remaining: 0, limit: 5000, resetEpochSeconds: 60 });
 *
 * console.log(snapshot.isExhausted) // true
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class RateLimitSnapshot extends S.Class<RateLimitSnapshot, { readonly brand: unique symbol }>(
  $I`RateLimitSnapshot`
)(
  {
    /** Requests left in the current window. */
    remaining: S.Int.pipe(
      $I.annoteKey("RateLimitSnapshot.remaining", { description: "Requests left in the current window." })
    ),
    /** The window's ceiling. */
    limit: S.Int.pipe($I.annoteKey("RateLimitSnapshot.limit", { description: "The window's ceiling." })),
    /** When the window resets, as epoch **seconds** — GitHub's own unit. */
    resetEpochSeconds: S.Int.pipe(
      $I.annoteKey("RateLimitSnapshot.resetEpochSeconds", {
        description: "When the window resets, as epoch **seconds** — GitHub's own unit.",
      })
    ),
    /** The bucket the request counted against (`x-ratelimit-resource`); `unknown` when absent or unrecognised. */
    resource: GitHubRateLimitResource.pipe(
      $I.annoteKey("RateLimitSnapshot.resource", {
        description: "The bucket the request counted against; unknown when absent or unrecognised.",
      }),
      S.withDecodingDefaultKey(Effect.succeed(GitHubRateLimitResource.Enum.unknown)),
      S.withConstructorDefault(Effect.succeed(GitHubRateLimitResource.Enum.unknown))
    ),
    /** Requests used in the current window (`x-ratelimit-used`); none when the response omitted it. */
    used: S.Int.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("RateLimitSnapshot.used", { description: "Requests used in the current window." })
    ),
  },
  $I.annote("RateLimitSnapshot", {
    description: "What GitHub's rate-limit headers said on the most recent REST response.",
  })
) {
  /**
   * Milliseconds until the window resets, relative to `nowMillis`, floored at zero.
   *
   * **Example** (Measure time until the reset)
   *
   * ```ts
   * import { RateLimitSnapshot } from "@beep/github/Resilience";
   *
   * const snapshot = RateLimitSnapshot.make({ remaining: 0, limit: 5000, resetEpochSeconds: 60 });
   *
   * console.log(snapshot.millisUntilReset(59000)) // 1000
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  millisUntilReset(nowMillis: number): number {
    return Math.max(0, this.resetEpochSeconds * 1000 - nowMillis);
  }

  /**
   * True when the budget is spent.
   *
   * **Example** (Detect an exhausted budget)
   *
   * ```ts
   * import { RateLimitSnapshot } from "@beep/github/Resilience";
   *
   * const snapshot = RateLimitSnapshot.make({ remaining: 0, limit: 5000, resetEpochSeconds: 60 });
   *
   * console.log(snapshot.isExhausted) // true
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  get isExhausted(): boolean {
    return this.remaining <= 0;
  }
}

/**
 * **Details**
 *
 * Declared structurally so this module imports no error class. That keeps the
 * policy usable for both the REST and the GraphQL error without either of them
 * importing the other, and it makes every policy decision testable against a
 * two-field literal instead of a constructed error. The policy's members take
 * {@link RetryableFailure.Encoded}, so any error carrying the two fields is
 * accepted as it is.
 *
 * **Example** (Describe a rate-limited failure)
 *
 * ```ts
 * import { RetryableFailure } from "@beep/github/Resilience";
 *
 * const failure = RetryableFailure.make({ retryable: true, retryAfterMillis: 2000 });
 * console.log(failure.retryAfterMillis) // 2000
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class RetryableFailure extends S.Opaque<RetryableFailure, { readonly brand: unique symbol }>()(
  S.Struct({
    /** A server-advised delay in milliseconds, when GitHub sent one. */
    retryAfterMillis: S.optionalKey(S.Finite).pipe(
      $I.annoteKey("RetryableFailure.retryAfterMillis", {
        description: "A server-advised delay in milliseconds, when GitHub sent one.",
      })
    ),
    /** Whether retrying could plausibly succeed. */
    retryable: S.Boolean.pipe(
      $I.annoteKey("RetryableFailure.retryable", { description: "Whether retrying could plausibly succeed." })
    ),
  }).pipe(
    $I.annoteSchema("RetryableFailure", {
      description: "The shape RetryPolicy needs from a failure to decide anything.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RetryableFailure {
  /**
   * The plain two-field shape every policy member accepts, which `GitHubError`
   * and `GitHubGraphQLError` already satisfy.
   *
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof RetryableFailure.Encoded;
}

/**
 * **Details**
 *
 * There is exactly **one** retry policy in this package, and it is wired into
 * the client so every resource inherits it and no resource carries its own.
 *
 * Only failures that report `retryable` are retried, which for `GitHubError`
 * means a transport failure or a rate limit. A 404, a validation rejection and
 * an authorization failure fail on the first attempt.
 *
 * A write GitHub may already have applied (a REST `POST` or `PATCH`, or a
 * GraphQL mutation) is retried only after a rate limit, which GitHub answers
 * before doing anything. An ambiguous transport failure on such a write fails
 * at once, so a lost response never posts a second comment or reply.
 *
 * **Example** (Configure retry limits for a token-authenticated client)
 *
 * ```ts
 * import { GitHubClient } from "@beep/github/GitHubClient";
 * import { RetryPolicy } from "@beep/github/Resilience";
 * import * as Duration from "effect/Duration";
 * import * as Layer from "effect/Layer";
 * import * as Redacted from "effect/Redacted";
 *
 * const layer = GitHubClient.layerFromToken({
 *   token: Redacted.make("ghp_example"),
 *   retry: RetryPolicy.make({ ...RetryPolicy.default, maxRetries: 2, maxDelay: Duration.seconds(10) }),
 * });
 * console.log(Layer.isLayer(layer)) // true
 * ```
 *
 * @public
 * @category policies
 * @since 0.0.0
 */
export class RetryPolicy extends S.Class<RetryPolicy, { readonly brand: unique symbol }>($I`RetryPolicy`)(
  {
    /** Retries after the first attempt. `0` disables retrying. */
    maxRetries: S.Int.check(S.isBetween({ minimum: 0, maximum: 10 })).pipe(
      $I.annoteKey("RetryPolicy.maxRetries", { description: "Retries after the first attempt. `0` disables retrying." })
    ),
    /** The first backoff step; doubles per attempt. */
    baseDelay: S.DurationFromMillis.pipe(
      $I.annoteKey("RetryPolicy.baseDelay", { description: "The first backoff step; doubles per attempt." })
    ),
    /** The computed backoff never exceeds this. */
    maxDelay: S.DurationFromMillis.pipe(
      $I.annoteKey("RetryPolicy.maxDelay", { description: "The computed backoff never exceeds this." })
    ),
    /** Prefer GitHub's `retry-after` / rate-limit reset over the computed backoff. */
    respectRetryAfter: S.Boolean.pipe(
      $I.annoteKey("RetryPolicy.respectRetryAfter", {
        description: "Prefer GitHub's `retry-after` / rate-limit reset over the computed backoff.",
      })
    ),
    /**
     * Refuse to wait longer than this for a server-advised delay.
     *
     * **Gotchas**
     *
     * A primary rate-limit window can be three quarters of an hour out. Sleeping
     * through it converts a failure into a hang, so past this ceiling the error
     * is re-failed immediately and the caller decides what to do.
     */
    maxServerAdvisedDelay: S.DurationFromMillis.pipe(
      $I.annoteKey("RetryPolicy.maxServerAdvisedDelay", {
        description: "Refuse to wait longer than this for a server-advised delay.",
      })
    ),
  },
  $I.annote("RetryPolicy", { description: "How the client retries a failed request." })
) {
  /**
   * Four retries, 1s base, 30s cap, honoring server-advised delays up to a minute.
   *
   * **Example** (Inspect the default retry count)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   *
   * console.log(RetryPolicy.default.maxRetries) // 4
   * ```
   *
   * @category constants
   * @since 0.0.0
   */
  static readonly default: RetryPolicy = RetryPolicy.make({
    maxRetries: 4,
    baseDelay: Duration.seconds(1),
    maxDelay: Duration.seconds(30),
    respectRetryAfter: true,
    maxServerAdvisedDelay: Duration.seconds(60),
  });

  /**
   * Retries nothing; every failure surfaces on the first attempt.
   *
   * **Example** (Disable retries for transient failures)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   *
   * console.log(RetryPolicy.none.retries({ retryable: true })) // false
   * ```
   *
   * @category constants
   * @since 0.0.0
   */
  static readonly none: RetryPolicy = RetryPolicy.make({
    maxRetries: 0,
    baseDelay: Duration.zero,
    maxDelay: Duration.zero,
    respectRetryAfter: false,
    maxServerAdvisedDelay: Duration.zero,
  });

  /**
   * Whether this policy would retry `failure` at all, ignoring attempt counts.
   *
   * **Details**
   *
   * Pure and total, so the classification is testable without a clock, a
   * runtime or a schedule.
   *
   * **Example** (Reject a server delay beyond the ceiling)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   *
   * console.log(RetryPolicy.default.retries({ retryable: true, retryAfterMillis: 120000 })) // false
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  retries(failure: RetryableFailure.Encoded): boolean {
    if (this.maxRetries === 0 || !failure.retryable) return false;
    const advised = this.advisedMillis(failure);
    return advised === undefined || advised <= Duration.toMillis(this.maxServerAdvisedDelay);
  }

  /**
   * The delay before the given attempt, for a failure and a `[0, 1)` draw.
   *
   * **Details**
   *
   * A server-advised delay wins outright when `respectRetryAfter`
   * is set: GitHub knows when its window reopens and a computed backoff can only
   * guess. Otherwise this is **full jitter** — a uniform draw from
   * `[0, min(baseDelay * 2^(attempt-1), maxDelay)]` — which spreads a fleet of
   * retrying callers rather than synchronizing them into a second herd.
   *
   * `random` is a parameter so the arithmetic is checkable without stubbing a
   * generator.
   *
   * **Example** (Compute deterministic full jitter)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   * import * as Duration from "effect/Duration";
   *
   * const delay = RetryPolicy.default.delayFor({ retryable: true }, 1, 0.5);
   * console.log(Duration.toMillis(delay)) // 500
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  delayFor(failure: RetryableFailure.Encoded, attempt: number, random: number): Duration.Duration {
    const advised = this.advisedMillis(failure);
    if (advised !== undefined) return Duration.millis(advised);
    const uncapped = Duration.toMillis(this.baseDelay) * 2 ** Math.max(0, attempt - 1);
    const capped = Math.min(uncapped, Duration.toMillis(this.maxDelay));
    return Duration.millis(Math.floor(capped * random));
  }

  /**
   * The server-advised delay, when there is one and this policy honors it.
   *
   * **Example** (Honor an advised delay)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   * import * as Duration from "effect/Duration";
   *
   * const delay = RetryPolicy.default.delayFor({ retryable: true, retryAfterMillis: 2000 }, 1, 0.5);
   * console.log(Duration.toMillis(delay)) // 2000
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  private advisedMillis(failure: RetryableFailure.Encoded): number | undefined {
    return this.respectRetryAfter ? failure.retryAfterMillis : undefined;
  }

  /**
   * The `Schedule` this policy compiles to, for `Effect.retry`.
   *
   * **Details**
   *
   * Built on `Schedule.modifyDelay`, whose callback receives the schedule's
   * `Metadata` — including the **input that failed**. That is what makes a
   * header-driven policy expressible as a `Schedule` at all: the delay is a
   * function of the error, not only of the attempt number.
   *
   * **Example** (Attach the policy to a successful effect)
   *
   * ```ts
   * import { RetryPolicy } from "@beep/github/Resilience";
   * import * as Effect from "effect/Effect";
   *
   * const program = Effect.succeed("ok").pipe(Effect.retry(RetryPolicy.default.schedule()));
   * console.log(Effect.runSync(program)) // ok
   * ```
   *
   * @category schedulers
   * @since 0.0.0
   */
  schedule<E extends RetryableFailure.Encoded>(): Schedule.Schedule<number, E> {
    return Schedule.forever.pipe(
      Schedule.modifyDelay(({ input, attempt }: Schedule.Metadata<number, E>) =>
        Effect.map(Random.next, (random) => this.delayFor(input, attempt, random))
      ),
      Schedule.while(
        ({ input, attempt }: Schedule.Metadata<number, E>) => attempt <= this.maxRetries && this.retries(input)
      )
    );
  }
}
