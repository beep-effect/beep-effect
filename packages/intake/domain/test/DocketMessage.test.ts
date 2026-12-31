import { expect } from "@effect/vitest"
import { flow } from "effect/Function"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import {
  DocketAttachmentRef,
  DocketCandidateDate,
  DocketCandidateDateSource,
  DocketMessage,
  DocketSourceDocument,
  DocketSourceFolder,
  TrackedDate,
  TrackedDateType
} from "@beep/intake-domain"
import { it } from "@beep/test-runner"

const receipt = {
  bodyText: "",
  messageId: "fixture",
  receivedAt: "2032-03-01T01:05:00Z",
  receivedDate: "2032-02-29"
}
const decode = S.decodeUnknownResult(DocketMessage)
const encode = flow(S.encodeResult(DocketMessage), Result.getOrThrow)

it("preserves the local receipt day and omits absent metadata on old messages", () => {
  const message = Result.getOrThrow(decode(receipt))
  expect(encode(message)).toEqual({ ...receipt, attachments: [], sourceFolder: "mailbox" })
  expect(encode(DocketMessage.make({ ...receipt, receivedDate: message.receivedDate }))).toEqual(encode(message))
})

it("retains junk and deleted messages with zero-byte attachment metadata", () => {
  for (const sourceFolder of ["junk", "deleted"]) {
    const wire = { ...receipt, sourceFolder, attachments: [{ attachmentId: "f", sizeBytes: 0 }] }
    expect(encode(Result.getOrThrow(decode(wire)))).toEqual(wire)
  }
})

it("preserves provider identifiers and attachment details", () => {
  const wire = {
    ...receipt,
    sourceFolder: "mailbox",
    conversationId: "thread",
    internetMessageId: "<id@fixture.invalid>",
    sender: "sender@fixture.invalid",
    subject: "fixture",
    webLink: "https://fixture.invalid/mail",
    attachments: [{ attachmentId: "a", name: "fixture.pdf", contentType: "application/pdf", sizeBytes: 42 }]
  }
  expect(encode(Result.getOrThrow(decode(wire)))).toStrictEqual(wire)
})

it("rejects invalid days, folders, identifiers and negative sizes", () => {
  for (const change of [
    { receivedDate: "2031-02-29" },
    { sourceFolder: "missing" },
    { messageId: "" },
    { conversationId: "" },
    { internetMessageId: "" },
    { attachments: [{ attachmentId: "" }] },
    { attachments: [{ attachmentId: "f", sizeBytes: -1 }] }
  ]) {
    expect(Result.isFailure(decode({ ...receipt, ...change }))).toBe(true)
  }
})

it("retains source bytes without adding a file name or extracted text", () => {
  const wire = { bytes: new Uint8Array([0, 255]), contentType: "application/pdf" }
  expect(Result.getOrThrow(S.encodeResult(DocketSourceDocument)(DocketSourceDocument.make(wire)))).toStrictEqual(wire)
})

for (const [name, schema] of [
  ["TrackedDate", TrackedDate],
  ["TrackedDateType", TrackedDateType],
  ["DocketCandidateDate", DocketCandidateDate],
  ["DocketCandidateDateSource", DocketCandidateDateSource],
  ["DocketMessage", DocketMessage],
  ["DocketAttachmentRef", DocketAttachmentRef],
  ["DocketSourceDocument", DocketSourceDocument],
  ["DocketSourceFolder", DocketSourceFolder]
] as const) {
  it(`keeps the stored identity of ${name}`, () => {
    const path = `law-practice-use-cases/DocketIntake/DocketIntake.schemas/${name}`
    expect(S.resolveAnnotations(schema)).toMatchObject({
      title: name,
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`
    })
  })
}
