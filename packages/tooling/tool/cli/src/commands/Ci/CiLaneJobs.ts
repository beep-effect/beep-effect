/**
 * The descriptor of each CI lane, looked up by lane id.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { CI_LANE_DESCRIPTORS, CiLaneId } from "./CiLane.ts";
import type { CiLaneDescriptor } from "./CiLane.ts";

/**
 * The check-context prefix every heavy lane reports under: check.yml's
 * `Heavy` job calls heavy.yml, so its jobs report as `Heavy / <job>`.
 *
 * **Example** (Recognise a heavy context)
 *
 * ```ts
 * import { HEAVY_CONTEXT_PREFIX } from "@beep/repo-cli/commands/Ci"
 *
 * console.log("Heavy / Check".startsWith(HEAVY_CONTEXT_PREFIX)) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const HEAVY_CONTEXT_PREFIX = "Heavy / ";

const isCiLaneId = S.is(CiLaneId);

const LANE_DESCRIPTORS: ReadonlyArray<readonly [CiLaneId, CiLaneDescriptor]> = A.getSomes(
  A.map(CI_LANE_DESCRIPTORS, (descriptor) =>
    O.map(O.liftPredicate(descriptor.id, isCiLaneId), (lane) => [lane, descriptor] as const)
  )
);
const DESCRIPTOR_BY_LANE: HashMap.HashMap<CiLaneId, CiLaneDescriptor> = HashMap.fromIterable(LANE_DESCRIPTORS);

/**
 * The descriptor of a lane.
 *
 * **Details**
 *
 * Every lane id has exactly one descriptor (the conservation test in
 * `ci-lane-jobs.test.ts` holds it), so the lookup is total.
 * Only runnable lanes have a descriptor here: `pr-size` and `dependency-review` are checks, not
 * lanes.
 *
 * **Example** (Read a lane's reporting job)
 *
 * ```ts import.meta.vitest name="Read a lane's reporting job"
 * import { ciLaneDescriptor } from "@beep/repo-cli/commands/Ci/CiLaneJobs"
 *
 * ciLaneDescriptor("check").contextName // => "Heavy / Check"
 * ciLaneDescriptor("check").workflow // => "heavy"
 * ```
 *
 * @param lane - The lane to look up.
 * @returns Its workflow, reporting job and required flag.
 * @category utilities
 * @since 0.0.0
 */
export const ciLaneDescriptor = (lane: CiLaneId): CiLaneDescriptor => HashMap.getUnsafe(DESCRIPTOR_BY_LANE, lane);
