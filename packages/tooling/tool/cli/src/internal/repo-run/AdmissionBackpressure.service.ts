/** @since 0.0.0 */
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import { AdmissionBackpressure, admissionEscalationLevel } from "./AdmissionBackpressure.schemas.ts";
import type { AdmissionJournalEvent } from "./AdmissionJournal.ts";
import type { AdmissionPressureStamp, YeetAdmissionTicket } from "./QualityScheduler.schemas.ts";

const $I = $RepoCliId.create("internal/repo-run/AdmissionBackpressure");

interface AdmissionWaitObservation {
  readonly nowMillis: number;
  readonly pressure: Pick<AdmissionPressureStamp, "capacityTokens" | "activeTokens" | "memAvailableGib">;
  readonly startedAtMillis: number;
  readonly ticket: Pick<YeetAdmissionTicket, "nonce" | "pid">;
}

/**
 * Evaluates admission backpressure from the caller's wait, journal transitions and current scheduler pressure.
 *
 * **Example** (Resolve the policy from context)
 *
 * ```ts
 * import { AdmissionBackpressurePolicy, AdmissionBackpressureLive } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect"
 *
 * const policy = AdmissionBackpressurePolicy.pipe(Effect.provide(AdmissionBackpressureLive))
 * console.log(Effect.isEffect(policy)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class AdmissionBackpressurePolicy extends Context.Service<
  AdmissionBackpressurePolicy,
  {
    readonly evaluate: (
      observation: AdmissionWaitObservation,
      events: ReadonlyArray<AdmissionJournalEvent>
    ) => AdmissionBackpressure;
  }
>()($I`AdmissionBackpressurePolicy`) {}

const hasSettled = ({ ticket, nowMillis }: AdmissionWaitObservation, event: AdmissionJournalEvent): boolean => {
  if (event._tag === "admission-routed" || event.nonce !== ticket.nonce || event.pid !== ticket.pid) return false;
  return Match.valueTags(event, {
    "admission-enqueued": () => false,
    "admission-admitted": ({ admittedAtMillis }) => admittedAtMillis <= nowMillis,
    "admission-withdrawn": ({ withdrawnAtMillis }) => withdrawnAtMillis <= nowMillis,
    "admission-released": ({ releasedAtMillis }) => releasedAtMillis <= nowMillis,
    "admission-ticket-evicted": ({ evictedAtMillis }) => evictedAtMillis <= nowMillis,
    "admission-lease-evicted": ({ evictedAtMillis }) => evictedAtMillis <= nowMillis,
  });
};

const foldAdmissionBackpressure: Context.Service.Shape<typeof AdmissionBackpressurePolicy>["evaluate"] = (
  observation,
  events
) => {
  if (A.some(events, (event) => hasSettled(observation, event))) {
    return AdmissionBackpressure.cases.Settled.make({});
  }
  const waitedMillis = Math.max(0, observation.nowMillis - observation.startedAtMillis);
  const wait = { ...observation.pressure, waitedMillis };
  return Match.value(admissionEscalationLevel(waitedMillis)).pipe(
    Match.when(0, () => AdmissionBackpressure.cases.Waiting.make(wait)),
    Match.when(1, () => AdmissionBackpressure.cases.InspectHolders.make(wait)),
    Match.when(2, () => AdmissionBackpressure.cases.PushToHosted.make(wait)),
    Match.exhaustive
  );
};

/**
 * Supplies the admission advisory policy without acquiring any host services.
 *
 * **Example** (Evaluate a wait without journal rows)
 *
 * ```ts
 * import { AdmissionBackpressurePolicy, AdmissionBackpressureLive } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect"
 *
 * const verdict = AdmissionBackpressurePolicy.useSync(({ evaluate }) => evaluate({
 *   ticket: { nonce: "proof", pid: 42 },
 *   startedAtMillis: 5_000,
 *   nowMillis: 605_000,
 *   pressure: { capacityTokens: 5, activeTokens: 5, memAvailableGib: 40 }
 * }, [])).pipe(Effect.provide(AdmissionBackpressureLive))
 * console.log(Effect.runSync(verdict)._tag) // "PushToHosted"
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const AdmissionBackpressureLive = Layer.succeed(AdmissionBackpressurePolicy, {
  evaluate: foldAdmissionBackpressure,
});
