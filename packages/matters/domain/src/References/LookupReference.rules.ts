import * as A from "effect/Array"
import { flow } from "effect/Function"
import * as O from "effect/Option"
import * as Str from "effect/String"

import type { PracticeKgMatterResolution } from "@beep/matters-contract"

const whitespacePattern = /\s+/gu
const usPrefixPattern = /^US[ -]?(?=[0-9])/iu
const kindCodePattern = /[ABU][0-9]$/iu
const nonDigitPattern = /[^0-9]/gu
const usptoNumberPattern = /^[0-9]{2}\/[0-9]{3},?[0-9]{3}$|^[0-9]{1,2},[0-9]{3},[0-9]{3}$|^[0-9]{7,8}$/u
const docketFamilyPattern = /^(?:([0-9]{4,6})\.)?([0-9]{5,6})[A-Z]/u

const compactKey = flow(Str.replace(whitespacePattern, ""), Str.toUpperCase)
const stripPatentAffixes = flow(Str.replace(usPrefixPattern, ""), Str.replace(kindCodePattern, ""))
const digitsOnly = Str.replace(nonDigitPattern, "")

/**
 * Index an application or patent number already identified by its source column.
 *
 * **Gotchas**
 *
 * Use normalizeMatterReference for free text. A docket can contain enough
 * digits to look like a patent after punctuation and letters disappear.
 *
 * **Example** (Index a patent)
 *
 * ```ts
 * import { storedPatentDigits } from "@beep/matters-domain"
 *
 * console.log(storedPatentDigits("US 12,345,678 B2")) // "12345678"
 * ```
 *
 * @category parsers
 */
export const storedPatentDigits = flow(compactKey, stripPatentAffixes, digitsOnly)

/**
 * Derive exact lookup keys and the family fallback without losing client scope.
 *
 * **Example** (Resolve a new country stage)
 *
 * ```ts
 * import { normalizeMatterReference } from "@beep/matters-domain"
 *
 * console.log(normalizeMatterReference("11111.20001ca01").familyKey) // "11111.20001"
 * ```
 *
 * @category parsers
 */
export const normalizeMatterReference = (reference: string) => {
  const compact = compactKey(reference)
  const number = stripPatentAffixes(compact)
  const digits = usptoNumberPattern.test(number) ? digitsOnly(number) : ""
  return O.match(Str.match(compact, docketFamilyPattern), {
    onNone: () => ({ compact, digits, family: "", familyKey: "" }),
    onSome: (groups) => {
      const client = groups[1]
      const family = A.getUnsafe(groups, 2)
      return {
        compact,
        digits,
        family,
        familyKey: client === undefined ? "" : `${client}.${family}`
      }
    }
  })
}

/**
 * Classify the visible matter rows after the host has applied access restrictions.
 *
 * **Example** (Keep a shared docket ambiguous)
 *
 * ```ts
 * import { classifyMatterMatches } from "@beep/matters-domain"
 *
 * console.log(classifyMatterMatches(["11111.20001", "22222.20001"])) // "ambiguous"
 * ```
 *
 * @category rules
 */
export const classifyMatterMatches = (matters: ReadonlyArray<unknown>): PracticeKgMatterResolution => {
  if (A.isReadonlyArrayEmpty(matters)) return "none"
  return A.length(matters) === 1 ? "unique" : "ambiguous"
}
