/**
 * JS-native PDF and DOCX text extraction engine.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { ExtractionResult } from "@beep/file-processing/Extraction";
import { DetectionResult, FileProcessingOperationError } from "@beep/file-processing/Operation";
import { classifyFormatFromExtension, FileProcessingEngineDescriptor } from "@beep/file-processing/Strategy";
import * as A from "@beep/utils/Array";
import * as O from "@beep/utils/Option";
import * as Bytes from "effect/Bytes";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as Zip from "effect/encoding/Zip";
import { flow } from "effect/Function";
import * as Match from "effect/Match";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as R from "effect/Record";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { makeDocTextError } from "./DocText.errors.ts";
import type {
  DetectFileOperation,
  ExportArchiveOperation,
  ExtractFileOperation,
} from "@beep/file-processing/Operation";
import type { FileProcessingEngineShape } from "@beep/file-processing/Service";
import type { DocTextError } from "./DocText.errors.ts";

/**
 * Version of the canonical text emitted by the JS-native document extractor.
 *
 * **Details**
 *
 * Increment this value when PDF or DOCX extraction semantics change in a way
 * that can alter the canonical text or its UTF-16 offsets.
 *
 * **Example** (Log engine version constant)
 *
 * ```ts
 * import { DOC_TEXT_ENGINE_VERSION } from "@beep/doc-text"
 *
 * console.log(DOC_TEXT_ENGINE_VERSION) // "1"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DOC_TEXT_ENGINE_VERSION = "1";

/**
 * JS-native document text file-processing engine descriptor.
 *
 * **Details**
 *
 * The capability contract currently groups text engines under the `tika`
 * engine family; the concrete `doc-text-js` name distinguishes this runtime.
 *
 * **Example** (Log supported formats list)
 *
 * ```ts
 * import { DocTextFileProcessingEngineDescriptor } from "@beep/doc-text"
 *
 * console.log(DocTextFileProcessingEngineDescriptor.supportedFormats) // ["pdf-text-layer", "docx"]
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const DocTextFileProcessingEngineDescriptor = FileProcessingEngineDescriptor.make({
  capabilities: ["detect", "extract-text"],
  engine: "tika",
  name: "doc-text-js",
  supportedFormats: ["pdf-text-layer", "docx"],
  version: DOC_TEXT_ENGINE_VERSION,
});

const operationFailure = (operation: ExtractFileOperation, error: DocTextError): FileProcessingOperationError =>
  Match.value(error.reason).pipe(
    Match.when("empty-text-layer", () =>
      FileProcessingOperationError.fromReason("file-extraction-failed", {
        artifactId: operation.source.id,
        details: { outcome: "empty-text-layer", ocr: "disabled" },
        engine: DocTextFileProcessingEngineDescriptor.name,
        format: operation.format,
        message: "The PDF has no extractable text layer and OCR is disabled.",
        operationId: operation.operationId,
      })
    ),
    Match.when("source-bytes-unavailable", () =>
      FileProcessingOperationError.fromReason("file-extraction-failed", {
        artifactId: operation.source.id,
        engine: DocTextFileProcessingEngineDescriptor.name,
        format: operation.format,
        message: "Document extraction requires in-memory source bytes.",
        operationId: operation.operationId,
      })
    ),
    Match.when("input-limit", () =>
      FileProcessingOperationError.fromReason("output-limit-exceeded", {
        artifactId: operation.source.id,
        engine: DocTextFileProcessingEngineDescriptor.name,
        format: operation.format,
        message: "Document source or expanded contents exceed the extraction resource limits.",
        operationId: operation.operationId,
      })
    ),
    Match.orElse(() =>
      FileProcessingOperationError.fromReason("file-extraction-failed", {
        artifactId: operation.source.id,
        engine: DocTextFileProcessingEngineDescriptor.name,
        format: operation.format,
        message: "Document text extraction failed inside the driver boundary.",
        operationId: operation.operationId,
      })
    )
  );

const sourceBytes = (operation: ExtractFileOperation): Effect.Effect<Uint8Array, DocTextError> =>
  O.fromUndefinedOr(operation.source.bytes).pipe(
    O.match({
      onNone: () => Effect.fail(makeDocTextError("source-bytes-unavailable")),
      onSome: (bytes) =>
        O.fromUndefinedOr(operation.maxMaterializedBytes).pipe(O.exists((limit) => bytes.byteLength > limit))
          ? Effect.fail(makeDocTextError("input-limit"))
          : Effect.succeed(bytes),
    })
  );

const extractPdf = Effect.fn("DocTextFileProcessingEngine.extractPdf")(function* (
  operation: ExtractFileOperation
): Effect.fn.Return<ExtractionResult, DocTextError> {
  const bytes = yield* sourceBytes(operation);
  const bytesForPdfjsToDetach = new Uint8Array(bytes);
  const result = yield* Effect.tryPromise({
    try: () =>
      getDocumentProxy(bytesForPdfjsToDetach, { verbosity: 0 }).then((proxy) =>
        extractText(proxy, { mergePages: true })
      ),
    catch: () => makeDocTextError("extraction"),
  });

  if (Str.isEmpty(Str.trim(result.text))) {
    return yield* makeDocTextError("empty-text-layer");
  }

  return ExtractionResult.make({
    engine: DocTextFileProcessingEngineDescriptor.name,
    engineVersion: DOC_TEXT_ENGINE_VERSION,
    format: operation.format,
    metadata: { "pdf.totalPages": `${result.totalPages}` },
    operationId: operation.operationId,
    sourceArtifactId: operation.source.id,
    text: result.text,
    warnings: [],
  });
});

const DOCX_MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const DOCX_MAX_EXPANDED_BYTES = 8 * 1024 * 1024;
const DOCX_MAX_ARCHIVE_INFLATED_BYTES = 256 * 1024 * 1024;
const DOCX_MAX_ENTRIES = 512;
const DOCX_MAX_XML_NODES = 1_000_000;
const DOCX_MAX_XML_DEPTH = 128;
const DOCX_XML_BYTES_PER_NODE = 8;
const RELATIONSHIPS_NAMESPACE = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_RELATIONSHIP_PREFIX = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";

const inputLimit = () => makeDocTextError("input-limit");
const extractionFailure = () => makeDocTextError("extraction");

const isUnsafeEntryName = (name: string) =>
  Str.startsWith("/")(name) ||
  Str.includes("\\")(name) ||
  Str.includes("//")(name) ||
  A.some(Str.split("/")(name), (part) => part === "." || part === "..");

const zipFailure = (error: Zip.ZipError) => (error.kind === "SizeMismatch" ? inputLimit() : extractionFailure());

const docxEntries = (bytes: Uint8Array) =>
  Stream.make(bytes).pipe(Stream.pipeThroughChannel(Zip.decode()), Stream.mapError(zipFailure));

const xmlFailure = (error: Xml.XmlError) =>
  error.kind === "Limit" || error.kind === "Unsupported" ? inputLimit() : extractionFailure();

interface DocxScan {
  readonly inflated: number;
  readonly names: MutableHashSet.MutableHashSet<string>;
  readonly retained: MutableHashMap.MutableHashMap<string, Uint8Array>;
}

const isRetainablePart = (name: string) => Str.endsWith(".xml")(name) || Str.endsWith(".rels")(name);

const scanDocx = Effect.fnUntraced(function* (bytes: Uint8Array, maxBytes: number) {
  const names = MutableHashSet.empty<string>();
  const retained = MutableHashMap.empty<string, Uint8Array>();
  let entries = 0;
  let inflated = 0;
  let retainedBytes = 0;
  yield* docxEntries(bytes).pipe(
    Stream.runForEach(
      Effect.fnUntraced(function* (entry: Zip.Entry<Zip.ZipError>) {
        const name = entry.header.path;
        if (++entries > DOCX_MAX_ENTRIES) return yield* inputLimit();
        if (MutableHashSet.has(names, name) || isUnsafeEntryName(name)) return yield* extractionFailure();
        MutableHashSet.add(names, name);
        let chunks: Array<Uint8Array> = [];
        let size = 0;
        let keep = isRetainablePart(name);
        yield* entry.body.pipe(
          Stream.mapError(zipFailure),
          Stream.runForEachArray((received) => {
            for (const chunk of received) {
              inflated += chunk.byteLength;
              if (inflated > DOCX_MAX_ARCHIVE_INFLATED_BYTES) return Effect.fail(inputLimit());
              size += chunk.byteLength;
              if (keep && retainedBytes + size <= maxBytes) chunks.push(chunk);
              else {
                keep = false;
                chunks = [];
              }
            }
            return Effect.void;
          })
        );
        if (!keep) return;
        retainedBytes += size;
        MutableHashMap.set(retained, name, Bytes.concat(chunks));
      })
    )
  );
  if (entries === 0) return yield* extractionFailure();
  return { names, retained, inflated } satisfies DocxScan;
});

const rereadEntry = (
  bytes: Uint8Array,
  name: string,
  chargeInflated: (chunk: Uint8Array) => Effect.Effect<void, DocTextError>,
  chargeBody: (chunk: Uint8Array) => Effect.Effect<void, DocTextError>
) =>
  docxEntries(bytes).pipe(
    Stream.mapEffect((entry) => {
      const body = entry.body.pipe(Stream.mapError(zipFailure), Stream.tap(chargeInflated));
      return entry.header.path === name
        ? body.pipe(Stream.tap(chargeBody), Stream.runCollect, Effect.map(flow(Bytes.concat, O.some)))
        : Effect.as(Stream.runDrain(body), O.none<Uint8Array>());
    }),
    Stream.filter(O.isSome),
    Stream.runHead,
    Effect.flatMap(flow(O.flatten, Effect.fromOption(extractionFailure)))
  );

const repackDocx = (files: ReadonlyArray<readonly [string, Uint8Array]>) =>
  Stream.fromIterable(A.map(files, ([name, content]) => Zip.file(name, content, { method: "Store" }))).pipe(
    Stream.pipeThroughChannel(Zip.encode()),
    Stream.runCollect,
    Effect.mapBoth({ onFailure: extractionFailure, onSuccess: Bytes.concat })
  );

// decision: docx-validated-repack
const boundedDocx = Effect.fn("DocTextFileProcessingEngine.boundDocx")(function* (
  bytes: Uint8Array,
  maxBytes: number
): Effect.fn.Return<Uint8Array, DocTextError> {
  if (bytes.byteLength > DOCX_MAX_SOURCE_BYTES) return yield* inputLimit();
  const { names, retained, inflated } = yield* scanDocx(bytes, maxBytes);
  let archiveInflated = inflated;
  const chargeInflated = (chunk: Uint8Array) => {
    archiveInflated += chunk.byteLength;
    return archiveInflated > DOCX_MAX_ARCHIVE_INFLATED_BYTES ? Effect.fail(inputLimit()) : Effect.void;
  };
  let total = 0;
  let nodes = 0;
  const maxNodes = Math.max(1, Math.min(DOCX_MAX_XML_NODES, Math.floor(maxBytes / DOCX_XML_BYTES_PER_NODE)));
  const files: Array<readonly [string, Uint8Array]> = [];
  const relationships = MutableHashMap.empty<string, Readonly<Record<string, string>>>();
  const chargeBytes = (byteLength: number) => {
    total += byteLength;
    return total > maxBytes ? Effect.fail(inputLimit()) : Effect.void;
  };
  const joinPathLikeMammoth = (name: string, target: string) => {
    const base = Str.replace(/(?:^|\/)_rels\/[^/]*$/, "")(name);
    return Str.startsWith("/")(target) ? Str.slice(1)(target) : Str.isEmpty(base) ? target : `${base}/${target}`;
  };
  const relationshipTypes = A.map(
    ["officeDocument", "comments", "endnotes", "footnotes", "numbering", "styles"],
    (part) => `${OFFICE_RELATIONSHIP_PREFIX}${part}`
  );
  const partBytes = (name: string) =>
    O.match(MutableHashMap.get(retained, name), {
      onNone: () => rereadEntry(bytes, name, chargeInflated, (chunk) => chargeBytes(chunk.byteLength)),
      onSome: (content) => Effect.as(chargeBytes(content.byteLength), content),
    });
  const relationshipTargets = Effect.fnUntraced(function* (name: string, text: string) {
    let targets = R.empty<string, string>();
    let depth = 0;
    const scopes: Array<MutableHashMap.MutableHashMap<string, string>> = [];
    const namespaceUri = (prefix: string) => {
      for (let index = scopes.length - 1; index >= 0; --index) {
        const scope = scopes[index];
        if (scope === undefined) continue;
        const uri = MutableHashMap.get(scope, prefix);
        if (O.isSome(uri)) return uri.value;
      }
      return "";
    };
    const isRelationshipElement = (elementName: string) => {
      const [prefix, local] = O.match(Str.indexOf(":")(elementName), {
        onNone: () => ["", elementName] as const,
        onSome: (separator) => [Str.slice(0, separator)(elementName), Str.slice(separator + 1)(elementName)] as const,
      });
      return local === "Relationship" && namespaceUri(prefix) === RELATIONSHIPS_NAMESPACE;
    };
    const rememberFirstTarget = (type: string, target: string) => {
      if (!A.contains(relationshipTypes, type) || targets[type] !== undefined) return;
      const resolved = joinPathLikeMammoth(name, target);
      if (MutableHashSet.has(names, resolved)) targets = R.set(targets, type, resolved);
    };
    const namespaceScope = (attributes: Readonly<Record<string, string>>) => {
      const scope = MutableHashMap.empty<string, string>();
      for (const [attribute, uri] of R.toEntries(attributes)) {
        if (attribute === "xmlns") MutableHashMap.set(scope, "", uri);
        else if (Str.startsWith("xmlns:")(attribute)) MutableHashMap.set(scope, Str.slice(6)(attribute), uri);
      }
      return scope;
    };
    const openElement = (event: Xml.StartElement): boolean => {
      if (++depth > DOCX_MAX_XML_DEPTH) return false;
      scopes.push(namespaceScope(event.attributes));
      const type = event.attributes.Type;
      const target = event.attributes.Target;
      if (depth === 2 && type !== undefined && target !== undefined && isRelationshipElement(event.name)) {
        rememberFirstTarget(type, target);
      }
      return true;
    };
    const closeElement = (): boolean => {
      --depth;
      scopes.pop();
      return true;
    };
    const chargeNodes = (count: number): boolean => {
      nodes += count;
      return nodes <= maxNodes;
    };
    const withinLimits = (event: Xml.Event): boolean =>
      Match.valueTags(event, {
        Doctype: () => false,
        Declaration: () => true,
        EndElement: closeElement,
        StartElement: (start) => chargeNodes(1 + R.size(start.attributes)) && openElement(start),
        Text: () => chargeNodes(1),
        Comment: () => chargeNodes(1),
        ProcessingInstruction: () => chargeNodes(1),
      });
    const visit = (events: ReadonlyArray<Xml.Event>): Effect.Effect<void, DocTextError> =>
      A.every(events, withinLimits) ? Effect.void : Effect.fail(inputLimit());
    yield* Stream.make(text).pipe(
      Stream.pipeThroughChannel(Xml.decodeString()),
      Stream.mapError(xmlFailure),
      Stream.runForEachArray(visit)
    );
    return targets;
  });
  const readPart = Effect.fnUntraced(function* (name: string) {
    const cached = MutableHashMap.get(relationships, name);
    if (O.isSome(cached)) return cached.value;
    if (!MutableHashSet.has(names, name)) return R.empty<string, string>();
    const content = yield* partBytes(name);
    files.push([name, content]);
    const text = yield* Effect.try({
      try: () => Str.replace(/^\uFEFF+/, "")(new TextDecoder("utf-8", { fatal: true }).decode(content)),
      catch: extractionFailure,
    });
    const targets = yield* relationshipTargets(name, text);
    MutableHashMap.set(relationships, name, targets);
    return targets;
  });
  const selectPart = (name: string, type: string, fallback: string) =>
    Effect.map(readPart(name), (targets) =>
      O.getOrElse(O.fromUndefinedOr(targets[`${OFFICE_RELATIONSHIP_PREFIX}${type}`]), () => fallback)
    );
  const relsName = (name: string) => Str.replace(/(^|\/)([^/]*)$/, "$1_rels/$2.rels")(name);
  yield* readPart("[Content_Types].xml");
  const main = yield* selectPart("_rels/.rels", "officeDocument", "word/document.xml");
  const mainRels = relsName(main);
  for (const type of ["comments", "endnotes", "footnotes", "numbering", "styles"]) {
    const part = yield* selectPart(mainRels, type, `word/${type}.xml`);
    if (type === "comments" || type === "endnotes" || type === "footnotes") yield* readPart(relsName(part));
    yield* readPart(part);
  }
  yield* readPart(main);
  return yield* repackDocx(files);
});

const extractDocx = Effect.fn("DocTextFileProcessingEngine.extractDocx")(function* (
  operation: ExtractFileOperation
): Effect.fn.Return<ExtractionResult, DocTextError> {
  const bytes = yield* sourceBytes(operation);
  const archive = yield* boundedDocx(
    bytes,
    Math.min(operation.maxMaterializedBytes ?? DOCX_MAX_EXPANDED_BYTES, DOCX_MAX_EXPANDED_BYTES)
  );
  const result = yield* Effect.tryPromise({
    try: () => mammoth.extractRawText({ buffer: Buffer.from(archive) }),
    catch: () => makeDocTextError("extraction"),
  });

  return ExtractionResult.make({
    engine: DocTextFileProcessingEngineDescriptor.name,
    engineVersion: DOC_TEXT_ENGINE_VERSION,
    format: operation.format,
    metadata: {},
    operationId: operation.operationId,
    sourceArtifactId: operation.source.id,
    text: result.value,
    warnings: A.map(result.messages, (message) => message.message),
  });
});

/**
 * Create the JS-native PDF and DOCX text extraction engine.
 *
 * **Example** (Create engine and log name)
 *
 * ```ts
 * import { makeDocTextFileProcessingEngine } from "@beep/doc-text"
 *
 * const engine = makeDocTextFileProcessingEngine()
 * console.log(engine.descriptor.name) // "doc-text-js"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makeDocTextFileProcessingEngine = (): FileProcessingEngineShape => ({
  descriptor: DocTextFileProcessingEngineDescriptor,
  detect: Effect.fn("DocTextFileProcessingEngine.detect")(function* (operation: DetectFileOperation) {
    const format = classifyFormatFromExtension(operation.source.extension);

    return DetectionResult.make({
      confidence: DocTextFileProcessingEngineDescriptor.supportsFormat(format) ? 1 : 0,
      engine: DocTextFileProcessingEngineDescriptor.name,
      format,
      operationId: operation.operationId,
      sourceArtifactId: operation.source.id,
      ...O.getSomesStruct({
        mediaType: O.fromUndefinedOr(operation.source.mediaType),
      }),
    });
  }),
  exportArchive: Effect.fn("DocTextFileProcessingEngine.exportArchive")(function* (operation: ExportArchiveOperation) {
    return yield* FileProcessingOperationError.fromReason("unsupported-file-format", {
      artifactId: operation.source.id,
      engine: DocTextFileProcessingEngineDescriptor.name,
      format: operation.format,
      message: "The document text driver does not export archive children.",
      operationId: operation.operationId,
    });
  }),
  extract: Effect.fn("DocTextFileProcessingEngine.extract")(function* (operation: ExtractFileOperation) {
    return yield* Match.value(operation.format).pipe(
      Match.when("pdf-text-layer", () =>
        extractPdf(operation).pipe(Effect.mapError((error) => operationFailure(operation, error)))
      ),
      Match.when("docx", () =>
        extractDocx(operation).pipe(Effect.mapError((error) => operationFailure(operation, error)))
      ),
      Match.orElse(() =>
        Effect.fail(
          FileProcessingOperationError.fromReason("unsupported-file-format", {
            artifactId: operation.source.id,
            engine: DocTextFileProcessingEngineDescriptor.name,
            format: operation.format,
            message: `The document text driver does not support ${operation.format}.`,
            operationId: operation.operationId,
          })
        )
      )
    );
  }),
});

/**
 * JS-native PDF and DOCX text extraction engine value.
 *
 * **Example** (Check DOCX format support)
 *
 * ```ts
 * import { DocTextFileProcessingEngine } from "@beep/doc-text"
 *
 * console.log(DocTextFileProcessingEngine.descriptor.supportsFormat("docx")) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const DocTextFileProcessingEngine: FileProcessingEngineShape = makeDocTextFileProcessingEngine();
