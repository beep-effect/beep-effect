/**
 * Package entry point for `@beep/epistemics`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
/**
 * Review coordinates, evidence signals and valid-time vocabulary for claim owners.
 *
 * **Example** (Record an unknown valid time)
 *
 * ```ts
 * import { ValidTime } from "@beep/epistemics/Claim"
 *
 * console.log(ValidTime.cases.Unknown.make({})._tag) // "Unknown"
 * ```
 *
 * @category value-objects
 * @since 0.0.0
 */
export * from "./Claim/index.ts";
/**
 * **Example** (Check a content address)
 *
 * ```ts
 * import { ClaimId } from "@beep/epistemics/ClaimCore"
 * import * as S from "effect/Schema"
 * console.log(S.is(ClaimId)("claim/1"))
 * ```
 *
 * @category exports
 * @since 0.0.0
 */
export * from "./ClaimCore.ts";
/**
 * Historical claim imports and explicit identifier namespaces.
 *
 * **Example** (Index an imported claim reference)
 *
 * ```ts
 * import { ClaimReference, claimReferenceKey } from "@beep/epistemics/ClaimImport.schema"
 * console.log(claimReferenceKey(ClaimReference.cases.Imported.make({ ledger: "kb", oldId: "claim-1" })))
 * ```
 *
 * @category exports
 * @since 0.0.0
 */
export * from "./ClaimImport.schema.ts";
/**
 * Lawful immutable append projections.
 *
 * **Example** (Check an empty log)
 *
 * ```ts
 * import { checkClaimLog } from "@beep/epistemics/ClaimLog"
 * console.log(checkClaimLog([]))
 * ```
 *
 * @category exports
 * @since 0.0.0
 */
export * from "./ClaimLog.ts";
/**
 * Reported confidence scalar for measurement payloads.
 *
 * **Example** (Read a reported confidence)
 *
 * ```ts
 * import { Confidence } from "@beep/epistemics/Confidence"
 * console.log(Confidence.make(1))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export * from "./Confidence.ts";
/**
 * Transaction-time interval exports.
 *
 * **Example** (Decode a current record's interval)
 *
 * ```ts
 * import { KnowledgeInterval } from "@beep/epistemics/KnowledgeInterval"
 * import * as S from "effect/Schema"
 *
 * const interval = S.decodeUnknownSync(KnowledgeInterval)({ expiredAt: null, recordedAt: 1_000 })
 * console.log(interval.expiredAt._tag) // "None"
 * ```
 *
 * @category value-objects
 * @since 0.0.0
 */
export * from "./KnowledgeInterval/index.ts";
/**
 * **Example** (Refuse an inverted interval)
 *
 * ```ts
 * import { ValidInterval } from "@beep/epistemics/ValidInterval"
 * import * as S from "effect/Schema"
 *
 * const decode = S.decodeUnknownOption(ValidInterval)
 * console.log(decode({ validFrom: 2_000, validTo: 1_000 })._tag) // "None"
 * ```
 *
 * @category value-objects
 * @since 0.0.0
 */
export * from "./ValidInterval/index.ts";
/**
 * Shared factory parameter types.
 *
 * **Example** (Type a factory identity parameter)
 *
 * ```ts
 * import type { SchemaIdentity } from "@beep/epistemics/Factory"
 * import { $EpistemicsId } from "@beep/identity/packages"
 *
 * const $I: SchemaIdentity = $EpistemicsId.create("party/Claim")
 * console.log($I.make("Claim"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type * from "./Factory/index.ts";
