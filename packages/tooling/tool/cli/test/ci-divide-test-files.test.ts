import { divideTestFiles } from "@beep/repo-cli/commands/Ci/CiLptAssign";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as N from "effect/Number";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";

const Milliseconds = S.Int.check(S.isBetween({ minimum: 0, maximum: 60_000 }));
const FileName = S.Int.check(S.isBetween({ minimum: 0, maximum: 60 }));
const ShardCount = S.Int.check(S.isBetween({ minimum: 1, maximum: 20 }));

const divide = (files: ReadonlyArray<string>, fileMilliseconds: Readonly<Record<string, number>>, shardCount: number) =>
  A.map(
    divideTestFiles({
      fileMilliseconds,
      files: A.map(files, (file) => ({ file, key: file, value: file })),
      shardCount,
    }),
    (shard) => shard.items
  );

it.prop(
  "every file lands in exactly one shard, the same one in every job, whatever the saved timings say",
  [S.Tuple([S.Array(FileName), S.Array(S.Tuple([FileName, Milliseconds])), ShardCount])],
  ([[names, timed, shardCount]]) => {
    const files = A.dedupe(A.map(names, String));
    const fileMilliseconds = R.fromEntries(A.map(timed, ([name, milliseconds]) => [String(name), milliseconds]));
    const shards = divide(files, fileMilliseconds, shardCount);
    expect(shards).toHaveLength(shardCount);
    expect(A.sort(A.flatten(shards), Order.String)).toEqual(A.sort(files, Order.String));
    expect(divide(A.reverse(files), fileMilliseconds, shardCount)).toEqual(shards);
  },
  { arbitrary: fcRuns(200) }
);

it("weighs a file without a timing as the average timed one", () => {
  const files = ["long.test.ts", "new-1.test.ts", "new-2.test.ts", "short.test.ts"];
  expect(divide(files, { "long.test.ts": 900, "short.test.ts": 100, "deleted.test.ts": 9000 }, 2)).toEqual([
    ["long.test.ts", "short.test.ts"],
    ["new-1.test.ts", "new-2.test.ts"],
  ]);
});

it("spreads the files evenly when no timing is saved, or every saved timing is 0 ms", () => {
  const files = A.makeBy(29, (index) => `test/${index}.test.ts`);
  const zeros = R.fromEntries(A.map(files, (file) => [file, 0] as const));
  for (const timings of [{}, zeros]) {
    const sizes = A.map(divide(files, timings, 14), A.length);
    expect(N.sumAll(sizes)).toBe(29);
    expect(A.dedupe(A.sort(sizes, Order.Number))).toEqual([2, 3]);
  }
});
