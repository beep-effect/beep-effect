/**
 * Deterministic synthetic Office fixture generation and fixed-layout parsing.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DOC_TEXT_ENGINE_VERSION, DocTextFileProcessingEngine } from "@beep/doc-text";
import {
  ArtifactId,
  ArtifactLocator,
  ContentDigest,
  OperationId,
  SourceArtifact,
} from "@beep/file-processing/Artifact";
import { ExtractFileOperation } from "@beep/file-processing/Operation";
import { $LejeuneBoltWorkbenchId } from "@beep/identity/packages";
import { PosixPath, Sha256HexFromBytes } from "@beep/schema";
import { decodeXmlTextAs } from "@beep/schema/Xml";
import * as A from "effect/Array";
import * as Bytes from "effect/Bytes";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as Zip from "effect/encoding/Zip";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { PROVIDER_RECORDING_SOURCE_TEXT, SourceDocument } from "@/domain/Bundle";
import { EntityId } from "@/domain/Ontology";
import { utf8Bytes } from "@/domain/Utf8";
import type { Sha256Hex } from "@beep/schema";

class SourcesOperationError extends S.TaggedError<SourcesOperationError, { readonly brand: unique symbol }>()(
  "SourcesOperationError",
  { cause: S.Defect({ includeStack: true }) },
  { description: "A failed external operation in Sources.ts." }
) {}

const $I = $LejeuneBoltWorkbenchId.create("fixtures/Sources");

/**
 * Exact synthetic RFQ A text used by fixture generation and provider-recording verification.
 *
 * **Example** (Confirm the synthetic marker)
 *
 * ```ts
 * import { RFQ_A_OUTLOOK_BODY } from "@/fixtures/Sources"
 * import * as Str from "effect/String"
 *
 * console.log(Str.startsWith("SYNTHETIC RFQ A")(RFQ_A_OUTLOOK_BODY)) // true
 * ```
 *
 * @category fixtures
 * @since 0.0.0
 */
export const RFQ_A_OUTLOOK_BODY = PROVIDER_RECORDING_SOURCE_TEXT;
const PROSE_EMAIL = `SYNTHETIC RFQ B for County Shops Expansion. Delivery is 2026-09-20 and certification is required. Do not infer coating approval.`;
const XLSX_ROW_TEXT = "A-1 | TC assembly | F1852 Type 1 | 7/8 in | 3-1/4 in | 180 | F959 Type 325";
const PDF_SCHEDULE_TEXT =
  "Line B-1 | Product heavy hex bolt only | Grade A490 Type 1 | Diameter 3/4 in | Length 2-1/2 in | Quantity 860 | Finish HDG | DTI F959 Type 325";
const FIXED_PDF_DATE = DateTime.toDateUtc(DateTime.makeUnsafe("2026-08-27T00:00:00.000Z"));
const FIXED_XLSX_MTIME = DateTime.toDateUtc(DateTime.makeUnsafe("2026-08-26T19:00:00.000Z"));

const XLSX_HEADER_CELLS = ["Line", "Product", "Grade", "Diameter", "Length", "Quantity", "DTI"];
const XLSX_COLUMNS = ["A", "B", "C", "D", "E", "F", "G"];
const SPREADSHEET_NAMESPACE = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const PACKAGE_RELATIONSHIPS_NAMESPACE = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_RELATIONSHIPS_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const xmlElement = (
  name: string,
  attributes: Readonly<Record<string, string>> = {},
  children: Array<Xml.Element | string> = []
): Xml.Element => ({ name, attributes, children });

const inlineStringRow = (rowNumber: number, cells: ReadonlyArray<string>): Xml.Element =>
  xmlElement(
    "row",
    { r: `${rowNumber}` },
    A.map(A.zip(XLSX_COLUMNS, cells), ([column, text]) =>
      xmlElement("c", { r: `${column}${rowNumber}`, t: "inlineStr" }, [
        xmlElement("is", {}, [xmlElement("t", {}, [text])]),
      ])
    )
  );

const worksheetElement = xmlElement("worksheet", { xmlns: SPREADSHEET_NAMESPACE }, [
  xmlElement("sheetData", {}, [
    "\n",
    inlineStringRow(1, XLSX_HEADER_CELLS),
    "\n",
    inlineStringRow(2, Str.split(XLSX_ROW_TEXT, " | ")),
    "\n",
  ]),
]);

const contentTypesElement = xmlElement(
  "Types",
  { xmlns: "http://schemas.openxmlformats.org/package/2006/content-types" },
  [
    xmlElement("Default", {
      Extension: "rels",
      ContentType: "application/vnd.openxmlformats-package.relationships+xml",
    }),
    xmlElement("Default", { Extension: "xml", ContentType: "application/xml" }),
    xmlElement("Override", {
      PartName: "/xl/workbook.xml",
      ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
    }),
    xmlElement("Override", {
      PartName: "/xl/worksheets/sheet1.xml",
      ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml",
    }),
  ]
);

const relationshipsElement = (type: string, target: string): Xml.Element =>
  xmlElement("Relationships", { xmlns: PACKAGE_RELATIONSHIPS_NAMESPACE }, [
    xmlElement("Relationship", { Id: "rId1", Type: `${OFFICE_RELATIONSHIPS_NAMESPACE}/${type}`, Target: target }),
  ]);

const workbookElement = xmlElement(
  "workbook",
  { xmlns: SPREADSHEET_NAMESPACE, "xmlns:r": OFFICE_RELATIONSHIPS_NAMESPACE },
  [xmlElement("sheets", {}, [xmlElement("sheet", { name: "Takeoff", sheetId: "1", "r:id": "rId1" })])]
);

const ooxmlDocument = (root: Xml.Element) =>
  Stream.fromIterable<Xml.Event>([
    { _tag: "Declaration", version: "1.0", encoding: "UTF-8", standalone: true },
    { _tag: "Text", text: "\n" },
    ...Xml.toEvents(root),
  ]).pipe(Stream.pipeThroughChannel(Xml.encodeString()), Stream.mkString);

class XlsxInlineString extends S.Opaque<XlsxInlineString, { readonly brand: unique symbol }>()(
  S.Struct({ t: S.String }).pipe($I.annoteSchema("XlsxInlineString"))
) {}
class XlsxCell extends S.Opaque<XlsxCell, { readonly brand: unique symbol }>()(
  S.Struct({
    is: XlsxInlineString,
    r: S.String,
    t: S.tag("inlineStr"),
  }).pipe($I.annoteSchema("XlsxCell"))
) {}
class XlsxRow extends S.Opaque<XlsxRow, { readonly brand: unique symbol }>()(
  S.Struct({ c: S.NonEmptyArray(XlsxCell), r: S.String }).pipe($I.annoteSchema("XlsxRow"))
) {}
class XlsxSheetData extends S.Opaque<XlsxSheetData, { readonly brand: unique symbol }>()(
  S.Struct({ row: S.NonEmptyArray(XlsxRow) }).pipe($I.annoteSchema("XlsxSheetData"))
) {}
class XlsxWorksheet extends S.Opaque<XlsxWorksheet, { readonly brand: unique symbol }>()(
  S.Struct({ sheetData: XlsxSheetData }).pipe($I.annoteSchema("XlsxWorksheet"))
) {}
class XlsxDocument extends S.Opaque<XlsxDocument, { readonly brand: unique symbol }>()(
  S.Struct({ worksheet: XlsxWorksheet }).pipe($I.annoteSchema("XlsxDocument"))
) {}

const decodeWorksheetXml = decodeXmlTextAs(XlsxDocument);

/**
 * Typed fixture generation or parsing failure.
 *
 * **Example** (Create a parsing failure)
 *
 * ```ts
 * import { FixtureError } from "@/fixtures/Sources"
 *
 * console.log(FixtureError.make({ stage: "xlsx-parse", message: "missing sheet" })._tag)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class FixtureError extends S.TaggedError<FixtureError, { readonly brand: unique symbol }>($I`FixtureError`)(
  "FixtureError",
  {
    cause: S.optionalKey(S.Defect({ includeStack: true })),
    message: S.NonEmptyString,
    stage: S.NonEmptyString,
  },
  $I.annoteError<FixtureError>("FixtureError", {
    title: "LeJeune fixture error",
    description: "A typed failure while generating or parsing one fixed synthetic Office fixture.",
  })
) {}

/**
 * Generated source bytes plus the parsed source documents they deterministically produce.
 *
 * **Example** (Inspect the XLSX byte field)
 *
 * ```ts
 * import { GeneratedFixtureArtifacts } from "@/fixtures/Sources"
 *
 * console.log(GeneratedFixtureArtifacts.fields.rfqAXlsx !== undefined) // true
 * ```
 *
 * @category fixtures
 * @since 0.0.0
 */
export class GeneratedFixtureArtifacts extends S.Opaque<GeneratedFixtureArtifacts, { readonly brand: unique symbol }>()(
  S.Struct({
    rfqAEmail: S.Uint8Array,
    rfqAXlsx: S.Uint8Array,
    rfqBEmail: S.Uint8Array,
    rfqBPdf: S.Uint8Array,
    sources: S.NonEmptyArray(SourceDocument),
  }).pipe(
    $I.annoteSchema("GeneratedFixtureArtifacts", {
      description: "Deterministic synthetic Office bytes and their four parsed exact-text source records.",
    })
  )
) {}

const fixtureError = (stage: string, message: string): FixtureError => FixtureError.make({ message, stage });

const fixtureErrorWithCause = (stage: string, message: string, cause: unknown): FixtureError =>
  FixtureError.make({ cause, message, stage });

const xlsxPart = (path: string, xml: string): Zip.ContentEntry =>
  Zip.file(path, xml, { method: "Store", mtime: FIXED_XLSX_MTIME });

const makeXlsxBytes = Effect.fn("LeJeuneFixtures.makeXlsxBytes")(
  function* () {
    const parts = yield* Effect.forEach(
      [
        ["[Content_Types].xml", contentTypesElement],
        ["_rels/.rels", relationshipsElement("officeDocument", "xl/workbook.xml")],
        ["xl/_rels/workbook.xml.rels", relationshipsElement("worksheet", "worksheets/sheet1.xml")],
        ["xl/workbook.xml", workbookElement],
        ["xl/worksheets/sheet1.xml", worksheetElement],
      ] as const,
      ([path, root]) => Effect.map(ooxmlDocument(root), (xml) => xlsxPart(path, xml)),
      { concurrency: 1 }
    );
    return yield* Stream.fromIterable(parts).pipe(
      Stream.pipeThroughChannel(Zip.encode()),
      Stream.runCollect,
      Effect.map(Bytes.concat)
    );
  },
  Effect.mapError((cause) =>
    fixtureErrorWithCause("xlsx-generate", "Failed to generate the deterministic synthetic XLSX fixture.", cause)
  )
);

const xlsxPartBytes = (bytes: Uint8Array, path: string) =>
  Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.filter((entry) => entry.header.path === path),
    Stream.mapEffect((entry) => Effect.map(Stream.runCollect(entry.body), Bytes.concat)),
    Stream.runHead
  );

const makePdfBytes = Effect.fn("LeJeuneFixtures.makePdfBytes")(
  function* () {
    const document = yield* Effect.tryPromise({
      try: () => PDFDocument.create(),
      catch: (cause) => SourcesOperationError.make({ cause }),
    });
    yield* Effect.try({
      try: () => {
        document.setAuthor("beep synthetic fixture generator");
        document.setCreationDate(FIXED_PDF_DATE);
        document.setCreator("@beep/lejeune-bolt-workbench");
        document.setModificationDate(FIXED_PDF_DATE);
        document.setProducer("@beep/lejeune-bolt-workbench");
        document.setSubject("SYNTHETIC RFQ B schedule");
        document.setTitle("SYNTHETIC RFQ B schedule");
      },
      catch: (cause) => SourcesOperationError.make({ cause }),
    });
    const font = yield* Effect.tryPromise({
      try: () => document.embedFont(StandardFonts.Helvetica),
      catch: (cause) => SourcesOperationError.make({ cause }),
    });
    yield* Effect.try({
      try: () => {
        const page = document.addPage([1_200, 300]);
        page.drawText(PDF_SCHEDULE_TEXT, { font, size: 11, x: 24, y: 220 });
      },
      catch: (cause) => SourcesOperationError.make({ cause }),
    });
    return yield* Effect.tryPromise({
      try: () => document.save({ addDefaultPage: false, useObjectStreams: false }),
      catch: (cause) => SourcesOperationError.make({ cause }),
    });
  },
  Effect.mapError((cause) =>
    fixtureErrorWithCause("pdf-generate", "Failed to generate the deterministic synthetic PDF fixture.", cause.cause)
  )
);

const parseXlsx = Effect.fn("LeJeuneFixtures.parseXlsx")(function* (bytes: Uint8Array) {
  const sheetBytes = yield* xlsxPartBytes(bytes, "xl/worksheets/sheet1.xml").pipe(
    Effect.mapError((cause) => fixtureErrorWithCause("xlsx-unzip", "Failed to open the synthetic XLSX fixture.", cause))
  );
  const sheet = yield* sheetBytes.pipe(
    Effect.fromOption(() => fixtureError("xlsx-parse", "Synthetic XLSX fixture is missing sheet1.xml.")),
    Effect.flatMap((value) =>
      Effect.try({
        try: () => new TextDecoder("utf-8", { fatal: true }).decode(value),
        catch: (cause) => fixtureErrorWithCause("xlsx-parse", "Synthetic XLSX worksheet is not valid UTF-8.", cause),
      }).pipe(
        Effect.flatMap(decodeWorksheetXml),
        Effect.mapError((cause) =>
          fixtureErrorWithCause("xlsx-parse", "Synthetic XLSX worksheet did not match the fixed layout.", cause)
        )
      )
    )
  );
  const dataRow = yield* A.get(sheet.worksheet.sheetData.row, 1).pipe(
    Effect.fromOption(() => fixtureError("xlsx-parse", "Synthetic XLSX fixture is missing its data row."))
  );
  const values = A.map(dataRow.c, (cell) => cell.is.t);
  const parsed = A.join(values, " | ");
  return Str.Equivalence(parsed, XLSX_ROW_TEXT)
    ? parsed
    : yield* fixtureError("xlsx-parse", "Synthetic XLSX data row changed from the frozen layout.");
});

const makePdfOperation = (id: string, digest: Sha256Hex, bytes: Uint8Array): ExtractFileOperation => {
  const relativePath = PosixPath.make(`${id}.pdf`);
  return ExtractFileOperation.make({
    format: "pdf-text-layer",
    operationId: OperationId.make(`operation:${digest}`),
    operationKind: "extract",
    preference: { engine: "tika" },
    source: SourceArtifact.make({
      bytes,
      digest: ContentDigest.make(`sha256:${digest}`),
      extension: "pdf",
      id: ArtifactId.make(`artifact:${digest}`),
      locator: ArtifactLocator.make({ kind: "synthetic", value: relativePath }),
      name: `${id}.pdf`,
      relativePath,
      sizeBytes: S.Natural.make(bytes.byteLength),
    }),
  });
};

const parsePdf = Effect.fn("LeJeuneFixtures.parsePdf")(function* (id: string, digest: Sha256Hex, bytes: Uint8Array) {
  const result = yield* DocTextFileProcessingEngine.extract(makePdfOperation(id, digest, bytes)).pipe(
    Effect.mapError((cause) =>
      fixtureErrorWithCause("pdf-parse", "The synthetic PDF text layer could not be extracted.", cause)
    )
  );
  const text = yield* O.fromUndefinedOr(result.text).pipe(
    Effect.fromOption(() => fixtureError("pdf-parse", "The synthetic PDF fixture has no text layer."))
  );
  yield* Effect.fail(fixtureError("pdf-parse", "The synthetic PDF text layer changed from the frozen layout.")).pipe(
    Effect.when(Effect.succeed(!Str.includes(PDF_SCHEDULE_TEXT)(text)))
  );
  return PDF_SCHEDULE_TEXT;
});

const hashBytes = Effect.fn("LeJeuneFixtures.hashBytes")((bytes: Uint8Array) =>
  S.decodeEffect(Sha256HexFromBytes)(bytes).pipe(
    Effect.mapError((cause) => fixtureErrorWithCause("sha256", "Failed to hash synthetic fixture bytes.", cause))
  )
);

/**
 * Generate both Office fixture pairs, parse the XLSX and PDF, and freeze source hashes.
 *
 * **Details**
 *
 * The XLSX and PDF binaries exist only in memory or in the caller-selected machine-local
 * bundle directory. The repository stores their deterministic generators, never binary payloads.
 *
 * **Example** (Build deterministic artifacts)
 *
 * ```ts
 * import { buildFixtureArtifacts } from "@/fixtures/Sources"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(buildFixtureArtifacts)) // true
 * ```
 *
 * @category fixtures
 * @since 0.0.0
 */
export const buildFixtureArtifacts = Effect.gen(function* () {
  const rfqAEmail = utf8Bytes(RFQ_A_OUTLOOK_BODY);
  const rfqAXlsx = yield* makeXlsxBytes();
  const rfqBEmail = utf8Bytes(PROSE_EMAIL);
  const rfqBPdf = yield* makePdfBytes();
  const [rfqAEmailHash, rfqAXlsxHash, rfqBEmailHash, rfqBPdfHash] = yield* Effect.all(
    [hashBytes(rfqAEmail), hashBytes(rfqAXlsx), hashBytes(rfqBEmail), hashBytes(rfqBPdf)],
    { concurrency: 4 }
  );
  const xlsxText = yield* parseXlsx(rfqAXlsx);
  const pdfText = yield* parsePdf("rfq-b-schedule", rfqBPdfHash, rfqBPdf);
  const sources = Tuple.make(
    SourceDocument.make({
      format: "outlook-body-table",
      id: EntityId.make("rfq-a-outlook-body"),
      layoutId: "rfq-a",
      mediaType: "text/plain",
      sha256: rfqAEmailHash,
      text: RFQ_A_OUTLOOK_BODY,
    }),
    SourceDocument.make({
      format: "xlsx-takeoff",
      id: EntityId.make("rfq-a-xlsx-takeoff"),
      layoutId: "rfq-a",
      mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sha256: rfqAXlsxHash,
      text: xlsxText,
    }),
    SourceDocument.make({
      format: "prose-email",
      id: EntityId.make("rfq-b-prose-email"),
      layoutId: "rfq-b",
      mediaType: "text/plain",
      sha256: rfqBEmailHash,
      text: PROSE_EMAIL,
    }),
    SourceDocument.make({
      format: "pdf-text-layer",
      id: EntityId.make("rfq-b-pdf-schedule"),
      layoutId: "rfq-b",
      mediaType: "application/pdf",
      sha256: rfqBPdfHash,
      text: pdfText,
    })
  );
  yield* Effect.logInfo("Built deterministic synthetic Office fixture pairs.").pipe(
    Effect.annotateLogs({
      "lejeune.fixture_count": A.length(sources),
      "lejeune.pdf_parser_version": DOC_TEXT_ENGINE_VERSION,
    })
  );
  return GeneratedFixtureArtifacts.make({ rfqAEmail, rfqAXlsx, rfqBEmail, rfqBPdf, sources });
}).pipe(Effect.withSpan("lejeune.fixtures.build"));
