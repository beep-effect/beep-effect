/**
 * Longest-processing-time-first packing, the rule every measured CI split uses.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as Order from "effect/Order";

/**
 * One weighted item for {@link lptAssign}.
 *
 * @category models
 * @since 0.0.0
 */
export interface LptItem<A> {
  /** Stable tie-break key; items of equal weight are placed in ascending key order. */
  readonly key: string;
  readonly value: A;
  /** Non-negative cost. */
  readonly weight: number;
}

/**
 * One bin produced by {@link lptAssign}.
 *
 * @category models
 * @since 0.0.0
 */
export interface LptBin<A> {
  readonly items: ReadonlyArray<A>;
  readonly load: number;
}

/**
 * Longest-processing-time-first assignment into a fixed number of bins.
 *
 * **Details**
 *
 * Items are sorted by descending weight, ties broken by ascending key, and each goes to the
 * currently lightest bin, ties broken by the lowest bin index. The result is deterministic for a
 * given input, which is what a committed plan needs; it is the same rule the 2026-11-06 repo-cli
 * plan was built with (`docs/reports/ci-test-scheduling-2026-11-06.md`).
 *
 * **Example** (Pack four files into two bins)
 *
 * ```ts import.meta.vitest name="Pack four files into two bins"
 * import { lptAssign } from "@beep/repo-cli/commands/Ci"
 *
 * const bins = lptAssign(
 *   [
 *     { key: "a", weight: 4, value: "a" },
 *     { key: "b", weight: 3, value: "b" },
 *     { key: "c", weight: 2, value: "c" },
 *     { key: "d", weight: 1, value: "d" },
 *   ],
 *   2
 * )
 * bins.map((bin) => bin.load) // => [5, 5]
 * ```
 *
 * @param items - The weighted items.
 * @param binCount - How many bins to fill (at least one).
 * @returns `binCount` bins with their loads and items in assignment order.
 * @category utilities
 * @since 0.0.0
 */
export const lptAssign: {
  <A>(items: ReadonlyArray<LptItem<A>>, binCount: number): ReadonlyArray<LptBin<A>>;
  (binCount: number): <A>(items: ReadonlyArray<LptItem<A>>) => ReadonlyArray<LptBin<A>>;
} = dual(2, <A>(items: ReadonlyArray<LptItem<A>>, binCount: number): ReadonlyArray<LptBin<A>> => {
  const ordered = A.sort(
    items,
    Order.combine(
      Order.mapInput(Order.flip(Order.Number), (item: LptItem<A>) => item.weight),
      Order.mapInput(Order.String, (item: LptItem<A>) => item.key)
    )
  );
  const bins: Array<{ load: number; items: Array<A> }> = A.makeBy(Math.max(1, binCount), () => ({
    load: 0,
    items: [],
  }));
  for (const item of ordered) {
    const lightest = A.reduce(bins, 0, (best, bin, index) => (bin.load < (bins[best]?.load ?? 0) ? index : best));
    const bin = bins[lightest];
    if (bin !== undefined) {
      bin.load += item.weight;
      bin.items.push(item.value);
    }
  }
  return A.map(bins, (bin) => ({ load: bin.load, items: bin.items }));
});
