import { DocTextError, DocTextFileProcessingEngine } from "@beep/doc-text";
import {
  ArtifactId,
  ArtifactLocator,
  ContentDigest,
  OperationId,
  SourceArtifact,
} from "@beep/file-processing/Artifact";
import { ExtractFileOperation } from "@beep/file-processing/Operation";
import { PosixPath } from "@beep/schema/PosixPath";
import { it } from "@beep/test-runner";
import * as A from "@beep/utils/Array";
import * as O from "@beep/utils/Option";
import { describe, expect } from "@effect/vitest";
import { Document, Packer, Paragraph, TextRun } from "docx";
import * as Effect from "effect/Effect";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { strToU8, Unzip, UnzipInflate, unzipSync, Zip, ZipDeflate, zipSync } from "fflate";
import mammoth from "mammoth";
import { SaxesParser } from "saxes";
import type { UnzipFile } from "fflate";

const DOCX_MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const DOCX_MAX_ENTRIES = 512;
const DOCX_MAX_XML_NODES = 1_000_000;
const DOCX_MAX_XML_DEPTH = 128;
const DOCX_COMPRESSED_CHUNK_BYTES = 1_024;
const DOCX_XML_BYTES_PER_NODE = 8;

const legacyBoundedDocx = Effect.fn("DocTextLegacy.boundDocx")((bytes: Uint8Array, maxBytes: number) =>
  Effect.try({
    try: () => {
      if (bytes.byteLength > DOCX_MAX_SOURCE_BYTES) throw DocTextError.fromReason("input-limit");
      let total = 0;
      let entries = 0;
      let completed = 0;
      let started = 0;
      let nodes = 0;
      const maxNodes = Math.max(1, Math.min(DOCX_MAX_XML_NODES, Math.floor(maxBytes / DOCX_XML_BYTES_PER_NODE)));
      let files = R.empty<string, Uint8Array>();
      let members = R.empty<string, UnzipFile>();
      let relationships = R.empty<string, Readonly<Record<string, string>>>();
      const names = MutableHashSet.empty<string>();
      const exceeded = () => {
        throw DocTextError.fromReason("input-limit");
      };
      const chargeNode = () => {
        if (++nodes > maxNodes) exceeded();
      };
      const unzip = new Unzip((file) => {
        if (++entries > DOCX_MAX_ENTRIES) exceeded();
        if (
          MutableHashSet.has(names, file.name) ||
          Str.startsWith("/")(file.name) ||
          Str.includes("\\")(file.name) ||
          Str.includes("//")(file.name) ||
          A.some(Str.split("/")(file.name), (part) => part === "." || part === "..")
        ) {
          throw DocTextError.fromReason("extraction");
        }
        MutableHashSet.add(names, file.name);
        members = R.set(members, file.name, file);
      });
      unzip.register(UnzipInflate);
      for (let offset = 0; offset < bytes.byteLength; offset += DOCX_COMPRESSED_CHUNK_BYTES) {
        unzip.push(
          bytes.subarray(offset, offset + DOCX_COMPRESSED_CHUNK_BYTES),
          offset + DOCX_COMPRESSED_CHUNK_BYTES >= bytes.byteLength
        );
      }
      if (entries === 0) throw DocTextError.fromReason("extraction");

      const joinPathLikeMammoth = (name: string, target: string) => {
        const base = Str.replace(/(?:^|\/)_rels\/[^/]*$/, "")(name);
        return Str.startsWith("/")(target) ? Str.slice(1)(target) : Str.isEmpty(base) ? target : `${base}/${target}`;
      };
      const relationshipTypes = A.map(
        ["officeDocument", "comments", "endnotes", "footnotes", "numbering", "styles"],
        (part) => `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${part}`
      );
      const readPart = (name: string): Readonly<Record<string, string>> => {
        const cached = relationships[name];
        if (cached !== undefined) return cached;
        const file = members[name];
        if (file === undefined) return R.empty();
        if (file.originalSize !== undefined && file.originalSize > maxBytes - total) exceeded();
        let chunks: ReadonlyArray<Uint8Array> = [];
        file.ondata = (error, data, final) => {
          if (error !== null) throw S.is(DocTextError)(error) ? error : DocTextError.fromReason("extraction");
          total += data.byteLength;
          if (total > maxBytes) exceeded();
          chunks = A.append(chunks, data);
          if (final) ++completed;
        };
        ++started;
        file.start();
        if (started !== completed) throw DocTextError.fromReason("extraction");
        const content = Buffer.concat(chunks);
        files = R.set(files, name, content);
        const text = Str.replace(/^\uFEFF+/, "")(new TextDecoder("utf-8", { fatal: true }).decode(content));
        let targets = R.empty<string, string>();
        let depth = 0;
        const scopes: Array<MutableHashMap.MutableHashMap<string, string>> = [];
        const bindNamespace = (
          bindings: MutableHashMap.MutableHashMap<string, string>,
          [attribute, uri]: [string, string]
        ) => {
          if (attribute === "xmlns") MutableHashMap.set(bindings, "", uri);
          else if (Str.startsWith("xmlns:")(attribute)) MutableHashMap.set(bindings, Str.slice(6)(attribute), uri);
        };
        const pushNamespaceScope = (attributes: Readonly<Record<string, string>>) => {
          const scope = MutableHashMap.empty<string, string>();
          for (const attribute of R.toEntries(attributes)) bindNamespace(scope, attribute);
          scopes.push(scope);
        };
        const namespaceUri = (prefix: string) => {
          for (let index = scopes.length - 1; index >= 0; --index) {
            const scope = scopes[index];
            if (scope === undefined) continue;
            const uri = MutableHashMap.get(scope, prefix);
            if (O.isSome(uri)) return uri.value;
          }
          return "";
        };
        const popNamespaceScope = () => {
          --depth;
          scopes.pop();
        };
        const resolveElementName = (name: string) =>
          O.match(Str.indexOf(":")(name), {
            onNone: () => ["", name] as const,
            onSome: (separator) => [Str.slice(0, separator)(name), Str.slice(separator + 1)(name)] as const,
          });
        const isRelationshipElement = (name: string) => {
          const [prefix, local] = resolveElementName(name);
          return (
            local === "Relationship" &&
            namespaceUri(prefix) === "http://schemas.openxmlformats.org/package/2006/relationships"
          );
        };
        const rememberFirstTarget = (type: string, target: string) => {
          if (!A.contains(relationshipTypes, type) || targets[type] !== undefined) return;
          const resolved = joinPathLikeMammoth(name, target);
          if (MutableHashSet.has(names, resolved)) targets = R.set(targets, type, resolved);
        };
        const parser = new SaxesParser({ xmlns: false });
        parser.on("doctype", exceeded);
        parser.on("opentag", (tag) => {
          chargeNode();
          if (++depth > DOCX_MAX_XML_DEPTH) exceeded();
          pushNamespaceScope(tag.attributes);
          if (!isRelationshipElement(tag.name)) return;
          const type = tag.attributes.Type;
          const target = tag.attributes.Target;
          if (type === undefined || target === undefined || depth !== 2) return;
          rememberFirstTarget(type, target);
        });
        parser.on("closetag", popNamespaceScope);
        parser.on("attribute", chargeNode);
        parser.on("text", chargeNode);
        parser.on("cdata", chargeNode);
        parser.on("comment", chargeNode);
        parser.on("processinginstruction", chargeNode);
        parser.write(text).close();
        relationships = R.set(relationships, name, targets);
        return targets;
      };
      const selectPart = (name: string, type: string, fallback: string) =>
        O.getOrElse(
          O.fromUndefinedOr(
            readPart(name)[`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}`]
          ),
          () => fallback
        );
      const relsName = (name: string) => Str.replace(/(^|\/)([^/]*)$/, "$1_rels/$2.rels")(name);
      readPart("[Content_Types].xml");
      const main = selectPart("_rels/.rels", "officeDocument", "word/document.xml");
      const mainRels = relsName(main);
      for (const type of ["comments", "endnotes", "footnotes", "numbering", "styles"]) {
        const part = selectPart(mainRels, type, `word/${type}.xml`);
        if (type === "comments" || type === "endnotes" || type === "footnotes") readPart(relsName(part));
        readPart(part);
      }
      readPart(main);
      return zipSync(files, { level: 0 });
    },
    catch: (cause) => (S.is(DocTextError)(cause) ? cause : DocTextError.fromReason("extraction")),
  })
);

const MAX_BYTES = 8 * 1024 * 1024;

const legacyOutcome = (bytes: Uint8Array, maxMaterializedBytes: number | undefined) =>
  (maxMaterializedBytes !== undefined && bytes.byteLength > maxMaterializedBytes
    ? Effect.fail(DocTextError.fromReason("input-limit"))
    : legacyBoundedDocx(bytes, Math.min(maxMaterializedBytes ?? MAX_BYTES, MAX_BYTES))
  ).pipe(
    Effect.flatMap((archive) =>
      Effect.tryPromise({
        try: () => mammoth.extractRawText({ buffer: Buffer.from(archive) }),
        catch: () => DocTextError.fromReason("extraction"),
      })
    ),
    Effect.match({
      onFailure: (error) => (error.reason === "input-limit" ? "output-limit-exceeded" : "file-extraction-failed"),
      onSuccess: (result) => ({ text: result.value, warnings: A.map(result.messages, (message) => message.message) }),
    })
  );

const fixtureOperation = Effect.fn("DocTextDifferential.operation")(function* (
  bytes: Uint8Array,
  maxMaterializedBytes: number | undefined
) {
  const relativePath = yield* S.decodeEffect(PosixPath)("fixture.docx");
  const digest = "3a6eb0790f39ac87c94f3856b2dd2c5d110e6811602261a9a923d3bb23adc8b7";
  return ExtractFileOperation.make({
    format: "docx",
    ...(maxMaterializedBytes === undefined ? {} : { maxMaterializedBytes }),
    operationId: yield* S.decodeEffect(OperationId)(`operation:${digest}`),
    operationKind: "extract",
    preference: { engine: "tika" },
    source: SourceArtifact.make({
      bytes,
      digest: yield* S.decodeEffect(ContentDigest)(`sha256:${digest}`),
      extension: "docx",
      id: yield* S.decodeEffect(ArtifactId)(`artifact:${digest}`),
      locator: ArtifactLocator.make({ kind: "synthetic", value: relativePath }),
      name: "fixture.docx",
      relativePath,
      sizeBytes: S.Natural.make(bytes.byteLength),
    }),
  });
});

const currentOutcome = (bytes: Uint8Array, maxMaterializedBytes: number | undefined) =>
  fixtureOperation(bytes, maxMaterializedBytes).pipe(
    Effect.flatMap(DocTextFileProcessingEngine.extract),
    Effect.match({
      onFailure: (error) => ("reason" in error ? error.reason : "file-extraction-failed"),
      onSuccess: (result) => ({ text: result.text, warnings: result.warnings }),
    })
  );

const documentXml = (text: string) =>
  `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;

const packedDocx = (text: string) =>
  Effect.promise(() =>
    Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun(text)] })] }] }))
  ).pipe(Effect.map((buffer) => unzipSync(new Uint8Array(buffer))));

const understated = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 4 <= bytes.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const next =
      offset +
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true) +
      view.getUint32(offset + 18, true);
    view.setUint32(offset + 22, 1, true);
    offset = next;
  }
  return bytes;
};

const streamedDocument = (xml: string) => {
  const chunks: Array<Uint8Array> = [];
  const archive = new Zip((_error, data) => {
    chunks.push(data);
  });
  const part = new ZipDeflate("word/document.xml");
  archive.add(part);
  part.push(strToU8(xml), true);
  archive.end();
  return new Uint8Array(Buffer.concat(chunks));
};

describe("boundedDocx against the fflate and saxes implementation", () => {
  it.effect("agrees on a Word document, a media-first document and edge archives", () =>
    Effect.gen(function* () {
      const word = yield* packedDocx("differential paragraph");
      const mediaFirst = { "word/media/image1.bin": new Uint8Array(MAX_BYTES - 1_024).fill(7), ...word };
      const cases: ReadonlyArray<readonly [string, Uint8Array, number | undefined]> = [
        ["word document", zipSync(word), MAX_BYTES],
        ["stored word document", zipSync(word, { level: 0 }), MAX_BYTES],
        ["stored media that fills the retention budget", zipSync(mediaFirst, { level: 0 }), undefined],
        ["deflated media that fills the retention budget", zipSync(mediaFirst), undefined],
        ["minimal document", zipSync({ "word/document.xml": strToU8(documentXml("safe")) }), MAX_BYTES],
        [
          "expanded bytes",
          zipSync({ "word/document.xml": strToU8(documentXml(Str.repeat(9 * 1024 * 1024)("a"))) }),
          MAX_BYTES,
        ],
        ["caller budget", zipSync({ "word/document.xml": strToU8(documentXml(Str.repeat(16_384)("a"))) }), 4_096],
        ["XML nodes", zipSync({ "word/document.xml": strToU8(`<p>${Str.repeat(1_000_001)("<p/>")}</p>`) }), MAX_BYTES],
        [
          "XML depth",
          zipSync({ "word/document.xml": strToU8(`${Str.repeat(129)("<p>")}${Str.repeat(129)("</p>")}`) }),
          MAX_BYTES,
        ],
        [
          "XML depth at the cap",
          zipSync({ "word/document.xml": strToU8(`${Str.repeat(128)("<p>")}${Str.repeat(128)("</p>")}`) }),
          MAX_BYTES,
        ],
        ["DTD", zipSync({ "word/document.xml": strToU8('<!DOCTYPE d [<!ENTITY x "y">]><d>&x;</d>') }), MAX_BYTES],
        ["malformed XML", zipSync({ "word/document.xml": strToU8("<w:document><w:body></w:document>") }), MAX_BYTES],
        ["unbound prefix", zipSync({ "word/document.xml": strToU8("<x:document><x:body/></x:document>") }), MAX_BYTES],
        ["UTF-8 BOM", zipSync({ "word/document.xml": strToU8(`\uFEFF${documentXml("bom")}`) }), MAX_BYTES],
        ["unsafe name", zipSync({ "word/../document.xml": strToU8(documentXml("x")) }), MAX_BYTES],
        [
          "entry count",
          zipSync(R.fromEntries(A.makeBy(513, (index) => [`part-${index}`, new Uint8Array(0)] as const))),
          MAX_BYTES,
        ],
        ["no entries", new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Uint8Array(18)]), MAX_BYTES],
        [
          "understated sizes",
          understated(zipSync({ "word/document.xml": strToU8(`<p>${Str.repeat(9 * 1024 * 1024)("a")}</p>`) })),
          MAX_BYTES,
        ],
        ["data descriptor", streamedDocument(documentXml("streamed")), MAX_BYTES],
        ["data descriptor past the budget", streamedDocument(`<p>${Str.repeat(9 * 1024 * 1024)("a")}</p>`), MAX_BYTES],
        [
          "extensionless main target",
          zipSync({
            "_rels/.rels": strToU8(
              '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="m" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/main"/></Relationships>'
            ),
            "word/main": strToU8(documentXml("extensionless")),
          }),
          MAX_BYTES,
        ],
      ];
      for (const [name, bytes, maxBytes] of cases) {
        const legacy = yield* legacyOutcome(new Uint8Array(bytes), maxBytes);
        const current = yield* currentOutcome(new Uint8Array(bytes), maxBytes);
        expect({ name, outcome: current }).toEqual({ name, outcome: legacy });
      }
    })
  );
});
