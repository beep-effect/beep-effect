import * as A from "effect/Array"
import { flow, identity, pipe } from "effect/Function"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Str from "effect/String"

import { PracticeKgPathEvidence } from "./values/PracticeKgPathEvidence.value.ts"

/**
 * Country stages a practice docket can carry, in the order the patterns try them.
 *
 * **Details**
 *
 * One list serves every place that recognises a docket: the reference
 * extractor in this module and the bundle build's text scan. Adding a stage
 * here widens both together.
 *
 * **Example** (Check a country stage)
 *
 * ```ts
 * import { practiceKgDocketCountryCodes } from "@beep/matters-domain"
 * import * as A from "effect/Array"
 *
 * console.log(A.contains(practiceKgDocketCountryCodes, "BR")) // true
 * ```
 *
 * @category constants
 */
export const practiceKgDocketCountryCodes: ReadonlyArray<string> = [
  "US",
  "WO",
  "EP",
  "CA",
  "AU",
  "CN",
  "JP",
  "PCT",
  "BR",
  "ZA",
  "UA",
  "AR",
  "EA",
  "IN",
  "IL",
  "GB",
  "DE",
  "RU",
  "KR",
  "ID",
  "NZ",
  "MX",
  "IT",
  "TW",
  "CL",
  "CO",
  "TR",
  "MY",
  "EM",
  "EO",
  "ZK"
]
const docketBody = `[0-9]{5,6}(?:${A.join(practiceKgDocketCountryCodes, "|")})[0-9]{0,3}(?:-[A-Z]{2}[0-9]+)?(?![0-9A-Z])`
const docketReferencePattern = new RegExp(`(?<![0-9.A-Z])(?:[0-9]{4,6}\\.)?${docketBody}`, "giu")
const keyedDocketPattern = new RegExp(`(?<![0-9.A-Z])([0-9]{4,6})\\.(${docketBody})`, "giu")
const clientPrefixPattern = /^[0-9]{4,6}\./u
const attorneyMatterNumberPattern = /(?<![0-9.])[0-9]{4,6}\.0[0-9]{4}(?![0-9A-Z])/giu
const clientFolderPattern = /(?:^|\s)([0-9]{5})$/u
const familyOfDocketPattern = /^[0-9]{5,6}/u
const pathSeparatorPattern = /[\\/]+/u
const applicationReferencePattern = /(?<![0-9/])[0-9]{2}\/[0-9]{3},?[0-9]{3}(?![0-9])/gu
const patentReferencePattern = /(?<![0-9,])(?:US[ -]?)?[0-9]{1,2},[0-9]{3},[0-9]{3}(?![0-9,])/giu

const matchesOf = (pattern: RegExp, text: string): ReadonlyArray<string> =>
  A.map(A.fromIterable(Str.matchAll(pattern)(text)), (match) => match[0])

/**
 * Select docket identifiers from one reference, retaining client prefixes and national phases.
 *
 * **Example** (Exclude a filing number)
 *
 * ```ts
 * import { extractDocketReferences } from "@beep/matters-domain"
 *
 * console.log(extractDocketReferences("20001us01 and 87/654,321")) // ["20001US01"]
 * ```
 *
 * @category parsers
 * @since 0.0.0
 */
export const extractDocketReferences = (text: string): ReadonlyArray<string> =>
  distinctSorted(matchesOf(docketReferencePattern, text))

/**
 * Pull candidate matter references out of free text such as a mail subject,
 * body, or attachment name.
 *
 * **Details**
 *
 * Finds docket references in the practice's `<client>.<docket><country><seq>`
 * and bare `<docket><country><seq>` forms (any country stage the practice
 * files in, with an optional national-phase suffix such as `-CA1`), USPTO application numbers written
 * `NN/NNN,NNN`, and patent numbers written with comma groups. Bare digit runs
 * are deliberately ignored: a five-digit number alone is as likely a postcode
 * as a family. The result is de-duplicated, upper-cased, and sorted, and every
 * element is a valid `reference` for a lookup.
 *
 * **Example** (Extract references from a subject line)
 *
 * ```ts
 * import { extractPracticeKgReferences } from "@beep/matters-domain"
 *
 * console.log(extractPracticeKgReferences("RE: Office Action 12345.10008US01, App. 14/783,547"))
 * // ["12345.10008US01", "14/783,547"]
 * ```
 *
 * @category parsers
 */
export const extractPracticeKgReferences = (text: string): ReadonlyArray<string> =>
  distinctSorted([
    ...matchesOf(docketReferencePattern, text),
    ...matchesOf(applicationReferencePattern, text),
    ...matchesOf(patentReferencePattern, text)
  ])

const distinctSorted: (values: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.map(Str.toUpperCase),
  A.dedupe,
  A.sort(Order.String)
)

const familyOfDocket = (docket: string): O.Option<string> =>
  pipe(
    Str.match(docket, familyOfDocketPattern),
    O.map((match) => match[0])
  )

const clientOfFolder = (folder: string): O.Option<string> =>
  pipe(
    Str.match(Str.trim(folder), clientFolderPattern),
    O.flatMap((match) => O.fromNullishOr(match[1]))
  )

const bareDocketsOf = (text: string): ReadonlyArray<string> =>
  A.map(matchesOf(docketReferencePattern, text), Str.replace(clientPrefixPattern, ""))

const keyedFamilyKeys = (path: string): ReadonlyArray<string> =>
  A.getSomes(
    A.map(A.fromIterable(Str.matchAll(keyedDocketPattern)(path)), (match) =>
      pipe(
        O.fromNullishOr(match[2]),
        O.flatMap(familyOfDocket),
        O.map((family) => `${match[1]}.${family}`)
      )
    )
  )

const clientFamilyKeys = (client: O.Option<string>, dockets: ReadonlyArray<string>): ReadonlyArray<string> =>
  O.match(client, {
    onNone: A.empty<string>,
    onSome: (number) =>
      A.getSomes(
        A.map(
          dockets,
          flow(
            familyOfDocket,
            O.map((family) => `${number}.${family}`)
          )
        )
      )
  })

/**
 * Read matter evidence from a file path in the attorney's working folders.
 *
 * **Details**
 *
 * Prefer folder dockets. Keep explicit keys and attorney numbers from the
 * whole path so that a conflicting citation can prevent client attribution.
 * Only infer keys from the client folder when there is no explicit key.
 *
 * **Example** (Read a matter folder path)
 *
 * ```ts
 * import { extractPracticeKgPathEvidence } from "@beep/matters-domain"
 *
 * const evidence = extractPracticeKgPathEvidence("Clients/Acme Corp 12345/10008US01 - 12345.00053/Filing.pdf")
 * console.log(evidence.familyKeys) // ["12345.10008"]
 * console.log(evidence.attorneyMatterNumbers) // ["12345.00053"]
 * ```
 *
 * @category parsers
 */
export const extractPracticeKgPathEvidence = (path: string): PracticeKgPathEvidence => {
  const folderSegments = A.initNonEmpty(Str.split(path, pathSeparatorPattern))
  const folders = A.join(folderSegments, "/")
  const folderDockets = bareDocketsOf(folders)
  const hasFolderDocket = A.isReadonlyArrayNonEmpty(folderDockets)
  const dockets = hasFolderDocket ? folderDockets : bareDocketsOf(path)
  const client = A.findFirst(folderSegments, clientOfFolder)
  const keyed = keyedFamilyKeys(path)
  return PracticeKgPathEvidence.make({
    attorneyMatterNumbers: distinctSorted(matchesOf(attorneyMatterNumberPattern, path)),
    clientNumber: O.getOrNull(client),
    dockets: distinctSorted(dockets),
    familyKeys: distinctSorted(A.isReadonlyArrayNonEmpty(keyed) ? keyed : clientFamilyKeys(client, dockets))
  })
}

const formsForReference = (reference: string): ReadonlyArray<string> =>
  A.match(extractPracticeKgReferences(reference), {
    onEmpty: () =>
      Str.isEmpty(reference)
      || A.isReadonlyArrayNonEmpty(extractPracticeKgPathEvidence(reference).attorneyMatterNumbers)
        ? []
        : [reference],
    onNonEmpty: identity
  })

/**
 * Select distinct lookup forms in input order. Preserve opaque references for
 * direct lookup, but never interpret an attorney's own matter number as a family.
 *
 * **Example** (Extract a docket from a filing reference)
 *
 * ```ts
 * import { matterLookupForms } from "@beep/matters-domain"
 *
 * const forms = matterLookupForms(["FA-77 / 0000.00001US01", "0000.01234"])
 * ```
 *
 * @category parsers
 */
export const matterLookupForms: (references: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.flatMap(flow(Str.trim, formsForReference)),
  A.dedupe
)
