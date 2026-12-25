/**
 * Timestamp text schema for records that keep a datetime string as written.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SkillContractId } from "@beep/identity/packages";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const $I = $SkillContractId.create("IsoDateTimeString");

const parseBasedDaysThrough28SoGenerationDoesNotRejectionSampleArbitraryStrings = {
  source: "^\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|1\\d|2[0-8])T(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d\\.\\d{3}Z$",
  flags: "",
};

/**
 * **Details**
 *
 * Record timestamps are serialized strings, so this schema validates the text
 * and never rewrites it: `"2026-08-24T00:00:00Z"` stays without milliseconds.
 * `S.DateTimeUtcFromString` would re-encode it as
 * `"2026-08-24T00:00:00.000Z"`.
 *
 * **Example** (Decode a receipt timestamp)
 *
 * ```ts import.meta.vitest name="Decode a receipt timestamp"
 * import { IsoDateTimeString } from "@beep/skill-contract"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const decoded = S.decodeUnknownOption(IsoDateTimeString)(" 2026-08-24T00:00:00Z ")
 * O.getOrNull(decoded) // => "2026-08-24T00:00:00Z"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const IsoDateTimeString = S.Trim.check(
  S.isNonEmpty({ message: "String must not be empty" }),
  S.makeFilter(
    (value: string) => O.isSome(DateTime.make(value)),
    $I.annote("IsoDateTimeStringCheck", {
      title: "ISO DateTime String",
      description:
        "Accepts any string DateTime.make parses; generation stays inside a constructive ISO 8601 UTC shape.",
      arbitraryConstraint: { patterns: [parseBasedDaysThrough28SoGenerationDoesNotRejectionSampleArbitraryStrings] },
    })
  )
).pipe(
  $I.annoteSchema("IsoDateTimeString", {
    description: "Trimmed, non-empty datetime string that DateTime.make parses, kept verbatim.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type IsoDateTimeString = typeof IsoDateTimeString.Type;
