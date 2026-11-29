/**
 * Throughput layout of the Test Unit and Test Integration lanes for `main` push runs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { A, Str } from "@beep/utils";
import { constant, dual, pipe } from "effect/Function";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { CI_LANE_PARTITIONS, CiLanePartitionId, ciPushLegId } from "./CiLanePartitions.ts";
import { lptAssign } from "./CiPartitions.command.ts";
import type { CiLanePartition } from "./CiLanePartitions.ts";

const $I = $RepoCliId.create("commands/Ci/CiPushLegs");

/**
 * The 20-minute `timeout-minutes` of the `test-unit-shard` and `test-integration-shard` jobs, in seconds.
 *
 * **Example** (Read the shard timeout)
 *
 * ```ts
 * import { CI_PUSH_LEG_TIMEOUT_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_PUSH_LEG_TIMEOUT_SECONDS / 60) // 20
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_PUSH_LEG_TIMEOUT_SECONDS = 1200;

/**
 * Seconds a push leg spends outside its test steps, read at p99 over the green shard jobs of
 * 105 `main` push runs on 2026-11-21..27 (p50 86 s, p95 117 s).
 *
 * **Example** (Read the setup allowance)
 *
 * ```ts
 * import { CI_PUSH_LEG_SETUP_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_PUSH_LEG_SETUP_SECONDS) // 160
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_PUSH_LEG_SETUP_SECONDS = 160;

/**
 * Median seconds one shard job spends outside its test step, over the same 105 push runs; a leg of `n`
 * partitions saves `n - 1` of them.
 *
 * **Example** (Read the per-job setup a leg shares)
 *
 * ```ts
 * import { CI_PUSH_LEG_SHARED_SETUP_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_PUSH_LEG_SHARED_SETUP_SECONDS) // 86
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_PUSH_LEG_SHARED_SETUP_SECONDS = 86;

/**
 * Projected seconds a push leg may take: 80% of the shard timeout, so the slowest runner still reports its
 * own failure before the job is cancelled.
 *
 * **Example** (Read the leg budget)
 *
 * ```ts
 * import { CI_PUSH_LEG_BUDGET_SECONDS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_PUSH_LEG_BUDGET_SECONDS) // 960
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_PUSH_LEG_BUDGET_SECONDS = 960;

/**
 * **Example** (Recognize a push leg lane)
 *
 * ```ts
 * import { CiPushLegLane } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CiPushLegLane.is["test-unit"]("test-unit"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CiPushLegLane = LiteralKit(["test-unit", "test-integration"]).pipe(
  $I.annoteSchema("CiPushLegLane", {
    description: "Test lane whose partitions a main push run groups into coarser legs.",
  })
);

/**
 * **Example** (Type a push leg lane)
 *
 * ```ts
 * import type { CiPushLegLane } from "@beep/repo-cli/commands/Ci"
 *
 * const lane: CiPushLegLane = "test-integration"
 * console.log(lane)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type CiPushLegLane = typeof CiPushLegLane.Type;

/**
 * **Details**
 *
 * A leg runs its partitions one after another in one hosted job, each with
 * its own coverage output and manifest, so Coverage Regression reads the same
 * per-partition manifests as in the full layout. `id` is the member ids
 * joined by `+`; a one-partition leg carries the partition's own id, so its
 * job keeps the full layout's name.
 *
 * **Example** (Describe a two-partition leg)
 *
 * ```ts
 * import { CiPushLeg } from "@beep/repo-cli/commands/Ci"
 *
 * const leg = CiPushLeg.make({
 *   id: "repo-cli-1+repo-cli-6",
 *   lane: "test-unit",
 *   partitions: ["repo-cli-1", "repo-cli-6"],
 *   projectedSeconds: 944,
 * })
 * console.log(leg.partitions.length) // 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class CiPushLeg extends S.Opaque<CiPushLeg, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.NonEmptyString,
    lane: CiPushLegLane,
    partitions: S.NonEmptyArray(CiLanePartitionId),
    projectedSeconds: S.Finite.check(S.isGreaterThanOrEqualTo(0)),
  }).pipe(
    $I.annoteSchema("CiPushLeg", {
      description:
        "One hosted job of a main push run: the partitions it runs in order and its projected seconds (setup allowance plus their measured file seconds).",
    })
  )
) {}

const familyOf = (partition: CiLanePartition): string =>
  P.isUndefined(partition.shard) ? partition.id : A.join(partition.packages, " ");

const projectedSeconds = (members: ReadonlyArray<CiLanePartition>, setupSeconds: number): number =>
  setupSeconds + Num.sumAll(A.map(members, (member) => member.weightSeconds));

const familyLegs = (
  family: A.NonEmptyReadonlyArray<CiLanePartition>,
  tableIndex: (partition: CiLanePartition) => number,
  budgetSeconds: number,
  setupSeconds: number
): ReadonlyArray<A.NonEmptyReadonlyArray<CiLanePartition>> => {
  const items = A.map(family, (partition) => ({
    key: Str.padStart(4, "0")(`${tableIndex(partition)}`),
    value: partition,
    weight: partition.weightSeconds,
  }));
  const fits = (binCount: number) =>
    A.every(lptAssign(items, binCount), (bin) => bin.load + setupSeconds <= budgetSeconds);
  const binCount = O.getOrElse(A.findFirst(A.range(1, A.length(family)), fits), () => A.length(family));
  return A.flatMap(lptAssign(items, binCount), (bin) =>
    A.match(A.sort(bin.items, Order.mapInput(Order.Number, tableIndex)), {
      onEmpty: A.empty<A.NonEmptyReadonlyArray<CiLanePartition>>,
      onNonEmpty: A.of,
    })
  );
};

/**
 * Group one lane table's test partitions into push legs.
 *
 * **Details**
 *
 * The full layout's partitions are the input, so every partition, and with it
 * every test file, is in exactly one leg. An unsharded bin stays its own leg.
 * The Vitest shards of one package are packed by {@link lptAssign} on their
 * measured file seconds into the fewest legs whose projection (setup allowance
 * plus member seconds) stays within the budget. Legs and their members follow
 * table order.
 *
 * **Example** (Pair two shards under a budget)
 *
 * ```ts
 * import { CI_LANE_PARTITIONS, ciPushLegs } from "@beep/repo-cli/commands/Ci"
 *
 * const legs = ciPushLegs(CI_LANE_PARTITIONS, 960, 160)
 * console.log(legs.every((leg) => leg.projectedSeconds <= 960))
 * ```
 *
 * @param partitions - A partition table (lint partitions are ignored).
 * @param budgetSeconds - The projected seconds a leg may take.
 * @param setupSeconds - The setup allowance counted once per leg.
 * @returns The push legs of the Test Unit lane, then of the Test Integration lane.
 * @category utilities
 * @since 0.0.0
 */
export const ciPushLegs: {
  (
    budgetSeconds: number,
    setupSeconds: number
  ): (partitions: ReadonlyArray<CiLanePartition>) => ReadonlyArray<CiPushLeg>;
  (partitions: ReadonlyArray<CiLanePartition>, budgetSeconds: number, setupSeconds: number): ReadonlyArray<CiPushLeg>;
} = dual(
  3,
  (
    partitions: ReadonlyArray<CiLanePartition>,
    budgetSeconds: number,
    setupSeconds: number
  ): ReadonlyArray<CiPushLeg> => {
    const tableIndex = (partition: CiLanePartition): number =>
      O.getOrElse(
        A.findFirstIndex(partitions, (candidate) => candidate.id === partition.id),
        constant(A.length(partitions))
      );
    return A.flatMap(CiPushLegLane.literals, (lane) =>
      pipe(
        partitions,
        A.filter((partition) => partition.lane === lane),
        A.groupBy(familyOf),
        (families) =>
          A.flatMap(R.values(families), (family) => familyLegs(family, tableIndex, budgetSeconds, setupSeconds)),
        A.sort(
          Order.mapInput(Order.Number, (members: A.NonEmptyReadonlyArray<CiLanePartition>) =>
            tableIndex(A.headNonEmpty(members))
          )
        ),
        A.map((members) => {
          const ids = A.map(members, (member) => member.id);
          return CiPushLeg.make({
            id: ciPushLegId(ids),
            lane,
            partitions: ids,
            projectedSeconds: projectedSeconds(members, setupSeconds),
          });
        })
      )
    );
  }
);

/**
 * The push legs of the committed partition table at the committed budget.
 *
 * **Example** (Count the push legs)
 *
 * ```ts
 * import { CI_PUSH_LEGS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(CI_PUSH_LEGS.length > 0)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CI_PUSH_LEGS: ReadonlyArray<CiPushLeg> = ciPushLegs(
  CI_LANE_PARTITIONS,
  CI_PUSH_LEG_BUDGET_SECONDS,
  CI_PUSH_LEG_SETUP_SECONDS
);
