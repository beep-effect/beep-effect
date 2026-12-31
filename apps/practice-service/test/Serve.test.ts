/**
 * Proofs of the always-on program: the three loops side by side, over the
 * real pipeline with in-memory ports, a scripted `M365` service, and the real
 * hub behind an HTTP server on an ephemeral loopback port. Every value is
 * synthetic.
 */

import * as NodeURL from "node:url"

import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as SqlClient from "effect/sql/SqlClient"
import * as TestClock from "effect/testing/TestClock"

import { DocketWrittenEntry } from "@beep/intake-domain/Docket/values/DocketCalendarEntry.value"
import {
  DocketIntakeState,
  DocketLedgerRecord,
  DocketNeedsReview
} from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { VerdictRow } from "@beep/law-practice-domain"
import { isCurrentReviewItem } from "@beep/law-practice-domain/values/ReviewItem"
import { DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake"
import { OpenItems } from "@beep/law-practice-use-cases/ReviewHub"
import { McpHttpProtocolOptions, connect, layerProtocolHttp } from "@beep/mcp-kit/client"
import { Judgment, RecordVerdict } from "@beep/review-domain"
import { openVerdictWriter, readSealedVerdictExport, resumeVerdictImport, sealVerdictJournal } from "@beep/review-host"
import { LocalDate } from "@beep/schema/LocalDate"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { serve } from "@/Serve"
import type { ReviewHubConfig } from "@/hub/Config"
import { TAILSCALE_LOGIN_HEADER } from "@/hub/Layer"

import { FIXTURE_THUMBPRINT, fixtureEnv } from "./docket/support/Config.ts"
import { FakeM365, FakeM365Layer } from "./docket/support/FakeM365.ts"
import {
  CryptoLayer,
  FilesLayer,
  PipelineHarness,
  PipelineLayer,
  dryRunPipelineLayer
} from "./docket/support/Pipeline.ts"
import { readStatus } from "./docket/support/StatusFile.ts"
import { Platform, expectVerdictStoreUnavailable, hubError } from "./hub/Hub.fixture.ts"
import { asleepUntil, eventually } from "./support/Eventually.ts"
import { hubJournal } from "./support/HubJournal.ts"
import {
  API_TOKEN,
  ATTORNEY,
  dataDirectoryEnv,
  endpoint,
  hubEnv,
  hubOnTestServer,
  testServer
} from "./support/HubServer.ts"
import { interruptReplacement } from "./support/InterruptReplacement.ts"
import { CapturedLogs, CapturedLogsLayer } from "./support/Logs.ts"
import { inspectJournal, journal, releaseVerifiedHistory, snapshot } from "./support/VerdictJournal.ts"

const FIVE_MINUTES = 300_000
const HALF_A_MINUTE = 30_000
const NOTHING_SERVED = 503
const LOOP_STOPPED = "practice service loop stopped"
const DOCKET_STOPPED = { level: "Error", parts: [LOOP_STOPPED, { loop: "docket-intake", label: "model: rejected" }] }

const docketEnv = { ...fixtureEnv, PRACTICE_SERVICE_DOCKET_INTAKE: "true" }

const { DOCKET_INTAKE_MAILBOX: _mailbox, ...docketEnvWithoutMailbox } = docketEnv

const noticeEnv = {
  PRACTICE_REVIEW_HUB_TIME_ZONE: "America/Chicago",
  PRACTICE_REVIEW_NOTICE_CERT_PRIVATE_KEY: "fixture-private-key",
  PRACTICE_REVIEW_NOTICE_CERT_THUMBPRINT_SHA256: FIXTURE_THUMBPRINT,
  PRACTICE_REVIEW_NOTICE_CLIENT_ID: "client-id",
  PRACTICE_REVIEW_NOTICE_MAILBOX: ATTORNEY,
  PRACTICE_REVIEW_NOTICE_TENANT_ID: "tenant-id",
  PRACTICE_SERVICE_NOTICE: "true"
}

const serveLayer = (env: Readonly<Record<string, string>>) =>
  Layer.mergeAll(
    PipelineLayer,
    FilesLayer,
    FakeM365Layer,
    CryptoLayer,
    CapturedLogsLayer,
    FetchHttpClient.layer,
    testServer,
    ConfigProvider.layer(ConfigProvider.fromUnknown(env))
  )

const retryingHub = (starts: Ref.Ref<number>) => {
  const firstStartFails = Ref.updateAndGet(starts, (count) => count + 1).pipe(
    Effect.filterOrFail(
      (count) => count > 1,
      () => "port taken"
    )
  )
  return (config: ReviewHubConfig) =>
    hubOnTestServer(config).pipe(Layer.provideMerge(Layer.effectDiscard(firstStartFails)))
}

const wiring = {
  dryRun: ({ directory }: { readonly directory: string }) => dryRunPipelineLayer(directory),
  hub: hubOnTestServer,
  intake: () => PipelineLayer,
  mailbox: () => FakeM365Layer
}

const serveOptions = { intervalMinutes: 5, since: O.none(), wiring }

const serveFailure = serve(serveOptions).pipe(Effect.catchTag("ConfigError", Effect.die), Effect.flip)

const rejectedKey = DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" })

const needsReview = DocketLedgerRecord.make({
  attempts: 1,
  outcome: DocketNeedsReview.make({
    entry: DocketWrittenEntry.make({ eventId: "event-old" }),
    flags: [],
    messageId: "m-review",
    reason: "no-usable-date"
  }),
  processedOn: LocalDate.make({ year: 2030, month: 1, day: 9 }),
  receivedAt: "2030-01-09T09:00:00.000Z"
})

const waitForHub = (url: string) =>
  eventually(Effect.map(HttpClient.get(url), ({ status }) => status !== NOTHING_SERVED))
const hubAnswers = Effect.flatMap(endpoint, waitForHub)

const decodeOpenItems = S.decodeUnknownEffect(OpenItems)

const connectAt = Effect.fn("test.connectAt")(function* (url: string) {
  yield* waitForHub(url)
  const protocol = yield* Layer.build(
    layerProtocolHttp(
      McpHttpProtocolOptions.make({
        url,
        headers: { [TAILSCALE_LOGIN_HEADER]: ATTORNEY, authorization: `Bearer ${API_TOKEN}` }
      })
    )
  )
  return yield* connect.pipe(Effect.provideContext(protocol))
})

const connectHub = Effect.flatMap(endpoint, connectAt)

const isLocked = S.is(S.Struct({ code: S.Literal("locked") }))
const decodeHubUrl = S.decodeEffect(S.String.check(S.isPattern(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/mcp$/)))
const decodeVerdict = S.decodeEffect(S.fromJsonString(VerdictRow))
const coldHubFile = NodeURL.fileURLToPath(new URL("./support/ColdHub.child.ts", import.meta.url))
const coldHub = Effect.fn("test.coldHub")(function* (cwd: string) {
  const child = yield* ChildProcess.make("bun", [coldHubFile], { cwd, stdout: "pipe", stderr: "inherit" })
  const marker = yield* child.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  const line = yield* Effect.fromOption(marker)
  const url = yield* decodeHubUrl(line)
  const { rpc } = yield* connectAt(url)
  return { rpc, lock: rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "A" } }) }
})

const coldLock = (cwd: string) =>
  coldHub(cwd).pipe(
    Effect.flatMap(({ lock }) => lock),
    Effect.scoped
  )

const openItemIds = Effect.gen(function* () {
  const { rpc } = yield* connectHub
  const result = yield* rpc["tools/call"]({ name: "review_open_items", arguments: { today: "2030-01-09" } })
  const { items } = yield* decodeOpenItems(result.structuredContent)
  return A.map(A.filter(items, isCurrentReviewItem), ({ itemId }) => itemId)
})

const linesNamed = Effect.fnUntraced(function* (message: string) {
  const logs = yield* CapturedLogs
  return yield* logs.named(message)
})

const logged = (message: string) => eventually(Effect.map(linesNamed(message), A.isReadonlyArrayNonEmpty))

describe("@beep/practice-service serve", () => {
  for (const [env, name] of [
    [dataDirectoryEnv, "PRACTICE_REVIEW_HUB_ALLOWED_LOGINS"],
    [{ ...hubEnv, PORT: "private-sentinel" }, "PORT"],
    [{ ...hubEnv, PRACTICE_REVIEW_HUB_API_TOKEN: "private-sentinel" }, "PRACTICE_REVIEW_HUB_API_TOKEN"]
  ] satisfies ReadonlyArray<[Readonly<Record<string, string>>, string]>) {
    it.layer(serveLayer(env))((it) => {
      it.effect(
        `names only the rejected hub setting ${name}`,
        Effect.fnUntraced(function* () {
          yield* serveFailure
          const stopped = yield* linesNamed(LOOP_STOPPED)
          expect(stopped).toStrictEqual([
            { level: "Error", parts: [LOOP_STOPPED, { loop: "review-hub", label: `settings: ${name}` }] }
          ])
        })
      )
    })
  }

  it.layer(serveLayer(hubEnv))((it) => {
    it.effect(
      "keeps provider details out of the journal when settings cannot be read",
      Effect.fnUntraced(function* () {
        const provider = ConfigProvider.make((path) =>
          path[0] === "PRACTICE_REVIEW_HUB_ALLOWED_LOGINS"
            ? Effect.fail(new ConfigProvider.SourceError({ message: "private-sentinel" }))
            : Effect.undefined
        )
        yield* Effect.provideService(serveFailure, ConfigProvider.ConfigProvider, provider)
        const stopped = yield* linesNamed(LOOP_STOPPED)
        expect(stopped).toStrictEqual([
          { level: "Error", parts: [LOOP_STOPPED, { loop: "review-hub", label: "settings source" }] }
        ])
      })
    )
  })
  it.layer(serveLayer({ ...docketEnv, ...hubEnv }), { timeout: "20 seconds" })((it) => {
    it.effect(
      "keeps the hub answering tool calls after a key rejected while it runs stopped docket intake, and does not start docket intake again",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        yield* Ref.set(harness.listingFailures, [true])
        yield* Ref.set(harness.modelAnswers, [O.none(), O.some(rejectedKey)])

        const program = yield* Effect.forkChild(serve(serveOptions))
        yield* asleepUntil(FIVE_MINUTES)
        yield* TestClock.adjust("5 minutes")
        yield* logged(LOOP_STOPPED)
        yield* TestClock.adjust("1 hour")
        const items = yield* openItemIds
        const listings = yield* Ref.get(harness.listings)
        const stopped = yield* linesNamed(LOOP_STOPPED)
        const status = yield* readStatus

        expect(items).toStrictEqual([])
        expect(listings).toBe(1)
        expect(stopped).toStrictEqual([DOCKET_STOPPED])
        expect(status).toStrictEqual({
          consecutiveFailures: 1,
          label: "model: AuthenticationError",
          lastSuccessAt: "never",
          state: "stopped"
        })
        expect(program.pollUnsafe()).toBeUndefined()
      })
    )
  })

  it.layer(serveLayer({ ...docketEnvWithoutMailbox, ...hubEnv, ...noticeEnv }), { timeout: "20 seconds" })((it) => {
    it.effect(
      "leaves the hub and the notice running when docket intake misses a setting",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        const fake = yield* FakeM365

        const program = yield* Effect.forkChild(serve(serveOptions))
        yield* logged(LOOP_STOPPED)
        yield* logged("daily notice")
        const items = yield* openItemIds
        const notices = yield* linesNamed("daily notice")
        const stopped = yield* linesNamed(LOOP_STOPPED)
        const status = yield* readStatus
        const listings = yield* Ref.get(harness.listings)
        const calls = yield* Ref.get(fake.calls)

        expect(items).toStrictEqual([])
        expect(notices).toStrictEqual([{ level: "Info", parts: ["daily notice", '{"status":"nothing-waiting"}'] }])
        expect(stopped).toStrictEqual([
          { level: "Error", parts: [LOOP_STOPPED, { loop: "docket-intake", label: "settings: DOCKET_INTAKE_MAILBOX" }] }
        ])
        expect([status.state, status.label]).toStrictEqual(["stopped", "settings"])
        expect([listings, calls]).toStrictEqual([0, []])
        expect(program.pollUnsafe()).toBeUndefined()
      })
    )
  })

  it.layer(serveLayer({ ...docketEnv, ...hubEnv }), { timeout: "20 seconds" })((it) => {
    it.effect(
      "serves the question docket intake has just stored",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        yield* Ref.set(harness.state, DocketIntakeState.make({ ledger: { "m-review": needsReview } }))

        yield* Effect.forkChild(serve(serveOptions))
        yield* asleepUntil(FIVE_MINUTES)
        const items = yield* openItemIds

        expect(A.map(items, Str.startsWith("docket-intake:no-usable-date:"))).toStrictEqual([true])
      })
    )
  })

  it.layer(serveLayer({ ...docketEnv, ...hubEnv, ...noticeEnv }), { timeout: "20 seconds" })((it) => {
    it.effect(
      "serves the stored docket question and respects file writer handover while the daily notice runs",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        yield* Ref.set(harness.state, DocketIntakeState.make({ ledger: { "m-review": needsReview } }))

        const fs = yield* FileSystem.FileSystem
        const file = `${dataDirectoryEnv.PRACTICE_REVIEW_HUB_DATA_DIR}/verdicts.jsonl`
        const claim = `${file}.lock`
        const service = yield* Effect.forkChild(serve(serveOptions))
        yield* logged("daily notice")
        yield* asleepUntil(FIVE_MINUTES)
        const items = yield* openItemIds

        expect(A.map(items, Str.startsWith("docket-intake:no-usable-date:"))).toStrictEqual([true])

        const { rpc } = yield* connectHub
        const record = rpc["tools/call"]({
          name: "review_record_verdict",
          arguments: { itemId: "kg-answer:1", batchId: "A", verdict: "right" }
        })
        yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
        yield* Effect.flatMap(record, expectVerdictStoreUnavailable)
        const held = yield* fs.readFileString(claim)
        expect(held).toBe("synthetic handover")
        const created = yield* fs.exists(file)
        expect(created).toBe(false)
        yield* fs.remove(claim)
        const accepted = yield* record
        expect(accepted.isError).toBe(false)
        yield* TestClock.adjust("5 minutes")
        yield* asleepUntil(2 * FIVE_MINUTES)
        const row = yield* Effect.flatMap(fs.readFileString(file), decodeVerdict)
        expect(row).toMatchObject({ itemId: "kg-answer:1", batchId: "A", verdict: "right", revision: 1 })
        const stopped = yield* linesNamed(LOOP_STOPPED)
        expect(stopped).toStrictEqual([])
        expect(service.pollUnsafe()).toBeUndefined()
      })
    )
  })

  const journalHubLayer = Layer.mergeAll(
    serveLayer(hubEnv),
    BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Platform)),
    Reactivity.layer,
    Digest.layerWebCrypto
  )

  it.layer(journalHubLayer, { timeout: "20 seconds" })((it) => {
    it.effect("refuses a stale closing judgment without committing a different lock", () =>
      Effect.gen(function* () {
        const dir = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
        const path = yield* Path.Path
        const history = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}\n'
        const input = yield* snapshot(new TextEncoder().encode(history))
        const clock = yield* Layer.build(TestClock.layer())
        yield* Effect.gen(function* () {
          yield* resumeVerdictImport({ ...input, limit: 1 })
          const log = yield* hubJournal(input)
          const newer = yield* decodeVerdict(
            '{"itemId":"kg-answer:2","batchId":"A","verdict":"wrong","revision":1,"recordedAt":300}'
          )
          yield* log.append(newer)
          const before = yield* log.rows
          const stale = yield* decodeVerdict(
            '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":8,"recordedAt":200,"lockedAt":400}'
          )
          const refused = yield* Effect.flip(log.append(stale))
          expect(refused).toMatchObject({ operation: "append" })
          const recovered = yield* hubJournal(input)
          const after = yield* recovered.rows
          expect(after).toEqual(before)
          yield* recovered.append(VerdictRow.make({ ...newer, revision: 2, lockedAt: stale.lockedAt }))
          yield* sealVerdictJournal(input)
          const sealed = yield* Effect.flatMap(readSealedVerdictExport(input), Effect.fromOption)
          expect(sealed.position).toBe(3)
        }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped, Effect.provide(clock))
      })
    )

    it.effect("keeps the selected verdict writer across hub retry and refuses fallback after sealing", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped()
        const file = path.join(dir, "verdicts.jsonl")
        const history = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}\n'
        yield* fs.writeFileString(file, history)
        yield* fs.writeFileString(`${file}.lock`, "synthetic handover", { flag: "wx" })
        const input = yield* snapshot(new TextEncoder().encode(history))
        yield* fs.writeFile(path.join(dir, "frozen.jsonl"), input.bytes)
        const restored = yield* Effect.gen(function* () {
          yield* resumeVerdictImport({ ...input, limit: 1 })
          const verdictLog = yield* hubJournal(input)
          const starts = yield* Ref.make(0)
          const hub = retryingHub(starts)
          const env = ConfigProvider.fromUnknown({ ...hubEnv, PRACTICE_REVIEW_HUB_DATA_DIR: dir })
          const service = yield* serve({ ...serveOptions, wiring: { ...wiring, hub, verdictLog } }).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, env),
            Effect.forkChild
          )
          yield* asleepUntil(HALF_A_MINUTE)
          yield* TestClock.adjust("30 seconds")
          const attempts = yield* Ref.get(starts)
          expect(attempts).toBe(2)
          yield* TestClock.setTime(30400)
          const { rpc } = yield* connectHub
          const record = (batchId: string) =>
            rpc["tools/call"]({
              name: "review_record_verdict",
              arguments: { itemId: "kg-answer:1", batchId, verdict: "withdrawn" }
            })
          yield* fs.remove(`${file}.lock`)
          const sql = yield* SqlClient.SqlClient
          yield* sql`ALTER TABLE review_history RENAME TO interrupted_history`
          const unavailable = {
            code: "store-unavailable",
            message: "The review store failed to read (VerdictLogError)."
          }
          const listing = yield* rpc["tools/call"]({ name: "review_open_items", arguments: { today: "2030-01-09" } })
          const readError = yield* hubError(listing)
          expect(readError).toStrictEqual(unavailable)
          const writeError = yield* Effect.flatMap(record("A"), hubError)
          expect(writeError).toStrictEqual(unavailable)
          yield* sql`ALTER TABLE interrupted_history RENAME TO review_history`
          const accepted = yield* record("A")
          expect(accepted.isError).toBe(false)
          const lock = yield* rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "A" } })
          expect(lock.isError).toBe(false)
          const locked = yield* Effect.flatMap(record("A"), hubError)
          expect(locked).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
          const sealed = yield* sealVerdictJournal(input)
          expect(new TextDecoder().decode(sealed)).toBe(
            `${history}{"itemId":"kg-answer:1","batchId":"A","verdict":"withdrawn","recordedAt":30400,"revision":8}\n{"itemId":"kg-answer:1","batchId":"A","verdict":"withdrawn","recordedAt":30400,"revision":9,"lockedAt":30400}\n`
          )
          const refused = yield* record("B")
          yield* expectVerdictStoreUnavailable(refused)
          const unchanged = yield* fs.readFileString(file)
          expect(unchanged).toBe(history)
          const reopened = yield* readSealedVerdictExport(input).pipe(
            inspectJournal(path.join(dir, "candidate.sqlite")),
            Effect.scoped
          )
          const exported = O.getOrThrow(reopened)
          expect(exported.position).toBe(3)
          expect(exported.bytes).toEqual(sealed)
          yield* Fiber.interrupt(service)
          return exported
        }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped)
        yield* fs.writeFileString(`${file}.lock`, "synthetic handover", { flag: "wx" })
        yield* fs.writeFile(file, restored.bytes)
        yield* releaseVerifiedHistory(dir, restored.position)
        yield* Effect.gen(function* () {
          const { rpc, lock } = yield* coldHub(dir)
          const denied = yield* Effect.flatMap(lock, hubError)
          expect(denied).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
          const recorded = yield* rpc["tools/call"]({
            name: "review_record_verdict",
            arguments: { itemId: "kg-answer:1", batchId: "B", verdict: "right" }
          })
          expect(recorded.isError).toBe(false)
        }).pipe(Effect.scoped)
        const written = yield* fs.readFileString(file)
        const prefix = new TextDecoder().decode(restored.bytes)
        expect(Str.startsWith(prefix)(written)).toBe(true)
        const row = yield* decodeVerdict(Str.slice(prefix.length)(written))
        expect(row).toMatchObject({ itemId: "kg-answer:1", batchId: "B", verdict: "right", revision: 1 })
        expect(O.isNone(row.lockedAt)).toBe(true)
        const restarted = yield* coldHub(dir)
        const locked = yield* restarted.rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "B" } })
        expect(locked.isError).toBe(false)
        const final = yield* fs.readFileString(file)
        expect(Str.startsWith(written)(final)).toBe(true)
        const copied = yield* decodeVerdict(Str.slice(written.length)(final))
        expect(O.isSome(copied.lockedAt)).toBe(true)
        expect(copied).toStrictEqual(VerdictRow.make({ ...row, revision: 2, lockedAt: copied.lockedAt }))
      })
    )
  })

  it.layer(journalHubLayer, { timeout: "20 seconds" })((it) => {
    it.effect("allows exactly one of two running hubs to lock the restored batch after rollback", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped()
        const file = path.join(dir, "verdicts.jsonl")
        const claim = path.join(dir, "verdicts.jsonl.lock")
        const history = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}\n'
        const input = yield* snapshot(new TextEncoder().encode(history))
        yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
        yield* fs.writeFile(path.join(dir, "frozen.jsonl"), input.bytes)
        const output = yield* Effect.gen(function* () {
          yield* resumeVerdictImport({ ...input, limit: 1 })
          return yield* sealVerdictJournal(input)
        }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped)
        yield* fs.writeFile(file, output)
        const first = yield* coldHub(dir)
        const second = yield* coldHub(dir)
        const blocked = yield* Effect.all([first.lock, second.lock], { concurrency: 2 })
        yield* Effect.forEach(blocked, expectVerdictStoreUnavailable, { concurrency: 1, discard: true })
        yield* releaseVerifiedHistory(dir, 1)
        const replies = yield* Effect.all([first.lock, second.lock], { concurrency: 2 })
        expect(A.filter(replies, (reply) => reply.isError === false)).toHaveLength(1)
        const refused = yield* Effect.fromOption(A.findFirst(replies, (reply) => reply.isError === true))
        const failure = yield* hubError(refused)
        if (isLocked(failure)) {
          expect(failure).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
        } else {
          yield* expectVerdictStoreUnavailable(refused)
        }
        const saved = yield* fs.readFileString(file)
        expect(Str.startsWith(history)(saved)).toBe(true)
        expect(Str.slice(history.length)(saved)).toMatch(
          /^\{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":8,"recordedAt":200,"lockedAt":[1-9][0-9]*\}\n$/
        )
        const retry = yield* Effect.flatMap(coldLock(dir), hubError)
        expect(retry).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
        const reopened = yield* fs.readFileString(file)
        const held = yield* fs.exists(claim)
        expect(reopened).toBe(saved)
        expect(held).toBe(false)
      })
    )

    it.effect("rolls back an interrupted lock receipt and requires a fresh hub writer before retry", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped()
        const file = path.join(dir, "verdicts.jsonl")
        const history = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}\n'
        yield* fs.writeFileString(file, history)
        const input = yield* snapshot(new TextEncoder().encode(history))
        const clock = yield* Layer.build(TestClock.layer())
        const env = ConfigProvider.fromUnknown({ ...hubEnv, PRACTICE_REVIEW_HUB_DATA_DIR: dir })
        yield* Effect.gen(function* () {
          yield* resumeVerdictImport({ ...input, limit: 1 })
          const sql = yield* SqlClient.SqlClient
          const start = Effect.fnUntraced(function* () {
            const server = yield* Layer.build(Layer.fresh(testServer))
            const verdictLog = yield* hubJournal(input)
            const service = yield* serve({ ...serveOptions, wiring: { ...wiring, verdictLog } }).pipe(
              Effect.provideService(ConfigProvider.ConfigProvider, env),
              Effect.provide(server),
              Effect.forkChild
            )
            const { rpc } = yield* Effect.provide(connectHub, server)
            return { service, lock: rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "A" } }) }
          })
          yield* TestClock.setTime(400)
          const first = yield* start()
          yield* sql`CREATE TRIGGER interrupt_lock AFTER INSERT ON review_actions BEGIN SELECT RAISE(ABORT,'stop'); END`
          yield* Effect.flatMap(first.lock, expectVerdictStoreUnavailable)
          yield* sql`DROP TRIGGER interrupt_lock`
          yield* Effect.flatMap(first.lock, expectVerdictStoreUnavailable)
          yield* Fiber.interrupt(first.service)
          const state = sql`SELECT attempts, position, (SELECT count(*) FROM review_actions) AS receipts FROM review_writer`
          const interrupted = yield* state
          expect(interrupted).toEqual([{ attempts: 0, position: 1, receipts: 0 }])
          const restarted = yield* start()
          const accepted = yield* restarted.lock
          expect(accepted.isError).toBe(false)
          const locked = yield* Effect.flatMap(restarted.lock, hubError)
          expect(locked).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
          yield* Fiber.interrupt(restarted.service)
          const recovered = yield* state
          expect(recovered).toEqual([{ attempts: 1, position: 2, receipts: 1 }])
          const sealed = yield* sealVerdictJournal(input)
          expect(new TextDecoder().decode(sealed)).toBe(
            `${history}{"itemId":"kg-answer:1","batchId":"A","verdict":"right","recordedAt":200,"revision":8,"lockedAt":400}\n`
          )
          const original = yield* fs.readFileString(file)
          expect(original).toBe(history)
        }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped, Effect.provide(clock))
      })
    )

    it.effect("honors a claim across bind retry and service restart before locking the restored revision", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped()
        const file = path.join(dir, "verdicts.jsonl")
        const claim = path.join(dir, "verdicts.jsonl.lock")
        const history = '{"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}\n'
        yield* fs.writeFileString(file, history)
        yield* fs.writeFileString(claim, "synthetic handover", { flag: "wx" })
        const starts = yield* Ref.make(0)
        const hub = retryingHub(starts)
        const env = ConfigProvider.fromUnknown({ ...hubEnv, PRACTICE_REVIEW_HUB_DATA_DIR: dir })
        const program = serve({ ...serveOptions, wiring: { ...wiring, hub } }).pipe(
          Effect.provideService(ConfigProvider.ConfigProvider, env)
        )
        const first = yield* Effect.forkChild(program)
        yield* asleepUntil(HALF_A_MINUTE)
        yield* TestClock.adjust("30 seconds")
        const { rpc } = yield* connectHub
        const lock = rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "A" } })
        const denied = yield* lock
        yield* expectVerdictStoreUnavailable(denied)
        const intact = yield* fs.readFileString(file)
        const owner = yield* fs.readFileString(claim)
        expect(intact).toBe(history)
        expect(owner).toBe("synthetic handover")
        const original = yield* fs.readFile(file)
        yield* fs.writeFile(path.join(dir, "frozen.jsonl"), original, { flag: "wx" })
        const input = yield* snapshot(new Uint8Array(original))
        const { sealed, position } = yield* Effect.gen(function* () {
          yield* resumeVerdictImport({ ...input, limit: 1 })
          const writer = yield* openVerdictWriter(input)
          const judgment = Judgment.make({
            itemId: "kg-answer:1",
            batchId: "A",
            verdict: "withdrawn",
            recordedAt: 400,
            note: O.none()
          })
          const command = RecordVerdict.make({ judgment })
          const receipt = yield* writer.send("withdraw", command)
          expect(receipt).toMatchObject({ _tag: "Accepted", position: 2, event: { revision: 8 } })
          const active = yield* Effect.flip(releaseVerifiedHistory(dir, 2))
          expect(active).toBe("Active")
          const blocked = yield* lock
          yield* expectVerdictStoreUnavailable(blocked)
          const output = yield* sealVerdictJournal(input)
          const stale = yield* Effect.flip(writer.send("late", command))
          expect(stale).toMatchObject({ _tag: "VerdictWriterError", reason: "Fenced" })
          if (receipt._tag !== "Accepted") return yield* fixtureDefect("Withdrawal was refused")
          return { sealed: output, position: receipt.position }
        }).pipe(journal(path.join(dir, "candidate.sqlite")), Effect.scoped)
        const frozen = yield* fs.readFileString(file)
        expect(frozen).toBe(history)
        yield* interruptReplacement(dir, "after")
        const published = yield* fs.readFile(file)
        expect(new Uint8Array(published)).toEqual(sealed)
        const stillHeld = yield* lock
        yield* expectVerdictStoreUnavailable(stillHeld)
        yield* Fiber.interrupt(first)
        const restarted = yield* Layer.build(Layer.fresh(testServer))
        const previousUrl = yield* endpoint
        const restartedUrl = yield* Effect.provide(endpoint, restarted)
        expect(restartedUrl).not.toBe(previousUrl)
        yield* Effect.forkChild(Effect.provide(program, restarted))
        const reconnected = yield* Effect.provide(connectHub, restarted)
        const retry = reconnected.rpc["tools/call"]({ name: "review_lock_batch", arguments: { batchId: "A" } })
        const deniedAgain = yield* retry
        yield* expectVerdictStoreUnavailable(deniedAgain)
        const coldDenied = yield* coldLock(dir)
        yield* expectVerdictStoreUnavailable(coldDenied)
        const retained = yield* fs.readFileString(claim)
        expect(retained).toBe("synthetic handover")
        const restored = yield* fs.readFileString(file)
        expect(restored).toBe(
          `${history}{"itemId":"kg-answer:1","batchId":"A","verdict":"withdrawn","recordedAt":400,"revision":8}\n`
        )
        const expectHeld = Effect.fn("test.expectHeld")(function* (
          expectedPosition: number,
          reason: "Position" | "History" | "Owner" | "Count" | "Rows",
          installed: string,
          holder: string,
          reader = fs
        ) {
          const mismatch = yield* Effect.flip(
            releaseVerifiedHistory(dir, expectedPosition).pipe(Effect.provideService(FileSystem.FileSystem, reader))
          )
          expect(mismatch).toBe(reason)
          const blocked = yield* retry
          yield* expectVerdictStoreUnavailable(blocked)
          const unchanged = yield* fs.readFileString(file)
          expect(unchanged).toBe(installed)
          const retainedOwner = yield* fs.readFileString(claim)
          expect(retainedOwner).toBe(holder)
        })
        yield* expectHeld(position - 1, "Position", restored, owner)
        const changed = Str.replace("400", "401")(restored)
        expect(changed).not.toBe(restored)
        yield* fs.writeFileString(file, changed)
        yield* expectHeld(position, "History", changed, owner)
        yield* fs.writeFileString(file, restored)
        const withLegacyRead = (contents: string) =>
          FileSystem.FileSystem.of({
            ...fs,
            readFileString: Effect.fn("test.readFileString")((name, encoding) =>
              name === file ? Effect.succeed(contents) : fs.readFileString(name, encoding)
            )
          })
        yield* expectHeld(position, "Count", restored, owner, withLegacyRead(history))
        yield* expectHeld(position, "Rows", restored, owner, withLegacyRead(changed))
        yield* fs.writeFileString(claim, "other fixture")
        yield* expectHeld(position, "Owner", restored, "other fixture")
        yield* fs.writeFileString(claim, owner)
        yield* releaseVerifiedHistory(dir, position)
        const accepted = yield* retry
        expect(accepted.isError).toBe(false)
        const saved = yield* fs.readFileString(file)
        expect(saved).toBe(
          `${restored}{"itemId":"kg-answer:1","batchId":"A","verdict":"withdrawn","revision":9,"recordedAt":400,"lockedAt":30000}\n`
        )
        const coldRetry = yield* coldLock(dir)
        const locked = yield* hubError(coldRetry)
        expect(locked).toStrictEqual({ code: "locked", message: "Review batch A is locked." })
        const reopened = yield* fs.readFileString(file)
        expect(reopened).toBe(saved)
        const released = yield* fs.exists(claim)
        expect(released).toBe(false)
        const attempts = yield* Ref.get(starts)
        expect(attempts).toBe(3)
      })
    )
  })

  it.layer(serveLayer(hubEnv), { timeout: "20 seconds" })((it) => {
    it.effect(
      "starts the hub's server again 30 seconds after it could not start",
      Effect.fnUntraced(function* () {
        const starts = yield* Ref.make(0)
        const hub = retryingHub(starts)

        yield* Effect.forkChild(serve({ ...serveOptions, wiring: { ...wiring, hub } }))
        yield* asleepUntil(HALF_A_MINUTE)
        const startsBefore = yield* Ref.get(starts)
        yield* TestClock.adjust("30 seconds")
        const items = yield* openItemIds
        const startsAfter = yield* Ref.get(starts)
        const ended = yield* linesNamed("review hub server ended; it starts again in 30 seconds")
        const stopped = yield* linesNamed(LOOP_STOPPED)

        expect([startsBefore, startsAfter]).toStrictEqual([1, 2])
        expect(items).toStrictEqual([])
        expect(ended).toStrictEqual([
          { level: "Error", parts: ["review hub server ended; it starts again in 30 seconds", { label: "server" }] }
        ])
        expect(stopped).toStrictEqual([])
      })
    )
  })

  it.layer(serveLayer({ ...fixtureEnv, ...hubEnv, PRACTICE_SERVICE_REVIEW_HUB: "false" }), {
    timeout: "20 seconds"
  })((it) => {
    it.effect(
      "refuses to start with every loop switched off, with exit code 2",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness

        const failure = yield* serveFailure
        const checks = yield* Ref.get(harness.modelChecks)

        expect([failure._tag, failure[Runtime.errorExitCode]]).toStrictEqual(["PracticeServiceCommandError", 2])
        expect(checks).toBe(0)
      })
    )
  })

  it.layer(serveLayer({ ...docketEnv, ...dataDirectoryEnv, PRACTICE_SERVICE_NOTICE: "true" }), {
    timeout: "20 seconds"
  })((it) => {
    it.effect(
      "ends with exit code 4 once every loop that is on has stopped, and names each of them once",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        yield* Ref.set(harness.modelAnswers, [O.some(rejectedKey)])

        const failure = yield* serveFailure
        const stopped = yield* linesNamed(LOOP_STOPPED)
        const status = yield* readStatus

        expect([failure._tag, failure[Runtime.errorExitCode]]).toStrictEqual(["PracticeServiceCommandError", 4])
        expect(stopped).toHaveLength(3)
        expect(A.map(stopped, ({ parts }) => parts)).toEqual(
          expect.arrayContaining([
            [LOOP_STOPPED, { loop: "docket-intake", label: "model: rejected" }],
            [LOOP_STOPPED, { loop: "notice", label: "settings: PRACTICE_REVIEW_HUB_TIME_ZONE" }],
            [LOOP_STOPPED, { loop: "review-hub", label: "settings: PRACTICE_REVIEW_HUB_ALLOWED_LOGINS" }]
          ])
        )
        expect([status.state, status.label]).toStrictEqual(["stopped", "model: AuthenticationError"])
      })
    )
  })

  it.layer(serveLayer({ ...docketEnv, ...dataDirectoryEnv, PRACTICE_SERVICE_REVIEW_HUB: "false" }), {
    timeout: "20 seconds"
  })((it) => {
    it.effect(
      "ends with exit code 4 when the only loop that is on has stopped, and never starts the one that is off",
      Effect.fnUntraced(function* () {
        const harness = yield* PipelineHarness
        yield* Ref.set(harness.modelAnswers, [O.some(rejectedKey)])

        const failure = yield* serveFailure
        const stopped = yield* linesNamed(LOOP_STOPPED)

        expect(failure[Runtime.errorExitCode]).toBe(4)
        expect(stopped).toStrictEqual([DOCKET_STOPPED])
      })
    )
  })

  it.layer(serveLayer({ ...docketEnv, ...hubEnv }), { timeout: "20 seconds" })((it) => {
    it.effect(
      "closes what docket intake and the hub hold when it is interrupted",
      Effect.fnUntraced(function* () {
        const open = yield* Ref.make(0)
        const held = () =>
          Layer.effectDiscard(
            Effect.acquireRelease(
              Ref.update(open, (count) => count + 1),
              () => Ref.update(open, (count) => count - 1)
            )
          )
        const holding = {
          ...wiring,
          hub: (config: ReviewHubConfig) => Layer.merge(hubOnTestServer(config), held()),
          intake: () => Layer.merge(PipelineLayer, held())
        }

        const program = yield* Effect.forkChild(serve({ ...serveOptions, wiring: holding }))
        yield* asleepUntil(FIVE_MINUTES)
        yield* hubAnswers
        const during = yield* Ref.get(open)
        yield* Fiber.interrupt(program)
        const after = yield* Ref.get(open)
        const stopped = yield* linesNamed(LOOP_STOPPED)

        expect([during, after]).toStrictEqual([2, 0])
        expect(stopped).toStrictEqual([])
      })
    )
  })
})
