import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import { describe, expect } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Str from "effect/String"

import {
  ArtifactId,
  ContentDigest,
  OperationId,
  SourceArtifact,
  deriveArtifactId
} from "@beep/file-processing/Artifact"
import { ArchiveExportResult } from "@beep/file-processing/Extraction"
import { ExportArchiveOperation, FileProcessingOperationError } from "@beep/file-processing/Operation"
import { PathSafetyError, isPathWithinRoot } from "@beep/file-processing/PathSafety"
import { StrategyPreference } from "@beep/file-processing/Strategy"
import { Sha256PrefixedDigest } from "@beep/schema/Sha256"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"

const decodeArchiveExportResult = S.decodeEffect(ArchiveExportResult)
const decodeArtifactId = S.decodeEffect(ArtifactId)
const decodeContentDigest = S.decodeEffect(ContentDigest)
const decodeOperationId = S.decodeEffect(OperationId)
const decodeExportArchiveOperation = S.decodeEffect(ExportArchiveOperation)
const decodeSourceArtifact = S.decodeEffect(SourceArtifact)
const encodeArchiveExportResult = S.encodeEffect(ArchiveExportResult)
const encodeExportArchiveOperation = S.encodeEffect(ExportArchiveOperation)
const encodeSourceArtifact = S.encodeEffect(SourceArtifact)

const ArchiveExportResultArbitrary = Arbitrary.schema(ArchiveExportResult)
const ArtifactIdArbitrary = Arbitrary.schema(ArtifactId)
const ContentDigestArbitrary = Arbitrary.schema(ContentDigest)
const OperationIdArbitrary = Arbitrary.schema(OperationId)
const SourceArtifactArbitrary = Arbitrary.schema(SourceArtifact)
const ExportArchiveOperationArbitrary = Arbitrary.schema(ExportArchiveOperation)
const pathSegmentArbitrary = Arbitrary.schema(S.String.check(S.isPattern(/^[a-z][a-z0-9-]{0,12}$/)))

describe("@beep/file-processing", () => {
  it("preserves public schema and error identifiers across package identity changes", () => {
    expect(SchemaAST.resolveIdentifier(ArtifactId.ast)).toBe("@beep/file-processing/Artifact/ArtifactId")
    expect(SchemaAST.resolveIdentifier(ArchiveExportResult.ast)).toBe(
      "@beep/file-processing/Extraction/ArchiveExportResult"
    )
    expect(SchemaAST.resolveIdentifier(ExportArchiveOperation.ast)).toBe(
      "@beep/file-processing/Operation/ExportArchiveOperation"
    )
    expect(SchemaAST.resolveIdentifier(FileProcessingOperationError.ast)).toBe(
      "@beep/file-processing/Operation/FileProcessingOperationError"
    )
    expect(SchemaAST.resolveIdentifier(PathSafetyError.ast)).toBe("@beep/file-processing/PathSafety/PathSafetyError")
    expect(SchemaAST.resolveIdentifier(StrategyPreference.ast)).toBe(
      "@beep/file-processing/Strategy/StrategyPreference"
    )
  })

  it.layer(BunCrypto.layer)("derives child artifact ids distinct from their source artifact", (it) => {
    it.effect(
      "derives child artifact ids distinct from their source artifact",
      Effect.fnUntraced(function* () {
        const sourceId = yield* decodeArtifactId(
          "artifact:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        )
        const childId = yield* deriveArtifactId([sourceId, "children/synthetic-message.txt"])

        expect(childId).not.toBe(sourceId)
        expect(Str.startsWith("artifact:")(childId)).toBe(true)
      })
    )
  })

  it.effect.prop(
    "round-trips schema-derived artifact and operation payloads",
    {
      artifactId: ArtifactIdArbitrary,
      digest: ContentDigestArbitrary,
      operationId: OperationIdArbitrary,
      source: SourceArtifactArbitrary,
      exportOperation: ExportArchiveOperationArbitrary,
      exportResult: ArchiveExportResultArbitrary
    },
    ({ artifactId, digest, operationId, source, exportOperation, exportResult }) =>
      Effect.gen(function* () {
        const decodedArtifactId = yield* decodeArtifactId(artifactId)
        const decodedDigest = yield* decodeContentDigest(digest)
        const decodedOperationId = yield* decodeOperationId(operationId)
        const encodedSource = yield* encodeSourceArtifact(source)
        const decodedSource = yield* decodeSourceArtifact(encodedSource)
        const reencodedSource = yield* encodeSourceArtifact(decodedSource)
        const encodedExport = yield* encodeExportArchiveOperation(exportOperation)
        const decodedExport = yield* decodeExportArchiveOperation(encodedExport)
        const reencodedExport = yield* encodeExportArchiveOperation(decodedExport)
        const encodedResult = yield* encodeArchiveExportResult(exportResult)
        const decodedResult = yield* decodeArchiveExportResult(encodedResult)
        const reencodedResult = yield* encodeArchiveExportResult(decodedResult)

        expect(decodedArtifactId).toBe(artifactId)
        expect(decodedDigest).toBe(digest)
        expect(decodedOperationId).toBe(operationId)
        expect(reencodedSource).toEqual(encodedSource)
        expect(decodedExport.operationKind).toBe("export-archive")
        expect(reencodedExport).toEqual(encodedExport)
        expect(reencodedResult).toEqual(encodedResult)
      }),
    { arbitrary: fcRuns(50) }
  )

  it.prop(
    "keeps path containment explicit and property-tested",
    { rootName: pathSegmentArbitrary, leafName: pathSegmentArbitrary },
    ({ rootName, leafName }) => {
      const root = `/srv/${rootName}`
      const child = `${root}/${leafName}`

      expect(isPathWithinRoot(root, root)).toBe(true)
      expect(isPathWithinRoot(`${root}/`, `${root}\\${leafName}`)).toBe(false)
      expect(isPathWithinRoot(root, child)).toBe(true)
      expect(isPathWithinRoot(root, `/srv/${rootName}-evil/${leafName}`)).toBe(false)
      expect(isPathWithinRoot(root, `${root}/../${rootName}/${leafName}`)).toBe(false)
      expect(isPathWithinRoot(`C:\\srv\\${rootName}`, `C:\\srv\\${rootName}\\${leafName}`)).toBe(true)
      expect(isPathWithinRoot(`C:/srv/${rootName}`, `C:\\srv\\${rootName}\\${leafName}`)).toBe(true)
    },
    { arbitrary: fcRuns(50) }
  )

  it.effect(
    "defines ContentDigest over the shared sha256: grammar with its encoded form unchanged",
    Effect.fnUntraced(function* () {
      const hex = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      const digest = yield* S.decodeEffect(ContentDigest)(`sha256:${hex}`)
      const general: Sha256PrefixedDigest = digest
      const encoded = yield* S.encodeEffect(ContentDigest)(digest)

      expect(encoded).toBe(`sha256:${hex}`)
      expect(S.is(Sha256PrefixedDigest)(general)).toBe(true)
      expect(A.filter([hex, `sha256:${hex}0`, `SHA256:${hex}`], S.is(ContentDigest))).toEqual([])
    })
  )
})
