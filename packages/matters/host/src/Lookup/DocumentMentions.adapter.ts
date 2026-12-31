import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import type { DuckDbShape } from "@beep/duckdb"
import type { PracticeKgMatterLookupRequest } from "@beep/matters-contract"
import { PracticeKgMatterLookupError } from "@beep/matters-contract"

import { $MattersHostId } from "../internal/identity.ts"

const $I = $MattersHostId.create("Lookup/DocumentMentions.adapter")

class MentionRow extends S.Opaque<MentionRow, { readonly brand: unique symbol }>()(
  S.Struct({
    familyKey: S.NonEmptyString.annotateKey({ description: "Family key of a matter whose documents cite the number." })
  }).pipe($I.annoteSchema("MentionRow", { description: "One matter whose docket documents mention a USPTO number." }))
) {}

const decodeMentionRows = S.decodeUnknownEffect(S.Array(MentionRow), { onExcessProperty: "error" })

const bundleBuildApplicationTokenPattern = "\\b([0-9]{2}/[0-9]{3},?[0-9]{3})\\b"
const bundleBuildPatentTokenPattern = "\\b(?:US[ -]?)?([0-9]{1,2},[0-9]{3},[0-9]{3}|[0-9]{7,8})(?:\\s?[ABU][0-9])?\\b"

const mentionsSql = `
WITH wanted AS (
  SELECT DISTINCT regexp_replace(token, '[^0-9]', '', 'g') AS number
  FROM (
    SELECT UNNEST(regexp_extract_all($1, '${bundleBuildApplicationTokenPattern}', 1)) AS token
    UNION ALL
    SELECT UNNEST(regexp_extract_all($1, '${bundleBuildPatentTokenPattern}', 1)) AS token
  )
),
docket_docs AS (
  SELECT digest,
    CASE WHEN client IS NULL THEN docket_family ELSE client || '.' || docket_family END AS family_key,
    effective_name || ' ' || source_relative_path AS name_text
  FROM documents
  WHERE category = 'docket' AND docket_family IS NOT NULL AND EXISTS (SELECT 1 FROM wanted)
),
sources AS (
  SELECT d.family_key, t.text AS content FROM docket_docs d JOIN document_text t USING (digest)
  UNION ALL
  SELECT family_key, name_text AS content FROM docket_docs
),
tokens AS (
  SELECT family_key, UNNEST(regexp_extract_all(content, '${bundleBuildApplicationTokenPattern}', 1)) AS token FROM sources
  UNION ALL
  SELECT family_key, UNNEST(regexp_extract_all(content, '${bundleBuildPatentTokenPattern}', 1)) AS token FROM sources
)
SELECT DISTINCT m.family_key AS "familyKey"
FROM tokens t
JOIN matters m ON m.family_key = t.family_key
WHERE regexp_replace(t.token, '[^0-9]', '', 'g') IN (SELECT number FROM wanted)
ORDER BY 1`

const mentionsFailed = (cause: unknown) =>
  PracticeKgMatterLookupError.make({
    cause,
    message: "Practice KG matter lookup could not read the documents that mention a number."
  })

/**
 * Find family keys in an authorized system bundle by number references in docket documents.
 *
 * **Example** (Read a number from a system bundle)
 *
 * ```ts
 * import { DuckDb } from "@beep/duckdb"
 * import { PracticeKgMatterLookupRequest } from "@beep/matters-contract"
 * import { documentMentions } from "@beep/matters-host"
 * import * as Effect from "effect/Effect"
 *
 * const read = Effect.gen(function* () {
 *   const db = yield* DuckDb
 *   return yield* documentMentions(db)(PracticeKgMatterLookupRequest.make({ reference: "12/345,678" }))
 * })
 * console.log(Effect.isEffect(read)) // true
 * ```
 *
 * @category adapters
 */
export const documentMentions = (db: Pick<DuckDbShape, "query">) =>
  Effect.fn("PracticeKgMatterLookup.mentions")(function* (request: PracticeKgMatterLookupRequest) {
    const rows = yield* db
      .query(mentionsSql, [request.reference])
      .pipe(Effect.flatMap(decodeMentionRows), Effect.mapError(mentionsFailed))
    yield* Effect.annotateCurrentSpan({ docket_mentioning_family_count: A.length(rows) })
    return A.map(rows, (row) => row.familyKey)
  })
