import { NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import {
  ApprovalRecord,
  BoundingBox,
  ConfirmationSource,
  DrawingError,
  EmailAddress,
  EmailConfirmation,
  EngineInfo,
  MailReader,
  ModelSummary,
  PdfBackend,
  RenderManifest,
  Sha256Hex,
  SheetSetApproval,
  SignRequest,
  approvalStatement
} from "@beep/technical-drawing"
import { it } from "@beep/test-runner"
import { A } from "@beep/utils"

const RenderManifestJson = S.fromJsonString(RenderManifest)
const ApprovalRecordJson = S.fromJsonString(ApprovalRecord)

const approver = EmailAddress.make("attorney@example.com")
const pdfBytes = new TextEncoder().encode("%PDF-1.6 synthetic sheet set")

const sha256 = (bytes: Uint8Array) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", bytes.slice().buffer)).pipe(
    Effect.map((digest) =>
      Sha256Hex.make(
        pipe(
          A.fromIterable(new Uint8Array(digest)),
          A.map((b) => Str.padStart(2, "0")(b.toString(16))),
          A.join("")
        )
      )
    )
  )

const mailRepliesByMessageId = new Map<string, (statement: string) => EmailConfirmation>([
  [
    "approved",
    (statement) =>
      EmailConfirmation.make({
        internetMessageId: "<approved@example.com>",
        from: approver,
        sender: approver,
        receivedAt: "2026-10-06T12:00:00Z",
        authoredText: `Thanks.\n${statement}\n`
      })
  ],
  [
    "impostor",
    (statement) =>
      EmailConfirmation.make({
        internetMessageId: "<impostor@example.com>",
        from: EmailAddress.make("assistant@example.com"),
        sender: EmailAddress.make("assistant@example.com"),
        receivedAt: "2026-10-06T12:00:00Z",
        authoredText: `${statement}\n`
      })
  ],
  [
    "forward",
    (statement) =>
      EmailConfirmation.make({
        internetMessageId: "<forward@example.com>",
        from: approver,
        sender: approver,
        receivedAt: "2026-10-06T12:00:00Z",
        authoredText: `FYI\n---------- Forwarded message ---------\nFrom: Developer\n${statement}\n`
      })
  ]
])

const current = { statement: "" }

const MailFake = Layer.succeed(
  MailReader,
  MailReader.of({
    authoredText: Effect.fnUntraced(function* (messageId) {
      const make = mailRepliesByMessageId.get(messageId)
      return make === undefined
        ? yield* DrawingError.make({ reason: "io", message: `no message ${messageId}` })
        : make(current.statement)
    })
  })
)

const PdfFake = Layer.succeed(
  PdfBackend,
  PdfBackend.of({
    svgToPdf: Effect.fn("PdfFake.svgToPdf")(() => Effect.void),
    inspect: Effect.fn("PdfFake.inspect")(() =>
      Effect.die(DrawingError.make({ reason: "pdf", message: "Unexpected inspect during approval" }))
    ),
    measurePage: Effect.fn("PdfFake.measurePage")(() =>
      Effect.die(DrawingError.make({ reason: "pdf", message: "Unexpected measurePage during approval" }))
    ),
    pageText: Effect.fnUntraced(function* (_, page) {
      return page === 2 ? `Reviewed FIG. 1-8\n${current.statement}\nInitials: AB\n` : "Request page only\n"
    })
  })
)

const TestLayer = SheetSetApproval.layer.pipe(
  Layer.provide(Layer.merge(MailFake, PdfFake)),
  Layer.provideMerge(NodeServices.layer)
)

const writeSheetSet = Effect.fnUntraced(function* (recorded: O.Option<EmailAddress> = O.some(approver)) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped()
  yield* fs.writeFile(path.join(dir, "sheets.pdf"), pdfBytes)
  const pdfSha256 = yield* sha256(pdfBytes)
  const manifest = RenderManifest.make({
    title: "Synthetic bracket",
    specSha256: pdfSha256,
    engine: EngineInfo.make({ name: "fake", version: "0", binarySha256: "" }),
    model: ModelSummary.make({
      boundingBox: BoundingBox.make({ min: [0, 0, 0], max: [1, 1, 1] }),
      volume: 1,
      faceCount: 6,
      edgeCount: 12
    }),
    scale: 1,
    figures: [],
    omissions: [],
    pdfFile: "sheets.pdf",
    pdfSha256,
    validation: O.none(),
    approver: recorded
  })
  const json = yield* S.encodeUnknownEffect(RenderManifestJson)(manifest)
  const manifestPath = path.join(dir, "manifest.json")
  yield* fs.writeFileString(manifestPath, json)
  current.statement = approvalStatement(pdfSha256)
  return { dir, manifestPath, pdfSha256 }
})

const sign = (manifestPath: string, source: ConfirmationSource) =>
  SheetSetApproval.use((service) => service.sign(SignRequest.make({ manifestPath, by: "developer", source })))

describe("@beep/technical-drawing sheet-set approval", () => {
  it.layer(TestLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "prints the statement and records an email approval next to the manifest",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { dir, manifestPath, pdfSha256 } = yield* writeSheetSet()
        const statement = yield* SheetSetApproval.use((service) => service.statement(manifestPath))
        expect(statement).toBe(`I approve design-figure sheet set ${pdfSha256} for filing.`)
        const record = yield* sign(manifestPath, ConfirmationSource.cases.email.make({ messageId: "approved" }))
        assertTrue(S.is(ApprovalRecord)(record))
        expect(record.confirmationLocator).toBe("<approved@example.com>")
        expect(record.matchedAddress).toBe("attorney@example.com")
        const written = yield* fs.readFileString(path.join(dir, "approval.json"))
        const reread = yield* S.decodeEffect(ApprovalRecordJson)(written)
        expect(reread, "the stored approval.json decodes back to the returned record").toEqual(record)
        expect(reread.sheetSetSha256).toBe(pdfSha256)
      })
    )

    it.effect(
      "refuses an impostor sender and a forwarded statement",
      Effect.fnUntraced(function* () {
        const { manifestPath } = yield* writeSheetSet()
        const impostor = yield* Effect.flip(
          sign(manifestPath, ConfirmationSource.cases.email.make({ messageId: "impostor" }))
        )
        expect(impostor.reason).toBe("approval")
        expect(impostor.message).toContain("from/sender")
        const forward = yield* Effect.flip(
          sign(manifestPath, ConfirmationSource.cases.email.make({ messageId: "forward" }))
        )
        expect(forward.message).toContain("quoted or forwarded")
      })
    )

    it.effect(
      "accepts the initialed PDF page under the corpus root and refuses other pages or roots",
      Effect.fnUntraced(function* () {
        const path = yield* Path.Path
        const { dir, manifestPath } = yield* writeSheetSet()
        const pdf = (initialedPage: number, root = dir, deliveredBy = approver) =>
          ConfirmationSource.cases.pdf.make({
            path: path.join(dir, "approval.pdf"),
            initialedPage,
            attestedBy: "operator",
            deliveredBy,
            allowedRoot: root
          })
        const record = yield* sign(manifestPath, pdf(2))
        expect(record.confirmationKind).toBe("pdf")
        expect(record.attestedBy).toBe("operator")
        const wrongPage = yield* Effect.flip(sign(manifestPath, pdf(1)))
        expect(wrongPage.message).toContain("no line that is exactly")
        const outside = yield* Effect.flip(sign(manifestPath, pdf(2, path.join(dir, "elsewhere"))))
        expect(outside.message).toContain("not under the corpus root")
        const stranger = yield* Effect.flip(sign(manifestPath, pdf(2, dir, EmailAddress.make("someone@example.com"))))
        expect(
          stranger.reason,
          "the deliverer is the operator's attestation, checked against the recorded approver"
        ).toBe("approval")
        expect(stranger.message).toContain("not attested as delivered by the recorded approver")
      })
    )

    it.effect(
      "takes the approver from the manifest, so a reply from any other address is refused",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const other = yield* writeSheetSet(EmailAddress.makeOption("partner@example.com"))
        const wrongApprover = yield* Effect.flip(
          sign(other.manifestPath, ConfirmationSource.cases.email.make({ messageId: "approved" }))
        )
        expect(
          wrongApprover.reason,
          "the manifest records partner@example.com, so the attorney@example.com reply is refused"
        ).toBe("approval")
        expect(wrongApprover.message).toContain("from/sender is not the recorded approver")
        const exists1 = yield* fs.exists(path.join(other.dir, "approval.json"))
        expect(exists1).toBe(false)
        const unbound = yield* writeSheetSet(O.none())
        const noApprover = yield* Effect.flip(
          sign(unbound.manifestPath, ConfirmationSource.cases.email.make({ messageId: "approved" }))
        )
        expect(noApprover.message, "a set rendered from a spec without an approver cannot be signed at all").toContain(
          "records no approver"
        )
        const exists2 = yield* fs.exists(path.join(unbound.dir, "approval.json"))
        expect(exists2).toBe(false)
      })
    )

    it.effect(
      "refuses a sheet set whose PDF changed after rendering",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const { dir, manifestPath } = yield* writeSheetSet()
        yield* fs.writeFileString(path.join(dir, "sheets.pdf"), "%PDF-1.6 edited")
        const error = yield* Effect.flip(
          sign(manifestPath, ConfirmationSource.cases.email.make({ messageId: "approved" }))
        )
        expect(error.message).toContain("no longer matches its manifest")
      })
    )
  })
})
