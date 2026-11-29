/** @since 0.0.0 */
import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import { AdmissionPressureStamp } from "./QualityScheduler.schemas.ts";

const $I = $RepoCliId.create("internal/repo-run/AdmissionBackpressure");
const HOSTED_DEADLINE_MILLIS = 600_000;

const waitFields = {
  ...Struct.pick(AdmissionPressureStamp.fields, ["capacityTokens", "activeTokens", "memAvailableGib"]),
  waitedMillis: S.Int.check(S.isGreaterThanOrEqualTo(0)),
};

/**
 * **Example** (Represent an active local wait)
 *
 * ```ts
 * import { AdmissionBackpressure } from "@beep/repo-cli/test/RepoRun"
 *
 * const wait = AdmissionBackpressure.cases.Waiting.make({
 *   waitedMillis: 30_000, capacityTokens: 5, activeTokens: 5, memAvailableGib: 40
 * })
 * console.log(wait._tag) // "Waiting"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AdmissionBackpressure = S.TaggedUnion({
  Waiting: waitFields,
  InspectHolders: waitFields,
  PushToHosted: {
    ...waitFields,
    waitedMillis: S.Int.check(S.isGreaterThanOrEqualTo(HOSTED_DEADLINE_MILLIS)),
  },
  Settled: {},
}).pipe(
  $I.annoteSchema("AdmissionBackpressure", {
    description:
      "Advisory for a local admission wait, including the option to defer proof to hosted CI at ten minutes.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type AdmissionBackpressure = typeof AdmissionBackpressure.Type;

/**
 * Find the current advisory milestone from the elapsed admission wait.
 *
 * **Example** (Check the ten-minute boundary)
 *
 * ```ts
 * import { admissionEscalationLevel } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(admissionEscalationLevel(599_999), admissionEscalationLevel(600_000)) // 1 2
 * ```
 *
 * @internal
 * @category admission
 * @since 0.0.0
 */
export const admissionEscalationLevel = (waitedMillis: number): 0 | 1 | 2 => {
  if (waitedMillis >= HOSTED_DEADLINE_MILLIS) return 2;
  return waitedMillis >= 120_000 ? 1 : 0;
};
