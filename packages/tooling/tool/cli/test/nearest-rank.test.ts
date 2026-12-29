import { nearestRank } from "@beep/repo-cli/test/SharedInternals";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { A } from "@beep/utils";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";

describe("shared nearest rank", () => {
  const oracleNearestRank = (values: ReadonlyArray<number>, quantile: number): O.Option<number> => {
    const sorted = A.sort(values, Order.Number);
    return A.length(sorted) === 0 ? O.none() : O.fromNullishOr(sorted[Math.ceil(quantile * A.length(sorted)) - 1]);
  };

  it.prop(
    "matches a plain nearest-rank count for every quantile in (0, 1]",
    {
      values: S.Array(S.Finite),
      quantile: S.Finite.check(S.isGreaterThan(0), S.isLessThanOrEqualTo(1)),
    },
    ({ values, quantile }) => {
      expect(nearestRank(values, quantile)).toEqual(oracleNearestRank(values, quantile));
    },
    { arbitrary: fcRuns(60) }
  );

  it("clamps the rank and has no percentile for an empty sample", () => {
    assertSome(nearestRank([3, 1, 2], 0), 1);
    assertSome(nearestRank(0.5)([40, 10, 30, 20]), 20);
    assertNone(nearestRank([], 0.95));
  });
});
