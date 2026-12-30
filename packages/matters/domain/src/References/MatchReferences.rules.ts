import * as A from "effect/Array"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Tuple from "effect/Tuple"

import type { PracticeKgMatterMatchedOn } from "@beep/matters-contract"

import { normalizeMatterReference, storedPatentDigits } from "./LookupReference.rules.ts"
import { extractPracticeKgReferences } from "./MatterReferences.rules.ts"
import { PracticeKgMatterReferenceHit } from "./values/PracticeKgMatterReferenceHit.value.ts"

const ReferenceTables = S.Struct({
  matters: S.Array(S.Struct({ familyKey: S.NonEmptyString })),
  dockets: S.Array(
    S.Struct({
      familyKey: S.NonEmptyString,
      docket: S.NonEmptyString,
      docketKey: S.NonEmptyString,
      applicationNumbers: S.Array(S.String),
      patentNumbers: S.Array(S.String)
    })
  )
})

const familyKeysByValue = (entries: ReadonlyArray<readonly [string, string]>) =>
  A.reduce(entries, HashMap.empty<string, HashSet.HashSet<string>>(), (index, [value, familyKey]) =>
    HashMap.modifyAt(index, value, (previous) =>
      O.some(HashSet.add(O.getOrElse(previous, HashSet.empty<string>), familyKey))
    )
  )

const hitsAt = (
  map: HashMap.HashMap<string, HashSet.HashSet<string>>,
  value: string,
  matchedOn: PracticeKgMatterMatchedOn
): ReadonlyArray<PracticeKgMatterReferenceHit> =>
  A.map(A.fromIterable(O.getOrElse(HashMap.get(map, value), HashSet.empty<string>)), (familyKey) =>
    PracticeKgMatterReferenceHit.make({ familyKey, matchedOn })
  )

const byHit = Order.mapInput(
  Order.String,
  (hit: PracticeKgMatterReferenceHit) => `${hit.familyKey}\u0000${hit.matchedOn}`
)

/**
 * Builds a matcher that resolves the docket, application, and patent
 * references found in free text to the matters of one bundle, in memory.
 *
 * **Details**
 *
 * This is the free-text subset of the matter lookup, normalised the same way:
 * a client-keyed docket matches its docket key, else its family key; a bare
 * docket code matches `matter_dockets.docket`, which may name several matters;
 * an application or patent number matches the dockets' number lists. A client
 * number on its own and a bare family number never match, because in a mail
 * subject they are too weak to place a message. Hits come back sorted and
 * without duplicates.
 *
 * **Example** (Resolve the references of a subject line)
 *
 * ```ts
 * import { matchPracticeKgMatterReferences } from "@beep/matters-domain"
 * import { extractPracticeKgReferences } from "@beep/matters-domain"
 *
 * const match = matchPracticeKgMatterReferences({ dockets: [], matters: [] })
 * console.log(match(extractPracticeKgReferences("RE: 11111.12345US office action")).length) // 0
 * ```
 *
 * @category use-cases
 */
export const matchPracticeKgMatterReferences = (
  tables: typeof ReferenceTables.Type
): ((references: ReadonlyArray<string>) => ReadonlyArray<PracticeKgMatterReferenceHit>) => {
  const familyKeys = familyKeysByValue(
    A.map(tables.matters, (matter) => Tuple.make(matter.familyKey, matter.familyKey))
  )
  const docketKeys = familyKeysByValue(
    A.map(tables.dockets, (docket) => Tuple.make(docket.docketKey, docket.familyKey))
  )
  const dockets = familyKeysByValue(A.map(tables.dockets, (docket) => Tuple.make(docket.docket, docket.familyKey)))
  const applications = familyKeysByValue(
    A.flatMap(tables.dockets, (docket) =>
      A.map(docket.applicationNumbers, (number) => Tuple.make(storedPatentDigits(number), docket.familyKey))
    )
  )
  const patents = familyKeysByValue(
    A.flatMap(tables.dockets, (docket) =>
      A.map(docket.patentNumbers, (number) => Tuple.make(storedPatentDigits(number), docket.familyKey))
    )
  )
  const hitsOf = (reference: string): ReadonlyArray<PracticeKgMatterReferenceHit> => {
    const normalized = normalizeMatterReference(reference)
    if (Str.isNonEmpty(normalized.familyKey)) {
      const keyed = hitsAt(docketKeys, normalized.compact, "docket-key")
      return A.isReadonlyArrayNonEmpty(keyed) ? keyed : hitsAt(familyKeys, normalized.familyKey, "family-key")
    }
    if (Str.isNonEmpty(normalized.digits)) {
      return A.appendAll(
        hitsAt(applications, normalized.digits, "application"),
        hitsAt(patents, normalized.digits, "patent")
      )
    }
    return Str.isNonEmpty(normalized.family) ? hitsAt(dockets, normalized.compact, "docket") : A.empty()
  }
  return (references) => A.sort(A.dedupe(A.flatMap(references, hitsOf)), byHit)
}

const SubjectMatch = S.TaggedUnion({
  Unreferenced: {},
  Unmatched: {},
  Ambiguous: {},
  Unique: { familyKey: S.NonEmptyString }
})

/**
 * Resolve a subject against one bundle, counting each family once across all evidence.
 *
 * **Example** (Distinguish an absent reference from an unknown docket)
 *
 * ```ts
 * import { resolveMatterSubject } from "@beep/matters-domain"
 *
 * const resolve = resolveMatterSubject({ matters: [], dockets: [] })
 * console.log(resolve("Meeting")._tag) // "Unreferenced"
 * console.log(resolve("11111.12345US")._tag) // "Unmatched"
 * ```
 *
 * @category rules
 */
export const resolveMatterSubject = (tables: typeof ReferenceTables.Type) => {
  const match = matchPracticeKgMatterReferences(tables)
  return (subject: string): typeof SubjectMatch.Type => {
    const references = extractPracticeKgReferences(subject)
    if (A.isReadonlyArrayEmpty(references)) return SubjectMatch.cases.Unreferenced.make({})
    const families = A.dedupe(A.map(match(references), (hit) => hit.familyKey))
    return A.matchLeft(families, {
      onEmpty: () => SubjectMatch.cases.Unmatched.make({}),
      onNonEmpty: (familyKey, rest) =>
        A.isReadonlyArrayEmpty(rest)
          ? SubjectMatch.cases.Unique.make({ familyKey })
          : SubjectMatch.cases.Ambiguous.make({})
    })
  }
}
