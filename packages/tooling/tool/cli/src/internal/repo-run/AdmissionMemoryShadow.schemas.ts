/**
 * Report models for the SCHE-07 memory shadow: measured unit envelopes against their charge.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("internal/repo-run/AdmissionMemoryShadow.schemas");

const Count = S.Int.check(S.isGreaterThanOrEqualTo(0));

/**
 * The shadow's standing for one admission unit.
 *
 * **Details**
 *
 * `seedTokens` is the largest weight the unit was charged, `peakMeasuredTokens`
 * the largest measured envelope in tokens, and `calibratedTokens` their
 * maximum: the weight a switch-over would charge. It never falls below the
 * seed. `undercharges` counts judged samples that exceeded the calibrated
 * weight available at their admission; `seedUndercharges` counts samples that exceeded
 * the weight they were charged, which is what calibration corrects.
 *
 * **Example** (Read one unit's calibrated weight)
 *
 * ```ts
 * import { AdmissionMemoryShadowUnit } from "@beep/repo-cli/test/RepoRun"
 *
 * const unit = AdmissionMemoryShadowUnit.make({
 *   unitKey: "tier:full-proof",
 *   samples: 4,
 *   seedTokens: 3,
 *   peakMeasuredTokens: 2,
 *   calibratedTokens: 3,
 *   undercharges: 0,
 *   seedUndercharges: 0
 * })
 * console.log(unit.calibratedTokens) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AdmissionMemoryShadowUnit extends S.Opaque<AdmissionMemoryShadowUnit, { readonly brand: unique symbol }>()(
  S.Struct({
    unitKey: S.NonEmptyString,
    samples: Count,
    seedTokens: S.Finite,
    peakMeasuredTokens: Count,
    calibratedTokens: S.Finite,
    undercharges: Count,
    seedUndercharges: Count,
  }).pipe(
    $I.annoteSchema("AdmissionMemoryShadowUnit", {
      description:
        "One admission unit's sample count, seed, peak measured and raise-only calibrated weight, and undercharges.",
    })
  )
) {}

/**
 * The SCHE-07 memory shadow folded over the admission history.
 *
 * **Details**
 *
 * The window starts at the first released row carrying a memory sample and
 * can be read 14 days later (`readableAtMillis`). The report counts sampled
 * releases in that window.
 *
 * **Example** (An empty shadow)
 *
 * ```ts
 * import { AdmissionMemoryShadowReport } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * const report = AdmissionMemoryShadowReport.make({
 *   windowStartMillis: O.none(),
 *   readableAtMillis: O.none(),
 *   samples: 0,
 *   undercharges: 0,
 *   seedUndercharges: 0,
 *   units: []
 * })
 * console.log(report.samples) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AdmissionMemoryShadowReport extends S.Opaque<
  AdmissionMemoryShadowReport,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    windowStartMillis: S.Option(S.Finite),
    readableAtMillis: S.Option(S.Finite),
    samples: Count,
    undercharges: Count,
    seedUndercharges: Count,
    units: S.Array(AdmissionMemoryShadowUnit),
  }).pipe(
    $I.annoteSchema("AdmissionMemoryShadowReport", {
      description:
        "The SCHE-07 two-week memory shadow: window, sample and undercharge counts, and each unit's standing.",
    })
  )
) {}
