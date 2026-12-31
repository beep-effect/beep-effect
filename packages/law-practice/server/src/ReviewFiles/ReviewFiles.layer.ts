/**
 * Workstation stores of the review hub: the verdict log, the answer log and
 * the review items, each a JSONL file in one data directory.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as S from "effect/Schema"

import type { ReviewItem } from "@beep/law-practice-domain"
import { AnswerRow, VerdictRow } from "@beep/law-practice-domain"
import { AnswerLog, AnswerLogError } from "@beep/law-practice-use-cases/QuestionQueue"
import {
  ReviewItemStore,
  ReviewItemStoreError,
  ReviewItemWriteRequest,
  latestItems,
  planReviewItemWrite
} from "@beep/law-practice-use-cases/ReviewItemStore"
import type { VerdictLogShape } from "@beep/law-practice-use-cases/ReviewQueue"
import { VerdictLog, VerdictLogError } from "@beep/law-practice-use-cases/ReviewQueue"

import { makeJsonlLog } from "../internal/JsonlLog.ts"
import { $LawPracticeServerId } from "../internal/LawPracticeServerId.ts"
import { ReviewItemLine } from "../internal/ReviewItemLine.ts"

const $I = $LawPracticeServerId.create("ReviewFiles/ReviewFiles.layer")

/**
 * **Example** (Decode a store config)
 *
 * ```ts
 * import { ReviewFilesConfig } from "@beep/law-practice-server/ReviewFiles"
 * import * as S from "effect/Schema"
 *
 * const config = S.decodeUnknownSync(ReviewFilesConfig)({ dataDirectory: "/var/lib/practice-review-hub" })
 * console.log(config.dataDirectory) // "/var/lib/practice-review-hub"
 * ```
 *
 * @category models
 */
export class ReviewFilesConfig extends S.Opaque<ReviewFilesConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    dataDirectory: S.NonEmptyString.annotateKey({
      description: "Directory of verdicts.jsonl, answers.jsonl and items.jsonl; created on the first write."
    })
  }).pipe(
    $I.annoteSchema("ReviewFilesConfig", {
      description: "The directory that holds the review hub's store files."
    })
  )
) {}

const revisionLog = Effect.fnUntraced(function* <
  Row extends S.Top & { readonly DecodingServices: never; readonly EncodingServices: never },
  E
>(options: {
  readonly file: string
  readonly schema: Row
  readonly kind: "Verdict" | "Answer"
  readonly readFailure: (reason: string, cause: unknown) => E
  readonly appendFailure: (reason: string, cause: unknown) => E
  readonly conflict: () => E
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const lock = `${options.file}.lock`
  const name = path.basename(lock)
  const sameHistory = S.toEquivalence(S.Array(options.schema))
  const claim = fs.makeDirectory(path.dirname(options.file), { recursive: true, mode: 0o700 }).pipe(
    Effect.andThen(fs.open(lock, { flag: "wx", mode: 0o600 })),
    Effect.mapError((cause) => options.appendFailure(`Cannot claim ${name}`, cause))
  )
  const log = yield* makeJsonlLog(options)
  const append = Effect.fn(`ReviewFiles.append${options.kind}`)(
    function* (row: Row["Type"], expected: O.Option<ReadonlyArray<Row["Type"]>>) {
      yield* Effect.acquireRelease(claim, () =>
        fs.remove(lock).pipe(Effect.catch(() => Effect.logError(`Could not release ${name}`)))
      )
      // hazard: The history comparison and synced append must share the same exclusive claim.
      if (O.isSome(expected)) {
        const current = yield* log.rows
        if (!sameHistory(expected.value, current)) return yield* Effect.fail(options.conflict())
      }
      yield* log.append([row])
    },
    Effect.scoped,
    log.serialized
  )
  return {
    append: Effect.fn(`${options.kind}Log.append`)((row: Row["Type"]) => append(row, O.none())),
    appendIfCurrent: Effect.fn(`${options.kind}Log.appendIfCurrent`)(
      (expected: ReadonlyArray<Row["Type"]>, row: Row["Type"]) => append(row, O.some(expected))
    ),
    rows: log.rows.pipe(Effect.withSpan(`ReviewFiles.read${options.kind}s`))
  }
})

const verdictLog = (file: string) =>
  revisionLog({
    file,
    schema: VerdictRow,
    kind: "Verdict",
    readFailure: (reason, cause) => VerdictLogError.make({ cause: O.some(cause), operation: "read", reason }),
    appendFailure: (reason, cause) => VerdictLogError.make({ cause: O.some(cause), operation: "append", reason }),
    conflict: () => VerdictLogError.make({ operation: "append", reason: "Verdict history changed" })
  }).pipe(Effect.map(VerdictLog.of))

const answerLog = (file: string) =>
  revisionLog({
    file,
    schema: AnswerRow,
    kind: "Answer",
    readFailure: (_reason, cause) => AnswerLogError.make({ cause: O.some(cause), operation: "read" }),
    appendFailure: (_reason, cause) => AnswerLogError.make({ cause: O.some(cause), operation: "append" }),
    conflict: () => AnswerLogError.make({ operation: "append" })
  }).pipe(Effect.map(AnswerLog.of))

const reviewItemStore = (file: string) =>
  Effect.map(
    makeJsonlLog({
      file,
      schema: ReviewItemLine,
      readFailure: (reason, cause) => ReviewItemStoreError.make({ cause: O.some(cause), operation: "read", reason }),
      appendFailure: (reason, cause) => ReviewItemStoreError.make({ cause: O.some(cause), operation: "upsert", reason })
    }),
    (log) => {
      const list = Effect.map(log.rows, latestItems)
      const write = Effect.fnUntraced(function* (items: ReadonlyArray<ReviewItem>, repair: boolean) {
        const stored = yield* list
        const plan = planReviewItemWrite(ReviewItemWriteRequest.make({ items, repair, stored }))
        yield* log.append(plan.write)
        return plan.held
      })
      return ReviewItemStore.of({
        list: list.pipe(Effect.withSpan("ReviewFiles.listItems")),
        upsert: Effect.fn("ReviewFiles.upsertItems")(function* (items: ReadonlyArray<ReviewItem>) {
          return yield* write(items, false)
        }, log.serialized),
        repair: Effect.fn("ReviewFiles.repairItems")(function* (items: ReadonlyArray<ReviewItem>) {
          yield* write(items, true)
        }, log.serialized)
      })
    }
  )

/**
 * Build the review stores with a file-backed verdict log by default.
 *
 * **Details**
 *
 * When a caller supplies a verdict log, the caller owns its lifetime. The
 * layer never opens a fallback verdict file on a read or write failure.
 * Otherwise `verdicts.jsonl` backs `VerdictLog`, `answers.jsonl` backs `AnswerLog`, and
 * `items.jsonl` backs `ReviewItemStore`. A missing file reads as empty; a
 * complete line that does not decode fails the read with the store's typed
 * error, naming the file and line only. A last line without a line break is
 * an append still in progress, by this process or another, and is left for
 * the next read. Appends to each file are serialized by one permit and synced
 * to disk, and the files are created owner-only. Verdict and answer writers claim
 * `verdicts.jsonl.lock` and `answers.jsonl.lock` respectively. A competing claim or a changed history
 * fails the queue write. A crash can leave a claim that blocks later writes.
 * `items.jsonl` lines are written as `review-item/v2` envelopes; older
 * untagged v1 lines are read through a frozen reader and never rewritten, a
 * v1 item with an empty quote reading as a `LegacyReviewItemImported`.
 * `ReviewItemStore.upsert` appends only items that differ from their stored
 * current version and holds ids whose latest version is such an import;
 * `repair` appends an explicit revision over one. `list` keeps the latest
 * version of each id in first-stored order.
 *
 * **Example** (Make the store layer)
 *
 * ```ts
 * import { makeReviewFilesLayer, ReviewFilesConfig } from "@beep/law-practice-server/ReviewFiles"
 * import * as Layer from "effect/Layer"
 *
 * const stores = makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: "/var/lib/practice-review-hub" }))
 * console.log(Layer.isLayer(stores)) // true
 * ```
 *
 * @category layers
 */
export const makeReviewFilesLayer = (
  input: ReviewFilesConfig | { readonly config: ReviewFilesConfig; readonly verdictLog: VerdictLogShape | undefined }
): Layer.Layer<AnswerLog | ReviewItemStore | VerdictLog, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effectContext(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const { config, verdictLog: selectedVerdicts } =
        "config" in input ? input : { config: input, verdictLog: undefined }
      const file = (name: string) => path.join(config.dataDirectory, name)
      const verdicts = selectedVerdicts ?? (yield* verdictLog(file("verdicts.jsonl")))
      const answers = yield* answerLog(file("answers.jsonl"))
      const items = yield* reviewItemStore(file("items.jsonl"))
      return Context.make(VerdictLog, verdicts).pipe(
        Context.add(AnswerLog, answers),
        Context.add(ReviewItemStore, items)
      )
    })
  )
