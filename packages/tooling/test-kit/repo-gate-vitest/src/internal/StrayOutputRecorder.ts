/**
 * Reads the stray output of a run: what it wrote around the runner's console
 * capture. This adapter patches no stream, so it captures nothing itself. A
 * capture that some other party publishes on Vitest's `Logger` under
 * {@link STRAY_OUTPUT_SOURCE} is read at the end of a run.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { pipe } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { StrayOutput } from "@beep/gate-report/StrayOutput"

/**
 * The key a stray-output capture publishes its snapshot source under, on the
 * Vitest `Logger` whose streams it wraps. `Symbol.for`, so two copies of
 * this module meet on it.
 *
 * @category constants
 */
export const STRAY_OUTPUT_SOURCE: unique symbol = Symbol.for("@beep/repo-gate-vitest/stray-output")

const isStrayOutput = S.is(StrayOutput)

const snapshotOf = (source: unknown): O.Option<StrayOutput> =>
  pipe(
    O.liftPredicate(source, P.hasProperty("snapshot")),
    O.map((value) => value.snapshot),
    O.filter(P.isFunction),
    O.flatMap((snapshot) =>
      pipe(
        Result.try(() => snapshot()),
        Result.getSuccess
      )
    ),
    O.flatMap((value: unknown) => (O.isOption(value) ? value : O.fromNullishOr(value))),
    O.filter(isStrayOutput)
  )

/**
 * Read the current run's stray output from a Vitest `Logger` a capture was
 * published on; none when nothing was published or the run wrote nothing.
 *
 * @category utilities
 */
export const readStrayOutput = (logger: unknown): O.Option<StrayOutput> =>
  pipe(
    O.liftPredicate(logger, P.hasProperty(STRAY_OUTPUT_SOURCE)),
    O.flatMap((value) => snapshotOf(value[STRAY_OUTPUT_SOURCE]))
  )
