import * as S from "effect/Schema"

import { $LawPracticeUseCasesId } from "@beep/identity/packages"

const $I = $LawPracticeUseCasesId.create("PracticeKg.matter-references")

/**
 * Matter evidence read from a file path in the attorney's working folders.
 *
 * **Details**
 *
 * The working folders are laid out
 * `<client name> <client number>/<docket> - <client number>.<matter number>/...`.
 * `clientNumber` is the five-digit number that ends a folder name, `dockets` are
 * the docket references in the path, and `familyKeys` are the
 * `<client>.<family>` matter keys those two give together (a client-keyed
 * docket in the path supplies its own client).
 *
 * **Gotchas**
 *
 * `attorneyMatterNumbers` holds the dotted `<client>.<0NNNN>` suffix of a matter
 * folder. It is the attorney's own per-client matter sequence, not a docket
 * family: never look it up as a `familyKey`, and never build one from it.
 *
 * **Example** (Make path evidence)
 *
 * ```ts
 * import { PracticeKgPathEvidence } from "@beep/matters-domain"
 *
 * const evidence = PracticeKgPathEvidence.make({
 *   attorneyMatterNumbers: ["12345.00053"],
 *   clientNumber: "12345",
 *   dockets: ["10008US01"],
 *   familyKeys: ["12345.10008"]
 * })
 * console.log(evidence.familyKeys) // ["12345.10008"]
 * ```
 *
 * @category schemas
 */
export class PracticeKgPathEvidence extends S.Opaque<PracticeKgPathEvidence, { readonly brand: unique symbol }>()(
  S.Struct({
    attorneyMatterNumbers: S.Array(S.String).annotateKey({
      description: "Dotted client.matter-number folder suffixes; the attorney's own sequence, never a family key."
    }),
    clientNumber: S.NullOr(S.String),
    dockets: S.Array(S.String),
    familyKeys: S.Array(S.String)
  }).pipe(
    $I.annoteSchema("PracticeKgPathEvidence", {
      description: "Client number, dockets, matter keys, and attorney matter numbers read from a file path."
    })
  )
) {}
