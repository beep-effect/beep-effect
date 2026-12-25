/**
 * Effect metric observation helpers for duration tracking, workflow profiling,
 * and HTTP request instrumentation.
 *
 * **Details**
 *
 * All helpers wrap an inner `Effect` and transparently record metrics and span
 * annotations without altering the original success/failure semantics.
 *
 * **Example** (Track duration with timer)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import * as Duration from "effect/Duration";
 * import { measureElapsedMillis, trackDuration } from "@beep/observability/Metric"
 *
 * const timer = Metric.timer("my_op_duration")
 *
 * const program = trackDuration(Effect.succeed("ok"), timer)
 *
 * console.log(Effect.runPromise(program))
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $ObservabilityId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { P } from "@beep/utils";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { constant, dual, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as Metric from "effect/Metric";
import * as S from "effect/Schema";

const $I = $ObservabilityId.create("Metric");

const WorkflowOutcome = LiteralKit(["completed", "failed", "interrupted"]).pipe(
  $I.annoteSchema("WorkflowOutcome", {
    description: "Terminal outcomes for observed workflows.",
  })
);

type WorkflowOutcome = typeof WorkflowOutcome.Type;

/**
 * **Example** (Make options with attributes)
 *
 * ```typescript
 * import { TrackDurationOptions } from "@beep/observability/Metric"
 *
 * const options = TrackDurationOptions.make({ attributes: { op: "read" } })
 * console.log(options.attributes)
 * // { op: "read" }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TrackDurationOptions extends S.Opaque<TrackDurationOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    attributes: S.Record(S.String, S.String).pipe(S.optionalKey).annotateKey({
      description: "Metric attributes attached to the duration measurement.",
    }),
  }).pipe(
    $I.annoteSchema("TrackDurationOptions", {
      description: "Options for tracking one duration metric around an Effect.",
    })
  )
) {}

/**
 * Constructor input accepted by {@link trackDuration} before schema defaults are resolved.
 *
 * **Example** (Type attributes input object)
 *
 * ```typescript
 * import type { TrackDurationOptionsInput } from "@beep/observability/Metric"
 *
 * const input: TrackDurationOptionsInput = { attributes: { op: "read" } }
 * console.log(input.attributes)
 * // { op: "read" }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type TrackDurationOptionsInput = typeof TrackDurationOptions.Encoded;

interface ObserveWorkflowBaseOptions {
  readonly attributes?: Record<string, string> | undefined;
  readonly duration?: Metric.Metric<Duration.Duration, unknown> | undefined;
  readonly name: string;
}

interface ObserveWorkflowCounterOptions extends ObserveWorkflowBaseOptions {
  readonly completed?: Metric.Counter<number> | undefined;
  readonly failed?: Metric.Counter<number> | undefined;
  readonly interrupted?: Metric.Counter<number> | undefined;
  readonly outcomes?: undefined;
  readonly started?: Metric.Counter<number> | undefined;
}

interface ObserveWorkflowOutcomeOptions extends ObserveWorkflowBaseOptions {
  readonly completed?: undefined;
  readonly failed?: undefined;
  readonly interrupted?: undefined;
  readonly outcomes: Metric.Counter<number>;
  readonly started?: undefined;
}

type ObserveWorkflowOptions = ObserveWorkflowCounterOptions | ObserveWorkflowOutcomeOptions;

/**
 * Attribute key {@link observeWorkflow} stamps on its `outcomes` counter.
 *
 * **Details**
 *
 * The value is `started` when the workflow begins and `completed`, `failed` or
 * `interrupted` when it ends, so one counter replaces a started, completed,
 * failed and interrupted counter family. The key is declared in the kernel
 * instruments file.
 *
 * **Gotchas**
 *
 * The counter records one `started` point and one terminal point per run, so a
 * total such as `increase(...)` must filter `beep.outcome` (for example to the
 * terminal outcomes) or it counts every run twice. Pass either `outcomes` or
 * the legacy `started`/`completed`/`failed`/`interrupted` counters, never both.
 *
 * **Example** (Read the outcome attribute key)
 *
 * ```ts import.meta.vitest name="Read the outcome attribute key"
 * import { WORKFLOW_OUTCOME_ATTRIBUTE } from "@beep/observability/Metric"
 *
 * WORKFLOW_OUTCOME_ATTRIBUTE // => "beep.outcome"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const WORKFLOW_OUTCOME_ATTRIBUTE = "beep.outcome" as const;

const incrementOutcome = (options: ObserveWorkflowOptions, outcome: "started" | WorkflowOutcome): Effect.Effect<void> =>
  incrementCounter(options.outcomes, { ...options.attributes, [WORKFLOW_OUTCOME_ATTRIBUTE]: outcome });

interface ObserveHttpRequestOptions {
  readonly method: string;
  readonly requestDuration: Metric.Metric<Duration.Duration, unknown>;
  readonly requestsTotal: Metric.Counter<number>;
  readonly route: string;
  readonly successStatus: number;
}

const normalizeTrackDurationOptions = (options?: TrackDurationOptionsInput | undefined): TrackDurationOptions =>
  TrackDurationOptions.make(options ?? {});

const isTrackDurationDataFirst = (args: IArguments): boolean => Effect.isEffect(args[0]) || Effect.isEffect(args[1]);

const isEffectPairDataFirst = (args: IArguments): boolean => args.length >= 2 || Effect.isEffect(args[0]);

const withMetricAttributes = <Input, State>(
  metric: Metric.Metric<Input, State>,
  attributes: undefined | Record<string, string>
): Metric.Metric<Input, State> => (P.isUndefined(attributes) ? metric : Metric.withAttributes(metric, attributes));

const incrementCounter = Effect.fn("incrementCounter")(function* (
  counter: undefined | Metric.Counter<number>,
  attributes: undefined | Record<string, string>
): Effect.fn.Return<void> {
  return yield* P.isUndefined(counter) ? Effect.void : Metric.update(withMetricAttributes(counter, attributes), 1);
});

const workflowOutcomeFromExit = <A, E>(exit: Exit.Exit<A, E>): WorkflowOutcome =>
  Match.value(exit).pipe(
    Match.when(Exit.isSuccess, () => WorkflowOutcome.Enum.completed),
    Match.when(Exit.hasInterrupts, () => WorkflowOutcome.Enum.interrupted),
    Match.orElse(constant(WorkflowOutcome.Enum.failed))
  );

const incrementOutcomeCounter = (outcome: WorkflowOutcome, options: ObserveWorkflowOptions): Effect.Effect<void> =>
  WorkflowOutcome.match({
    completed: () => incrementCounter(options.completed, options.attributes),
    failed: () => incrementCounter(options.failed, options.attributes),
    interrupted: () => incrementCounter(options.interrupted, options.attributes),
  })(outcome).pipe(Effect.andThen(incrementOutcome(options, outcome)));

/**
 * Normalize an HTTP status code to its class label (e.g. `"2xx"`, `"4xx"`).
 *
 * **Details**
 *
 * Returns `"unknown"` for status codes outside the 100-599 range.
 *
 * **Example** (Map status codes to classes)
 *
 * ```ts import.meta.vitest name="Map status codes to classes"
 * import { statusClass } from "@beep/observability/Metric"
 *
 * statusClass(200) // => "2xx"
 * statusClass(404) // => "4xx"
 * statusClass(503) // => "5xx"
 * statusClass(999) // => "unknown"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const statusClass = (status: number): string => {
  if (status >= 100 && status < 600) {
    return `${Math.trunc(status / 100)}xx`;
  }

  return "unknown";
};

/**
 * Measure wall-clock elapsed milliseconds for an effect.
 *
 * **Details**
 *
 * Returns a tuple of `[result, elapsedMs]` without altering the inner
 * effect's success or failure semantics.
 *
 * **Example** (Measure effect elapsed time)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import { measureElapsedMillis } from "@beep/observability/Metric"
 *
 * const program = measureElapsedMillis(
 *   Effect.succeed("ok")
 * ).pipe(
 *   Effect.map(([value, elapsedMs]) => ({ value, elapsedMs }))
 * )
 *
 * console.log(Effect.runPromise(program))
 * ```
 *
 * @effects Reads the clock before and after the wrapped effect while preserving the wrapped effect's error and service channels.
 * @category observability
 * @since 0.0.0
 */
export const measureElapsedMillis = Effect.fn("measureElapsedMillis")(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>
): Effect.fn.Return<readonly [A, number], E, R> {
  return yield* pipe(
    Clock.currentTimeMillis,
    Effect.flatMap(
      Effect.fnUntraced(function* (startedAt) {
        return yield* effect.pipe(
          Effect.flatMap(
            Effect.fnUntraced(function* (value) {
              return yield* Clock.currentTimeMillis.pipe(
                Effect.map((endedAt) => [value, Math.max(0, endedAt - startedAt)] as const)
              );
            })
          )
        );
      })
    )
  );
});

/**
 * Track one timer metric around an effect.
 *
 * **Details**
 *
 * Records the wall-clock elapsed duration into the provided metric and
 * annotates the current span with `duration_ms`.
 *
 * **Example** (Track timer with attributes)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { trackDuration } from "@beep/observability/Metric"
 *
 * const timer = Metric.timer("user_create_duration")
 *
 * const createUser = Effect.succeed({ id: "user__1", name: "Alice" })
 *
 * const tracked = trackDuration(createUser, timer, { attributes: { service: "iam" } })
 *
 * console.log(Effect.runPromise(tracked))
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
const trackDurationImpl = Effect.fn("trackDurationImpl")(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  metric: Metric.Metric<Duration.Duration, unknown>,
  options: TrackDurationOptions
): Effect.fn.Return<A, E, R> {
  const startedAt = yield* Clock.currentTimeMillis;
  const exit = yield* Effect.exit(effect);
  const endedAt = yield* Clock.currentTimeMillis;
  const elapsedMs = Math.max(0, endedAt - startedAt);

  yield* Metric.update(withMetricAttributes(metric, options.attributes), Duration.millis(elapsedMs));
  yield* Effect.annotateCurrentSpan("duration_ms", elapsedMs);

  return yield* Exit.match(exit, {
    onFailure: Effect.failCause,
    onSuccess: Effect.succeed,
  });
});

/**
 * Tracks the elapsed duration of an Effect with a metric.
 *
 * **Example** (Track effect with timer)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { trackDuration } from "@beep/observability/Metric"
 *
 * const timer = Metric.timer("task_duration")
 * const program = trackDuration(Effect.succeed("ok"), timer)
 * console.log(Effect.runPromise(program))
 * ```
 *
 * @effects Updates the supplied metric and annotates the current span after the wrapped effect completes.
 * @category observability
 * @since 0.0.0
 */
export const trackDuration: {
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    metric: Metric.Metric<Duration.Duration, unknown>,
    options: TrackDurationOptionsInput
  ): Effect.Effect<A, E, R>;
  <A, E, R>(effect: Effect.Effect<A, E, R>, metric: Metric.Metric<Duration.Duration, unknown>): Effect.Effect<A, E, R>;
  (
    metric: Metric.Metric<Duration.Duration, unknown>,
    options: TrackDurationOptionsInput
  ): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  (
    metric: Metric.Metric<Duration.Duration, unknown>
  ): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
} = dual(
  isTrackDurationDataFirst,
  Effect.fn("trackDuration")(function* <A, E, R>(
    effect: Effect.Effect<A, E, R> | Metric.Metric<Duration.Duration, unknown>,
    metric: Metric.Metric<Duration.Duration, unknown> | Effect.Effect<A, E, R>,
    options?: TrackDurationOptionsInput | undefined
  ): Effect.fn.Return<A, E, R> {
    const normalizedOptions = normalizeTrackDurationOptions(options);

    if (Effect.isEffect(effect) && !Effect.isEffect(metric)) {
      return yield* trackDurationImpl(effect, metric, normalizedOptions);
    }

    if (Effect.isEffect(metric) && !Effect.isEffect(effect)) {
      return yield* trackDurationImpl(metric, effect, normalizedOptions);
    }

    return yield* Effect.die("Invalid trackDuration arguments");
  })
);

/**
 * Observe one workflow with start, terminal outcome, and duration metrics.
 *
 * **Details**
 *
 * Wraps an effect and records lifecycle counters (`started`, `completed`,
 * `failed`, `interrupted`) plus an optional duration metric. The `outcomes`
 * counter, when given, is incremented once at start and once at exit with a
 * `beep.outcome` attribute, replacing the four-counter family. The current
 * span is annotated with `workflow_name`, `workflow_duration_ms`, and
 * `workflow_outcome`.
 *
 * **Example** (Observe workflow lifecycle metrics)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { observeWorkflow } from "@beep/observability/Metric"
 *
 * const started = Metric.counter("workflow_started_total")
 * const completed = Metric.counter("workflow_completed_total")
 * const failed = Metric.counter("workflow_failed_total")
 * const duration = Metric.timer("workflow_duration")
 *
 * const myWorkflow = Effect.succeed("result")
 *
 * const observed = observeWorkflow()
 *
 * console.log(Effect.runPromise(observed))
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
const observeWorkflowImpl = Effect.fn("observeWorkflowImpl")(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options: ObserveWorkflowOptions
): Effect.fn.Return<A, E, R> {
  return yield* Clock.currentTimeMillis.pipe(
    Effect.flatMap(
      Effect.fnUntraced(function* (startedAt) {
        return yield* incrementCounter(options.started, options.attributes).pipe(
          Effect.andThen(incrementOutcome(options, "started")),
          Effect.andThen(Effect.annotateCurrentSpan("workflow_name", options.name)),
          Effect.andThen(effect),
          Effect.onExit(
            Effect.fnUntraced(function* (exit) {
              return yield* Clock.currentTimeMillis.pipe(
                Effect.flatMap(
                  Effect.fnUntraced(function* (endedAt) {
                    const durationMs = Math.max(0, endedAt - startedAt);
                    const outcome = workflowOutcomeFromExit(exit);
                    const outcomeEffect = incrementOutcomeCounter(outcome, options);
                    const durationEffect = P.isUndefined(options.duration)
                      ? Effect.void
                      : Metric.update(
                          withMetricAttributes(options.duration, options.attributes),
                          Duration.millis(durationMs)
                        );

                    return yield* Effect.annotateCurrentSpan({
                      workflow_duration_ms: durationMs,
                      workflow_outcome: outcome,
                    }).pipe(Effect.andThen(durationEffect), Effect.andThen(outcomeEffect));
                  })
                )
              );
            })
          )
        );
      })
    )
  );
});

/**
 * Observes workflow duration and outcome metrics for an Effect.
 *
 * **Example** (Observe workflow with counters)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { observeWorkflow } from "@beep/observability/Metric"
 *
 * const program = observeWorkflow(Effect.succeed("ok"), {
 *   completed: Metric.counter("workflow_completed_total"),
 *   name: "demo"
 * })
 * console.log(Effect.runPromise(program))
 * ```
 *
 * @effects Updates workflow metrics and annotates the current span while preserving the wrapped effect's result.
 * @category observability
 * @since 0.0.0
 */
export const observeWorkflow: {
  <A, E, R>(effect: Effect.Effect<A, E, R>, options: ObserveWorkflowOptions): Effect.Effect<A, E, R>;
  <A, E, R>(options: ObserveWorkflowOptions, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
  (options: ObserveWorkflowOptions): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
} = dual(
  isEffectPairDataFirst,
  Effect.fn("observeWorkflow")(function* <A, E, R>(
    effect: Effect.Effect<A, E, R> | ObserveWorkflowOptions,
    options: ObserveWorkflowOptions | Effect.Effect<A, E, R> | undefined
  ): Effect.fn.Return<A, E, R> {
    if (Effect.isEffect(effect) && P.isNotUndefined(options) && !Effect.isEffect(options)) {
      return yield* observeWorkflowImpl(effect, options);
    }

    if (!Effect.isEffect(effect) && Effect.isEffect(options)) {
      return yield* observeWorkflowImpl(options, effect);
    }

    return yield* Effect.die("Invalid observeWorkflow arguments");
  })
);

/**
 * Observe one HTTP request with success and failure metrics.
 *
 * **Details**
 *
 * Wraps an effect whose error type carries a `status` field. Records
 * `requestsTotal` and `requestDuration` metrics with `method`, `route`,
 * and `status_class` attributes. The current span is annotated with
 * `http_status`, `http_status_class`, and `http_request_duration_ms`.
 *
 * **Example** (Observe HTTP request metrics)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { observeHttpRequest } from "@beep/observability/Metric"
 *
 * const requestsTotal = Metric.counter("http_requests_total")
 * const requestDuration = Metric.timer("http_request_duration")
 *
 * const handler = Effect.succeed({ id: 1, name: "Alice" })
 *
 * const observed = observeHttpRequest()
 *
 * console.log(Effect.runPromise(observed))
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
const observeHttpRequestImpl = Effect.fn("observeHttpRequestImpl")(function* <
  A,
  E extends {
    readonly status: number;
  },
  R,
>(effect: Effect.Effect<A, E, R>, options: ObserveHttpRequestOptions): Effect.fn.Return<A, E, R> {
  return yield* Clock.currentTimeMillis.pipe(
    Effect.flatMap(
      Effect.fnUntraced(function* (startedAt) {
        return yield* effect.pipe(
          Effect.matchEffect({
            onFailure: Effect.fnUntraced(function* (error) {
              return yield* Clock.currentTimeMillis.pipe(
                Effect.flatMap(
                  Effect.fnUntraced(function* (endedAt) {
                    const durationMs = Math.max(0, endedAt - startedAt);
                    const attributes = {
                      method: options.method,
                      route: options.route,
                      status_class: statusClass(error.status),
                    };

                    return yield* Effect.annotateCurrentSpan({
                      http_status: error.status,
                      http_status_class: statusClass(error.status),
                      http_request_duration_ms: durationMs,
                    }).pipe(
                      Effect.andThen(Metric.update(Metric.withAttributes(options.requestsTotal, attributes), 1)),
                      Effect.andThen(
                        Metric.update(
                          Metric.withAttributes(options.requestDuration, attributes),
                          Duration.millis(durationMs)
                        )
                      ),
                      Effect.andThen(Effect.fail(error))
                    );
                  })
                )
              );
            }),
            onSuccess: Effect.fnUntraced(function* (value) {
              return yield* Clock.currentTimeMillis.pipe(
                Effect.flatMap(
                  Effect.fnUntraced(function* (endedAt) {
                    const durationMs = Math.max(0, endedAt - startedAt);
                    const attributes = {
                      method: options.method,
                      route: options.route,
                      status_class: statusClass(options.successStatus),
                    };

                    return yield* Effect.annotateCurrentSpan({
                      http_status: options.successStatus,
                      http_status_class: statusClass(options.successStatus),
                      http_request_duration_ms: durationMs,
                    }).pipe(
                      Effect.andThen(Metric.update(Metric.withAttributes(options.requestsTotal, attributes), 1)),
                      Effect.andThen(
                        Metric.update(
                          Metric.withAttributes(options.requestDuration, attributes),
                          Duration.millis(durationMs)
                        )
                      ),
                      Effect.as(value)
                    );
                  })
                )
              );
            }),
          })
        );
      })
    )
  );
});

/**
 * Observes HTTP request duration and status metrics for an Effect.
 *
 * **Example** (Observe HTTP request duration)
 *
 * ```typescript
 * import * as Effect from "effect/Effect";
 * import * as Metric from "effect/Metric";
 * import { observeHttpRequest } from "@beep/observability/Metric"
 *
 * const program = observeHttpRequest(Effect.succeed("ok"), {
 *   method: "GET",
 *   requestDuration: Metric.timer("http_request_duration"),
 *   requestsTotal: Metric.counter("http_requests_total"),
 *   route: "/health",
 *   successStatus: 200
 * })
 * console.log(Effect.runPromise(program))
 * ```
 *
 * @effects Updates HTTP request metrics and annotates the current span with request status and duration.
 * @category observability
 * @since 0.0.0
 */
export const observeHttpRequest: {
  <
    A,
    E extends {
      readonly status: number;
    },
    R,
  >(
    effect: Effect.Effect<A, E, R>,
    options: ObserveHttpRequestOptions
  ): Effect.Effect<A, E, R>;
  <
    A,
    E extends {
      readonly status: number;
    },
    R,
  >(
    options: ObserveHttpRequestOptions,
    effect: Effect.Effect<A, E, R>
  ): Effect.Effect<A, E, R>;
  (
    options: ObserveHttpRequestOptions
  ): <
    A,
    E extends {
      readonly status: number;
    },
    R,
  >(
    effect: Effect.Effect<A, E, R>
  ) => Effect.Effect<A, E, R>;
} = dual(
  isEffectPairDataFirst,
  Effect.fn("observeHttpRequest")(function* <
    A,
    E extends {
      readonly status: number;
    },
    R,
  >(
    effect: Effect.Effect<A, E, R> | ObserveHttpRequestOptions,
    options: ObserveHttpRequestOptions | Effect.Effect<A, E, R> | undefined
  ): Effect.fn.Return<A, E, R> {
    if (Effect.isEffect(effect) && P.isNotUndefined(options) && !Effect.isEffect(options)) {
      return yield* observeHttpRequestImpl(effect, options);
    }

    if (!Effect.isEffect(effect) && Effect.isEffect(options)) {
      return yield* observeHttpRequestImpl(options, effect);
    }

    return yield* Effect.die("Invalid observeHttpRequest arguments");
  })
);
