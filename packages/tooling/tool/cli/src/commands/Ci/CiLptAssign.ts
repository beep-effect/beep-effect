/**
 * Longest-processing-time-first packing, the rule every measured CI split uses.
 *
 * **Details**
 *
 * The CLI package's Vitest configuration loads this module, so it imports Effect modules only.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as N from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";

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
 * currently lightest bin, ties broken by the lowest bin index. With unique keys the result depends
 * on the items and not on their order, so jobs that pack the same items separately agree on every
 * bin.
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
  const bins = A.makeBy(Math.max(1, binCount), (): { load: number; items: Array<A> } => ({ load: 0, items: [] }));
  for (const item of ordered) {
    const lightest = A.reduce(bins, A.headNonEmpty(bins), (best, bin) => (bin.load < best.load ? bin : best));
    lightest.load += item.weight;
    lightest.items.push(item.value);
  }
  return A.map(bins, (bin) => ({ load: bin.load, items: bin.items }));
});

/**
 * One collected test file for {@link divideTestFiles}.
 *
 * @category models
 * @since 0.0.0
 */
export interface TestFileToDivide<A> {
  /** Package-relative path, the key of its saved timing. */
  readonly file: string;
  /** Tie-break key, unique among the divided files. */
  readonly key: string;
  readonly value: A;
}

/**
 * Divide test files over hosted shards by their saved timings.
 *
 * **Details**
 *
 * Every given file lands in exactly one shard, whatever the timings say. A file without a timing
 * weighs as much as the average timed file among those given, and with no timings at all every file
 * weighs the same. Every file weighs at least a millisecond, so files saved as 0 ms still spread
 * out. Timings of files that are not given are ignored.
 *
 * **Example** (Divide a new file along with two timed ones)
 *
 * ```ts import.meta.vitest name="Divide a new file along with two timed ones"
 * import { divideTestFiles } from "@beep/repo-cli/commands/Ci"
 *
 * const shards = divideTestFiles({
 *   fileMilliseconds: { "test/a.test.ts": 900, "test/b.test.ts": 300, "test/deleted.test.ts": 5000 },
 *   files: [
 *     { key: "a", file: "test/a.test.ts", value: "a" },
 *     { key: "b", file: "test/b.test.ts", value: "b" },
 *     { key: "new", file: "test/new.test.ts", value: "new" },
 *   ],
 *   shardCount: 2,
 * })
 * shards.map((shard) => shard.items) // => [["a"], ["new", "b"]]
 * ```
 *
 * @param options - The files, the saved milliseconds by file and how many shards to fill.
 * @returns `shardCount` shards with their estimated milliseconds and their files.
 * @category utilities
 * @since 0.0.0
 */
export const divideTestFiles = <A>(options: {
  readonly fileMilliseconds: Readonly<Record<string, number>>;
  readonly files: ReadonlyArray<TestFileToDivide<A>>;
  readonly shardCount: number;
}): ReadonlyArray<LptBin<A>> => {
  const { fileMilliseconds, files, shardCount } = options;
  const timed = A.getSomes(A.map(files, ({ file }) => R.get(fileMilliseconds, file)));
  const averageMilliseconds = A.isReadonlyArrayNonEmpty(timed) ? N.sumAll(timed) / A.length(timed) : 1;
  return lptAssign(
    A.map(files, ({ file, key, value }) => ({
      key,
      value,
      weight: Math.max(
        1,
        O.getOrElse(R.get(fileMilliseconds, file), () => averageMilliseconds)
      ),
    })),
    shardCount
  );
};
