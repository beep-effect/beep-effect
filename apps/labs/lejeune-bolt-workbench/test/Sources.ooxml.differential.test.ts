// @vitest-environment node

import { it } from "@beep/test-runner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Bytes from "effect/Bytes";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as Zip from "effect/encoding/Zip";
import * as Stream from "effect/Stream";
import { buildFixtureArtifacts } from "@/fixtures/Sources";

const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>Line</t></is></c><c r="B1" t="inlineStr"><is><t>Product</t></is></c><c r="C1" t="inlineStr"><is><t>Grade</t></is></c><c r="D1" t="inlineStr"><is><t>Diameter</t></is></c><c r="E1" t="inlineStr"><is><t>Length</t></is></c><c r="F1" t="inlineStr"><is><t>Quantity</t></is></c><c r="G1" t="inlineStr"><is><t>DTI</t></is></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>A-1</t></is></c><c r="B2" t="inlineStr"><is><t>TC assembly</t></is></c><c r="C2" t="inlineStr"><is><t>F1852 Type 1</t></is></c><c r="D2" t="inlineStr"><is><t>7/8 in</t></is></c><c r="E2" t="inlineStr"><is><t>3-1/4 in</t></is></c><c r="F2" t="inlineStr"><is><t>180</t></is></c><c r="G2" t="inlineStr"><is><t>F959 Type 325</t></is></c></row>
</sheetData></worksheet>`;

const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
const rootRelationshipsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Takeoff" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const workbookRelationshipsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

const templateParts = [
  ["[Content_Types].xml", contentTypesXml],
  ["_rels/.rels", rootRelationshipsXml],
  ["xl/_rels/workbook.xml.rels", workbookRelationshipsXml],
  ["xl/workbook.xml", workbookXml],
  ["xl/worksheets/sheet1.xml", worksheetXml],
] as const;

const documentTree = (document: string) =>
  Stream.make(document).pipe(
    Stream.pipeThroughChannel(Xml.decodeString()),
    Stream.runCollect,
    Effect.map(A.filter((event) => event._tag !== "Declaration"))
  );

const declarationOf = (document: string) =>
  Stream.make(document).pipe(Stream.pipeThroughChannel(Xml.decodeString()), Stream.runHead);

const generatedParts = (bytes: Uint8Array) =>
  Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.mapEffect((entry) =>
      Effect.map(
        Stream.runCollect(entry.body),
        (chunks) => [entry.header.path, new TextDecoder("utf-8", { fatal: true }).decode(Bytes.concat(chunks))] as const
      )
    ),
    Stream.runCollect
  );

it.layer(BunCrypto.layer)("synthetic XLSX parts against the string templates", (it) => {
  describe("Xml.encodeString parts", () => {
    it.effect("holds the template parts in the template order", () =>
      Effect.gen(function* () {
        const { rfqAXlsx } = yield* buildFixtureArtifacts;
        const parts = yield* generatedParts(rfqAXlsx);
        expect(A.map(parts, ([path]) => path)).toEqual(A.map(templateParts, ([path]) => path));
      })
    );

    it.effect("decodes each part to the template's events", () =>
      Effect.gen(function* () {
        const { rfqAXlsx } = yield* buildFixtureArtifacts;
        const parts = yield* generatedParts(rfqAXlsx);
        yield* Effect.forEach(
          A.zip(parts, templateParts),
          ([[path, generated], [, template]]) =>
            Effect.gen(function* () {
              const generatedEvents = yield* documentTree(generated);
              const templateEvents = yield* documentTree(template);
              expect({ path, events: generatedEvents }).toEqual({ path, events: templateEvents });
              const generatedDeclaration = yield* declarationOf(generated);
              const templateDeclaration = yield* declarationOf(template);
              expect(generatedDeclaration).toEqual(templateDeclaration);
            }),
          { concurrency: 1 }
        );
      })
    );
  });
});
