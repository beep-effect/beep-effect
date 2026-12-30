/**
 * Input readers shared by Fallow workflow and report checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { dual, pipe } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { A } from "@beep/utils"

const decodeRecord = S.decodeUnknownOption(S.Record(S.String, S.Unknown))

/**
 * Split comma-separated Fallow options, ignoring blank entries.
 *
 * **Example** (Select two lanes)
 *
 * ```ts
 * import { csvValues } from "./FallowInput.ts"
 *
 * console.log(csvValues("health, ,audit"))
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const csvValues = (value: string): ReadonlyArray<string> =>
  pipe(Str.split(value, ","), A.map(Str.trim), A.filter(Str.isNonEmpty))

/**
 * Read a defined field from an unvalidated Fallow document.
 *
 * **Example** (Read the summary)
 *
 * ```ts
 * import { unknownRecordProperty } from "./FallowInput.ts"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrUndefined(unknownRecordProperty({ summary: 3 }, "summary")))
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const unknownRecordProperty: {
  (value: unknown, key: string): O.Option<unknown>
  (key: string): (value: unknown) => O.Option<unknown>
} = dual(2, (value: unknown, key: string): O.Option<unknown> =>
  pipe(
    decodeRecord(value),
    O.flatMap((record) => O.fromUndefinedOr(record[key]))
  )
)

/**
 * Extract the object text between the first and last braces for subsequent JSON decoding.
 *
 * **Example** (Skip the command banner)
 *
 * ```ts
 * import { extractJsonDocumentText } from "./FallowInput.ts"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrUndefined(extractJsonDocumentText("fallow {}")))
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const extractJsonDocumentText = (output: string): O.Option<string> =>
  pipe(
    Str.match(/\{[\s\S]*\}/u)(output),
    O.flatMap((match) => O.fromUndefinedOr(match[0]))
  )
