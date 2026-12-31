import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

import { PositiveCount } from "./PositiveCount.value.ts"

/**
 * **Example** (Guard a unit)
 *
 * ```ts
 * import { DocketResponsePeriodUnit } from "@beep/intake-domain";
 *
 * console.log(DocketResponsePeriodUnit.is.months("months")); // true
 * ```
 *
 * @category value-objects
 */
export const DocketResponsePeriodUnit = LiteralKit(["days", "months"]).annotate({
  description: "Unit of a response period as stated by a source document.",
  ...StoredDeadlineIdentity.DocketResponsePeriodUnit
})

/**
 * **Example** (Type a unit)
 *
 * ```ts
 * import type { DocketResponsePeriodUnit } from "@beep/intake-domain";
 *
 * const unit: DocketResponsePeriodUnit = "months";
 * console.log(unit);
 * ```
 *
 * @category value-objects
 */
export type DocketResponsePeriodUnit = typeof DocketResponsePeriodUnit.Type

/**
 * A response period exactly as a source document states it, for example
 * "three months from the mailing date".
 *
 * **Example** (Make a three-month period)
 *
 * ```ts
 * import { DocketResponsePeriod } from "@beep/intake-domain";
 *
 * const period = DocketResponsePeriod.make({ amount: 3, unit: "months" });
 * console.log(period.unit); // "months"
 * ```
 *
 * @category value-objects
 */
export class DocketResponsePeriod extends S.Opaque<DocketResponsePeriod, { readonly brand: unique symbol }>()(
  S.Struct({
    amount: PositiveCount.annotateKey({ description: "How many units the document allows." }),
    unit: DocketResponsePeriodUnit.annotateKey({ description: "Whether the amount counts days or months." })
  }).annotate({
    description: "A response period as stated by a source document.",
    ...StoredDeadlineIdentity.DocketResponsePeriod
  })
) {}
