/**
 * Pure fail-on-growth ratchet diff classification.
 *
 * **Details**
 *
 * A set-membership ratchet keys each finding and fails when the current set
 * introduces a finding absent from the committed baseline.
 * {@link diffMembership} classifies differences (introduced / resolved)
 * generically over any keyed finding.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, pipe } from "@beep/utils";
import type * as Equivalence from "effect/Equivalence";
import type * as Order from "effect/Order";

/**
 * Classify a current keyed finding set against its committed baseline.
 *
 * **Details**
 *
 * A finding is introduced when no baseline finding is equivalent to it,
 * and resolved when no current finding is
 * equivalent to a baseline finding. Both directions are filtered with the same
 * `equivalence` and re-sorted with `order` so output is deterministic
 * regardless of input ordering. `introduced` (current findings missing from the
 * baseline) is the failure signal; `resolved` (baseline findings no longer
 * present) is the tighten-baseline nudge.
 *
 * **Example** (Diff a membership)
 *
 * ```ts
 * import { diffMembership } from "@beep/repo-cli/test/Ratchet"
 * import * as Order from "effect/Order";
 * const diff = diffMembership({
 *   current: ["a", "c"],
 *   baseline: ["a", "b"],
 *   equivalence: (left: string, right: string) => left === right,
 *   order: Order.String
 * })
 * console.log(diff.introduced) // ["c"]
 * console.log(diff.resolved) // ["b"]
 * ```
 *
 * @param input - Current and baseline finding arrays plus the finding
 * equivalence and total order.
 * @returns The membership diff with introduced, resolved, and both counts.
 * @category classification
 * @since 0.0.0
 */
export const diffMembership = <Finding>(input: {
  readonly current: ReadonlyArray<Finding>;
  readonly baseline: ReadonlyArray<Finding>;
  readonly equivalence: Equivalence.Equivalence<Finding>;
  readonly order: Order.Order<Finding>;
}): {
  readonly currentCount: number;
  readonly baselineCount: number;
  readonly introduced: ReadonlyArray<Finding>;
  readonly resolved: ReadonlyArray<Finding>;
} => {
  const missingFrom = (source: ReadonlyArray<Finding>, target: ReadonlyArray<Finding>): ReadonlyArray<Finding> =>
    pipe(
      source,
      A.filter((finding) => !A.some(target, (candidate) => input.equivalence(candidate, finding))),
      A.sort(input.order)
    );

  return {
    currentCount: A.length(input.current),
    baselineCount: A.length(input.baseline),
    introduced: missingFrom(input.current, input.baseline),
    resolved: missingFrom(input.baseline, input.current),
  };
};
