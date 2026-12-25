import {
  CorpusProvenanceRecord,
  CorpusSalvageOptions,
  CorpusSalvageSourceSpec,
  decodeCorpusProvenanceRecordJson,
  encodeCorpusProvenanceRecordJson,
} from "@beep/corpus-restore";
import {
  archiveMoveCorpus,
  CorpusArchiveMoveManifestRecord,
  CorpusArchiveMoveOptions,
  CorpusCatalogOptions,
  CorpusCommandServiceLive,
  CorpusExtractOcrCounts,
  CorpusExtractOptions,
  CorpusOrganizeOptions,
  CorpusOrganizeRecord,
  CorpusPageReadingRecordJson,
  catalogCorpus,
  extractCorpus,
  organizeCorpus,
  salvageCorpus,
  verifySalvage,
} from "@beep/repo-cli/commands/Corpus";
import { Sha256Hex } from "@beep/schema";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, identity, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import sharp from "sharp";

const unknownJson = S.fromJsonString(S.Unknown);

const CorpusOrganizeRecordJson = S.fromJsonString(CorpusOrganizeRecord);
const decodeOrganizeRecordJson = S.decodeUnknownEffect(CorpusOrganizeRecordJson);

const testLayer = Layer.mergeAll(
  CorpusCommandServiceLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)
);

const schemaRoundTripLaw = <Schema extends S.Codec<unknown>>(schema: Schema) => {
  const encode = S.encodeResult(schema);
  const decode = S.decodeUnknownResult(schema);
  const equivalent = S.toEquivalence(schema);
  return ([value]: readonly [Schema["Type"]], ctx: import("vitest").TestContext) =>
    Effect.sync(() => {
      ctx.expect.assertions(fcRuns(10).runs);
      const encoded = Result.getOrThrow(encode(value));
      const decoded = Result.getOrThrow(decode(encoded));
      ctx.expect(equivalent(decoded, value)).toBe(true);
    });
};
const archiveMoveRoundTrip = schemaRoundTripLaw(CorpusArchiveMoveManifestRecord);

it.layer(testLayer, { timeout: "30 seconds" })("corpus evidence schemas", (it) => {
  it.effect.prop(
    "round-trips schema-derived archive move manifest",
    [Arbitrary.schema(CorpusArchiveMoveManifestRecord)],
    archiveMoveRoundTrip,
    { arbitrary: fcRuns(10) }
  );
});

const filetime2020 = 132_223_104_000_000_000n;

const setUint64 = (view: DataView, offset: number, value: bigint): void => {
  view.setBigUint64(offset, value, true);
};

const writeUtf16 = (view: DataView, offset: number, text: string): void => {
  A.forEach(Array.from(text), (char, index) => {
    view.setUint16(offset + index * 2, O.getOrElse(Str.charCodeAt(0)(char), constant(Number.NaN)), true);
  });
};

const makeMetadataV2 = (originalPath: string, sizeBytes: bigint, filetime: bigint): Uint8Array => {
  const bytes = new Uint8Array(28 + (originalPath.length + 1) * 2);
  const view = new DataView(bytes.buffer);
  setUint64(view, 0, 2n);
  setUint64(view, 8, sizeBytes);
  setUint64(view, 16, filetime);
  view.setUint32(24, originalPath.length + 1, true);
  writeUtf16(view, 28, originalPath);
  return bytes;
};

it.layer(testLayer, { timeout: "30 seconds" })("corpus catalog", (it) => {
  it.effect(
    "builds the catalog, duplicate report, and restoration manifest from a synthetic corpus",
    Effect.fnUntraced(function* () {
      const digestA = Str.repeat(64)("a");
      const digestB = Str.repeat(64)("b");
      const digestMeta = Str.repeat(64)("c");
      const digestContent = Str.repeat(64)("d");
      const digestLoose = Str.repeat(64)("e");

      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-catalog-test-" });
      const rawDir = path.join(corpusRoot, "raw");
      const sourceADir = path.join(rawDir, "source-a");
      yield* fs.makeDirectory(sourceADir, { recursive: true });

      const metadataDest = path.join(sourceADir, "$IAB12CD.docx");
      yield* fs.writeFile(metadataDest, makeMetadataV2("H:\\Clients\\Acme\\Spec v3.docx", 1_024n, filetime2020));

      const record = (
        sourceLabel: string,
        relativePath: string,
        sha256: string,
        sizeBytes: number,
        destPath: string
      ): string =>
        Result.getOrThrowWith(
          S.encodeUnknownResult(unknownJson)({
            destPath,
            mtimeEpoch: 1_700_000_000,
            mtimeIso: "2023-11-14T22:13:20Z",
            originPath: `/origin/${sourceLabel}/${relativePath}`,
            relativePath,
            salvagedAt: "2026-06-11T15:00:00Z",
            sha256,
            sizeBytes,
            sourceLabel,
          }),
          identity
        );

      const manifestLines = [
        record("source-a", "docs/a.txt", digestA, 100, path.join(sourceADir, "docs/a.txt")),
        record("source-a", "docs/b.txt", digestB, 200, path.join(sourceADir, "docs/b.txt")),
        record("source-b", "copy/a.txt", digestA, 100, path.join(rawDir, "source-b/copy/a.txt")),
        record("source-a", "$IAB12CD.docx", digestMeta, 146, metadataDest),
        record("source-a", "$RAB12CD.docx", digestContent, 1_024, path.join(sourceADir, "$RAB12CD.docx")),
        record("source-a", "$RZZ99XX.pdf", digestLoose, 5_000, path.join(sourceADir, "$RZZ99XX.pdf")),
      ];
      yield* fs.writeFileString(path.join(rawDir, "provenance.jsonl"), `${A.join(manifestLines, "\n")}\n`);

      const summary = yield* catalogCorpus(CorpusCatalogOptions.make({ corpusRoot }));

      const restorationText = yield* fs.readFileString(path.join(corpusRoot, "catalog", "restoration-manifest.jsonl"));
      const duplicateText = yield* fs.readFileString(
        path.join(corpusRoot, "catalog", "reports", "duplicate-sets.json")
      );
      const summaryText = yield* fs.readFileString(path.join(corpusRoot, "catalog", "reports", "catalog-summary.json"));
      const databaseExists = yield* fs.exists(path.join(corpusRoot, "catalog", "corpus.duckdb"));

      expect(summary.sourceFiles).toBe(6);
      expect(summary.totalBytes).toBe(100 + 200 + 100 + 146 + 1_024 + 5_000);
      expect(summary.distinctDigests).toBe(5);
      expect(summary.duplicateSets).toBe(1);
      expect(summary.duplicateFiles).toBe(1);
      expect(summary.redundantBytes).toBe(100);
      expect(summary.matchedRestorations).toBe(1);
      expect(summary.unmatchedMetadataFiles).toBe(0);
      expect(summary.unmatchedContentFiles).toBe(1);

      expect(databaseExists).toBe(true);
      expect(duplicateText).toContain(`sha256:${digestA}`);
      expect(duplicateText).toContain("source-a/docs/a.txt | source-b/copy/a.txt");
      expect(summaryText).toContain('"sourceFiles":6');

      const restorationLines = Str.split("\n")(Str.trim(restorationText));
      expect(restorationLines).toHaveLength(2);
      expect(restorationText).toContain("Spec v3.docx");
      expect(restorationText).toContain("unmatched-content");
    })
  );
});

const stubPffexport = `#!/usr/bin/env bash
target=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "-t" ]; then target="$arg"; fi
  prev="$arg"
done
source="\${@: -1}"
[ -f "$source" ] || exit 2
mkdir -p "$target.export/Top of Personal Folders/Inbox/Message00001/Attachments"
printf 'hello body' > "$target.export/Top of Personal Folders/Inbox/Message00001/Message.txt"
printf 'pdfbytes' > "$target.export/Top of Personal Folders/Inbox/Message00001/Attachments/report.pdf"
exit 0
`;

const stubJava = `#!/usr/bin/env bash
printf '%s' '[{"Content-Type":"text/plain","X-TIKA:content":"\\n  stub text body\\n"}]'
exit 0
`;

// Engine stubs for the resume tests: each invocation appends one line to a call
// log, so a test can prove which sources a run actually sent to an engine. The
// java stub fails any source whose bytes carry the `extract-must-fail` marker
// and hangs on `extract-must-hang`.
const countingPffexportStub = (callLog: string): string =>
  Str.replace("#!/usr/bin/env bash\n", `#!/usr/bin/env bash\nprintf 'pffexport\\n' >> "${callLog}"\n`)(stubPffexport);

const countingJavaStub = (callLog: string): string => `#!/usr/bin/env bash
printf 'java\\n' >> "${callLog}"
for arg in "$@"; do
  if [ -f "$arg" ] && grep -q "extract-must-fail" "$arg"; then exit 3; fi
  if [ -f "$arg" ] && grep -q "extract-must-hang" "$arg"; then exec sleep 20; fi
  if [ -f "$arg" ] && grep -q "extract-long-text" "$arg"; then
    printf '%s' '[{"Content-Type":"application/pdf","X-TIKA:content":"A born-digital page whose text layer is long enough to be a usable first reading."}]'
    exit 0
  fi
done
printf '%s' '[{"Content-Type":"text/plain","X-TIKA:content":"\\n  stub text body\\n"}]'
exit 0
`;

// Stubs for the page OCR tools. A synthetic "PDF" is a text file of
// directives: \`pages=N\` sets the page count and \`pK=<behavior>\` makes page K
// crash, hang, fail to render (\`norender\`), read as Chinese (\`han\`) or read
// faintly. The rendered "PNG" is just the behavior word, which the tesseract
// stub reads back, so each page fails or succeeds on its own.
const pdfinfoStub = `#!/usr/bin/env bash
if [ "$1" = "-v" ]; then exit 0; fi
pages="$(grep -o 'pages=[0-9]*' "$1" | cut -d= -f2)"
[ -n "$pages" ] || exit 1
printf 'Pages:          %s\\n' "$pages"
exit 0
`;

const pdftoppmStub = `#!/usr/bin/env bash
if [ "$1" = "-v" ]; then exit 0; fi
page=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "-f" ]; then page="$arg"; fi
  prev="$arg"
done
root="\${@: -1}"
pdf="\${@: -2:1}"
behavior="$(grep -o "p$page=[a-z]*" "$pdf" | cut -d= -f2)"
if [ "$behavior" = "norender" ]; then exit 1; fi
printf '%s' "\${behavior:-clean}" > "$root.png"
exit 0
`;

const ocrTesseractStub = (callLog: string, languages: ReadonlyArray<string>): string => `#!/usr/bin/env bash
case "$1" in
  --version) printf 'tesseract 5.5.3\\n'; exit 0 ;;
  --list-langs) printf 'List of available languages in "/synthetic/tessdata/" (${languages.length}):\\n${A.join(
    A.map(languages, (language) => `${language}\\n`),
    ""
  )}'; exit 0 ;;
esac
printf 'tesseract %s\\n' "$*" >> "${callLog}"
page="$(cat "$1")"
if [ "$page" = "crash" ]; then exit 134; fi
if [ "$page" = "hang" ]; then exec sleep 20; fi
if [ "$3" = "--psm" ]; then
  if [ "$page" = "han" ]; then printf 'Script: Han\\n'; else printf 'Script: Latin\\n'; fi
  exit 0
fi
confidence=90
if [ "$page" = "faint" ]; then confidence=30; fi
printf 'level\\tpage_num\\tblock_num\\tpar_num\\tline_num\\tword_num\\tleft\\ttop\\twidth\\theight\\tconf\\ttext\\n'
printf '5\\t1\\t1\\t1\\t1\\t1\\t0\\t0\\t9\\t9\\t%s\\tSynthetic\\n' "$confidence"
printf '5\\t1\\t1\\t1\\t1\\t2\\t9\\t0\\t9\\t9\\t%s\\tpage\\n' "$confidence"
exit 0
`;

const writeStub = Effect.fn("CorpusTest.writeStub")(function* (script: string, stubPath: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(stubPath, script);
  yield* fs.chmod(stubPath, 0o755);
});

const alphaDigest = "8ed3f6ad685b959ead7022518e1af76cd816f8e8ec7ccdda1ed4018e8f2223f8";

const sourceSpec = (sourceLabel: string, sourcePath: string): CorpusSalvageSourceSpec =>
  CorpusSalvageSourceSpec.make({ sourceLabel, sourcePath });

const provenanceRecord = (input: {
  readonly copyMode?: "copied" | "provenance-only";
  readonly dedupeOfPath?: string;
  readonly destPath: string;
  readonly originPath: string;
  readonly relativePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly sourceLabel: string;
}): CorpusProvenanceRecord =>
  CorpusProvenanceRecord.make({
    destPath: input.destPath,
    mtimeEpoch: 1_700_000_000,
    mtimeIso: "2023-11-14T22:13:20Z",
    originPath: input.originPath,
    relativePath: input.relativePath,
    salvagedAt: "2026-06-11T15:00:00Z",
    sha256: Sha256Hex.make(input.sha256),
    sizeBytes: S.Natural.make(input.sizeBytes),
    sourceLabel: input.sourceLabel,
    ...(input.copyMode === undefined ? {} : { copyMode: input.copyMode }),
    ...(input.dedupeOfPath === undefined ? {} : { dedupeOfPath: input.dedupeOfPath }),
  });

const encodeProvenanceLine = Effect.fn("CorpusTest.encodeProvenanceLine")(function* (record: CorpusProvenanceRecord) {
  return yield* encodeCorpusProvenanceRecordJson(record);
});

const readProvenanceLines = Effect.fn("CorpusTest.readProvenanceLines")(function* (manifestPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(manifestPath);
  return A.filter(Str.split(text, "\n"), Str.isNonEmpty);
});

const fixtureBytes = (content: string | Uint8Array): Uint8Array =>
  typeof content === "string" ? utf8ToBytes(content) : content;
const contentDigest = (content: string | Uint8Array): string => bytesToHex(sha256(fixtureBytes(content)));

it.layer(testLayer, { timeout: "30 seconds" })("corpus organize", (it) => {
  it.effect("materializes categories, deduplicates content, versions dockets, and protects existing output", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-organize-test-" });
      const rawRoot = path.join(corpusRoot, "raw");
      const catalogRoot = path.join(corpusRoot, "catalog");
      yield* fs.makeDirectory(catalogRoot, { recursive: true });
      const sources = [
        { label: "source-a", name: "one/Response (10109WO02-US1).docx", content: "older response" },
        { label: "source-a", name: "two/Response (10109WO02-US1).docx", content: "newer response" },
        { label: "source-a", name: "mail.pst", content: "mail archive" },
        { label: "source-a", name: "Sent_Emails.export/message.eml", content: "email message" },
        { label: "source-a", name: "$I0CB4M9.docx", content: "recycle metadata" },
        { label: "source-a", name: "notes.txt", content: "client notes" },
        { label: "source-b", name: "misc.txt", content: "unsorted notes" },
        { label: "source-b", name: "duplicate.txt", content: "client notes" },
        { label: "source-b", name: "one/Unique (10110WO02-US1).docx", content: "single docket" },
      ];
      const lines = yield* Effect.forEach(
        sources,
        (source, index) =>
          Effect.gen(function* () {
            const destPath = path.join(rawRoot, source.label, source.name);
            yield* fs.makeDirectory(path.dirname(destPath), { recursive: true });
            yield* fs.writeFileString(destPath, source.content);
            return yield* encodeProvenanceLine(
              CorpusProvenanceRecord.make({
                ...provenanceRecord({
                  destPath,
                  originPath: `/origin/${source.label}/${source.name}`,
                  relativePath: source.name,
                  sha256: contentDigest(source.content),
                  sizeBytes: utf8ToBytes(source.content).byteLength,
                  sourceLabel: source.label,
                }),
                mtimeEpoch: 1_700_000_000 + index,
              })
            );
          }),
        { concurrency: 1 }
      );
      yield* fs.writeFileString(path.join(rawRoot, "provenance.jsonl"), A.join(lines, "\n"));
      yield* fs.writeFileString(path.join(catalogRoot, "restoration-manifest.jsonl"), "");
      const clientMapPath = path.join(corpusRoot, "clients.json");
      yield* fs.writeFileString(clientMapPath, '{"source-a":"  Example/Client  "}');
      const options = CorpusOrganizeOptions.make({ corpusRoot, clientMapPath, overwrite: false });
      const summary = yield* organizeCorpus(options);
      expect(summary).toEqual({
        canonicalArtifacts: 8,
        clientFiles: 1,
        docketFamilies: 2,
        docketFiles: 3,
        duplicatesSkipped: 1,
        emailArchives: 1,
        emailExportFiles: 1,
        restoredNames: 0,
        unsortedFiles: 1,
        versionGroups: 1,
      });
      const readProvenanceLines1 = yield* readProvenanceLines(path.join(catalogRoot, "organize-manifest.jsonl"));
      const records = yield* Effect.forEach(readProvenanceLines1, (line) => decodeOrganizeRecordJson(line), {
        concurrency: 1,
      });
      expect(
        A.map(
          A.filter(records, (row) => row.docket === "10109WO02-US1"),
          (row) => row.versionIndex
        )
      ).toEqual([1, 2]);
      expect(A.filter(records, (row) => !row.materialized)).toHaveLength(2);
      const organizedRoot = path.join(corpusRoot, "organized");
      const readFileString2 = yield* fs.readFileString(path.join(organizedRoot, "clients/Example_Client/notes.txt"));
      expect(readFileString2).toBe("client notes");
      const readFileString3 = yield* fs.readFileString(path.join(organizedRoot, "_unsorted/source-b/misc.txt"));
      expect(readFileString3).toBe("unsorted notes");
      const archiveLink = path.join(organizedRoot, "email-archives/source-a--mail.pst");
      const readLink4 = yield* fs.readLink(archiveLink);
      expect(readLink4).toBe(path.join(rawRoot, "source-a/mail.pst"));
      const refused = yield* organizeCorpus(options).pipe(Effect.flip);
      expect(refused.message).toContain("is not empty; pass --overwrite");
      const readFileString5 = yield* fs.readFileString(archiveLink);
      expect(readFileString5).toBe("mail archive");
      const organizeCorpus6 = yield* organizeCorpus(CorpusOrganizeOptions.make({ ...options, overwrite: true }));
      expect(organizeCorpus6).toEqual(summary);
      const withoutClients = yield* organizeCorpus(CorpusOrganizeOptions.make({ corpusRoot, overwrite: true }));
      expect(withoutClients.clientFiles).toBe(0);
      expect(withoutClients.unsortedFiles).toBe(2);
    })
  );

  it.effect("reports missing and malformed inputs before materializing any artifacts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-organize-input-test-" });
      const options = CorpusOrganizeOptions.make({ corpusRoot, overwrite: false });
      expect((yield* organizeCorpus(options).pipe(Effect.flip)).message).toContain("Failed reading provenance");
      yield* fs.makeDirectory(path.join(corpusRoot, "raw"));
      yield* fs.writeFileString(path.join(corpusRoot, "raw/provenance.jsonl"), "");
      expect((yield* organizeCorpus(options).pipe(Effect.flip)).message).toContain("Failed reading restoration");
      yield* fs.makeDirectory(path.join(corpusRoot, "catalog"));
      yield* fs.writeFileString(path.join(corpusRoot, "catalog/restoration-manifest.jsonl"), "{}");
      expect((yield* organizeCorpus(options).pipe(Effect.flip)).message).toContain(
        "Restoration manifest line failed schema validation"
      );
      yield* fs.writeFileString(path.join(corpusRoot, "catalog/restoration-manifest.jsonl"), "");
      const clientMapPath = path.join(corpusRoot, "clients.json");
      expect(
        (yield* organizeCorpus(CorpusOrganizeOptions.make({ ...options, clientMapPath })).pipe(Effect.flip)).message
      ).toContain("Failed reading client map");
      yield* fs.writeFileString(clientMapPath, '{"source-a":42}');
      expect(
        (yield* organizeCorpus(CorpusOrganizeOptions.make({ ...options, clientMapPath })).pipe(Effect.flip)).message
      ).toContain("Client map failed schema validation");
      const readDirectory7 = yield* fs.readDirectory(path.join(corpusRoot, "organized"));
      expect(readDirectory7).toEqual([]);
    })
  );
});

const summaryCountKeys = [
  "alreadyCompleteCount",
  "extractedCount",
  "failedCount",
  "noEngineFailedCount",
  "skippedCount",
  "sourceCount",
  "succeededCount",
] as const;

const ocrSummaryCountKeys = [
  ...summaryCountKeys,
  "ocrFailedPageCount",
  "ocrPageCount",
  "ocrSourceCount",
  "ocrUncountedSourceCount",
] as const;

// Classic little-endian TIFF with the given number of frames: a header and a
// chain of empty image file directories. Enough for the frame counter; the
// tesseract stub never decodes it.
const syntheticTiff = (frames: number): string => {
  const bytes = new Uint8Array(8 + frames * 6);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x4949, false);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  for (let index = 0; index < frames; index += 1) {
    view.setUint32(8 + index * 6 + 2, index === frames - 1 ? 0 : 8 + (index + 1) * 6, true);
  }
  return new TextDecoder("latin1").decode(bytes);
};

// Synthetic corpus for the extract resume tests: every source is a small file
// under raw/source-a whose manifest digest is the real digest of its content.
// A source with `present: false` is listed in the manifest but missing on
// disk, which aborts a run at that source the way a killed process would.
const operationIdFor = (content: string | Uint8Array): string =>
  `operation:${contentDigest(`corpus-extract:${contentDigest(content)}`)}`;

const makeExtractResumeFixture = Effect.fn("CorpusTest.makeExtractResumeFixture")(function* (
  sources: ReadonlyArray<{ readonly content: string | Uint8Array; readonly name: string; readonly present?: boolean }>,
  ocrLanguages: ReadonlyArray<string> = ["eng", "osd"]
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-extract-resume-test-" });
  const rawDir = path.join(corpusRoot, "raw", "source-a");
  const outDir = path.join(corpusRoot, "staging", "extract");
  const callLog = path.join(corpusRoot, "engine-calls.log");
  const pffexportPath = path.join(corpusRoot, "pffexport-stub");
  const javaPath = path.join(corpusRoot, "java-stub");
  const manifestPath = path.join(corpusRoot, "raw", "provenance.jsonl");
  yield* fs.makeDirectory(rawDir, { recursive: true });
  yield* writeStub(countingPffexportStub(callLog), pffexportPath);
  yield* writeStub(countingJavaStub(callLog), javaPath);
  const pdfinfoPath = path.join(corpusRoot, "pdfinfo-stub");
  const pdftoppmPath = path.join(corpusRoot, "pdftoppm-stub");
  const tesseractPath = path.join(corpusRoot, "tesseract-stub");
  yield* writeStub(pdfinfoStub, pdfinfoPath);
  yield* writeStub(pdftoppmStub, pdftoppmPath);
  yield* writeStub(ocrTesseractStub(callLog, ocrLanguages), tesseractPath);

  yield* Effect.forEach(
    A.filter(sources, (source) => source.present !== false),
    (source) => fs.writeFile(path.join(rawDir, source.name), fixtureBytes(source.content)),
    { concurrency: 1, discard: true }
  );
  const manifestLines = yield* Effect.forEach(
    sources,
    (source) =>
      encodeProvenanceLine(
        provenanceRecord({
          destPath: path.join(rawDir, source.name),
          originPath: `/origin/source-a/${source.name}`,
          relativePath: source.name,
          sha256: contentDigest(source.content),
          sizeBytes: fixtureBytes(source.content).byteLength,
          sourceLabel: "source-a",
        })
      ),
    { concurrency: 1 }
  );
  yield* fs.writeFileString(manifestPath, `${A.join(manifestLines, "\n")}\n`);

  const engineCalls = Effect.fn("CorpusTest.engineCalls")(function* (engine: "java" | "pffexport") {
    const text = yield* fs.readFileString(callLog).pipe(Effect.orElseSucceed(() => ""));
    return A.length(A.filter(Str.split(text, "\n"), (line) => line === engine));
  });

  const readText = (relativePath: string) => fs.readFileString(path.join(outDir, relativePath));
  const pageRows = Effect.fn("CorpusTest.pageRows")(function* (content: string | Uint8Array) {
    const lines = yield* readProvenanceLines(path.join(outDir, "ocr", "pages", `${operationIdFor(content)}.jsonl`));
    return yield* Effect.forEach(lines, CorpusPageReadingRecordJson.decode, { concurrency: 1 });
  });
  const recognitionCalls = Effect.fn("CorpusTest.recognitionCalls")(function* () {
    const text = yield* fs.readFileString(callLog).pipe(Effect.orElseSucceed(() => ""));
    return A.filter(
      Str.split(text, "\n"),
      (line) => pipe(line, Str.startsWith("tesseract ")) && pipe(line, Str.endsWith(" tsv"))
    );
  });

  return {
    engineCalls,
    exists: (relativePath: string) => fs.exists(path.join(outDir, relativePath)),
    lockPath: path.join(corpusRoot, "staging", ".extract.extract.lock"),
    markerPath: (content: string) => path.join(outDir, "outcomes", `${contentDigest(content)}.json`),
    outDir,
    pageRows,
    rawDir,
    readText,
    recognitionCalls,
    installLanguages: (languages: ReadonlyArray<string>) =>
      writeStub(ocrTesseractStub(callLog, languages), tesseractPath),
    run: (
      overrides: {
        readonly exportChildren?: boolean;
        readonly ocr?: boolean;
        readonly ocrPageTimeoutMillis?: number;
        readonly overwrite?: boolean;
        readonly pdfinfoPath?: string;
        readonly tesseractPath?: string;
        readonly tikaTimeoutMillis?: number;
      } = {}
    ) =>
      extractCorpus(
        CorpusExtractOptions.make({
          concurrency: 1,
          corpusRoot,
          exportChildren: overrides.exportChildren ?? true,
          includeDuplicates: false,
          javaPath,
          ocr: overrides.ocr ?? false,
          overwrite: overrides.overwrite ?? false,
          pdfinfoPath: overrides.pdfinfoPath ?? pdfinfoPath,
          pdftoppmPath,
          pffexportPath,
          tesseractPath: overrides.tesseractPath ?? tesseractPath,
          tikaJarPath: manifestPath,
          ...(overrides.ocrPageTimeoutMillis === undefined
            ? {}
            : { ocrPageTimeoutMillis: overrides.ocrPageTimeoutMillis }),
          ...(overrides.tikaTimeoutMillis === undefined ? {} : { tikaTimeoutMillis: overrides.tikaTimeoutMillis }),
        })
      ),
  };
});

const readProvenanceRecords = Effect.fn("CorpusTest.readProvenanceRecords")(function* (manifestPath: string) {
  const lines = yield* readProvenanceLines(manifestPath);
  return yield* Effect.forEach(lines, (line) => decodeCorpusProvenanceRecordJson(line), { concurrency: 1 });
});

const decodeArchiveMoveManifestRecordJson = S.decodeUnknownEffect(S.fromJsonString(CorpusArchiveMoveManifestRecord));

const readArchiveMoveManifestRecords = Effect.fn("CorpusTest.readArchiveMoveManifestRecords")(function* (
  manifestPath: string
) {
  const lines = yield* readProvenanceLines(manifestPath);
  return yield* Effect.forEach(lines, (line) => decodeArchiveMoveManifestRecordJson(line), { concurrency: 1 });
});

it.layer(testLayer, { timeout: "30 seconds" })("corpus catalog run manifests", (it) => {
  it.effect(
    "unions base and run-labeled manifests with provenance-only occurrences and per-run digest deltas",
    Effect.fnUntraced(function* () {
      const digestB = Str.repeat(64)("b");
      const digestC = Str.repeat(64)("c");
      const digestD = Str.repeat(64)("d");
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-catalog-runs-test-" });
      const rawRoot = path.join(corpusRoot, "raw");
      const baseSourceDir = path.join(rawRoot, "source-a");
      const runLabel = "2026-07-refresh";
      const runSourceDir = path.join(rawRoot, runLabel, "source-c");
      yield* fs.makeDirectory(baseSourceDir, { recursive: true });
      yield* fs.makeDirectory(runSourceDir, { recursive: true });

      const baseAlphaPath = path.join(baseSourceDir, "alpha.txt");
      const baseBravoPath = path.join(baseSourceDir, "bravo.txt");
      const runCharliePath = path.join(runSourceDir, "charlie.txt");
      const runDeltaOnePath = path.join(runSourceDir, "delta-one.txt");
      const runDeltaTwoPath = path.join(runSourceDir, "delta-two.txt");
      yield* fs.writeFileString(baseAlphaPath, "alpha");
      yield* fs.writeFileString(baseBravoPath, "bravo");
      yield* fs.writeFileString(runCharliePath, "charlie");
      yield* fs.writeFileString(runDeltaOnePath, "delta");
      yield* fs.writeFileString(runDeltaTwoPath, "delta");

      const baseLines = yield* Effect.forEach(
        [
          provenanceRecord({
            copyMode: "copied",
            destPath: baseAlphaPath,
            originPath: path.join(corpusRoot, "origin", "base-alpha.txt"),
            relativePath: "alpha.txt",
            sha256: alphaDigest,
            sizeBytes: 5,
            sourceLabel: "source-a",
          }),
          provenanceRecord({
            copyMode: "copied",
            destPath: baseBravoPath,
            originPath: path.join(corpusRoot, "origin", "base-bravo.txt"),
            relativePath: "bravo.txt",
            sha256: digestB,
            sizeBytes: 5,
            sourceLabel: "source-a",
          }),
        ],
        encodeProvenanceLine,
        { concurrency: 1 }
      );
      const runLines = yield* Effect.forEach(
        [
          provenanceRecord({
            copyMode: "provenance-only",
            dedupeOfPath: baseAlphaPath,
            destPath: path.join(runSourceDir, "cross-run-alpha.txt"),
            originPath: path.join(corpusRoot, "origin", "refresh-alpha.txt"),
            relativePath: "cross-run-alpha.txt",
            sha256: alphaDigest,
            sizeBytes: 5,
            sourceLabel: "source-c",
          }),
          provenanceRecord({
            copyMode: "copied",
            destPath: runCharliePath,
            originPath: path.join(corpusRoot, "origin", "refresh-charlie.txt"),
            relativePath: "charlie.txt",
            sha256: digestC,
            sizeBytes: 7,
            sourceLabel: "source-c",
          }),
          provenanceRecord({
            copyMode: "copied",
            destPath: runDeltaOnePath,
            originPath: path.join(corpusRoot, "origin", "refresh-delta-one.txt"),
            relativePath: "delta-one.txt",
            sha256: digestD,
            sizeBytes: 5,
            sourceLabel: "source-c",
          }),
          provenanceRecord({
            copyMode: "copied",
            destPath: runDeltaTwoPath,
            originPath: path.join(corpusRoot, "origin", "refresh-delta-two.txt"),
            relativePath: "delta-two.txt",
            sha256: digestD,
            sizeBytes: 5,
            sourceLabel: "source-c",
          }),
        ],
        encodeProvenanceLine,
        { concurrency: 1 }
      );
      yield* fs.writeFileString(path.join(rawRoot, "provenance.jsonl"), `${A.join(baseLines, "\n")}\n`);
      yield* fs.writeFileString(path.join(rawRoot, runLabel, "provenance.jsonl"), `${A.join(runLines, "\n")}\n`);

      const summary = yield* catalogCorpus(CorpusCatalogOptions.make({ corpusRoot }));
      const duplicateText = yield* fs.readFileString(
        path.join(corpusRoot, "catalog", "reports", "duplicate-sets.json")
      );
      const summaryText = yield* fs.readFileString(path.join(corpusRoot, "catalog", "reports", "catalog-summary.json"));
      const refreshRun = yield* Effect.fromOption(A.findFirst(summary.runs, (run) => run.runLabel === runLabel));

      expect(summary.sourceFiles).toBe(6);
      expect(summary.distinctDigests).toBe(4);
      expect(summary.duplicateSets).toBe(2);
      expect(refreshRun.recordCount).toBe(4);
      expect(refreshRun.distinctDigests).toBe(3);
      expect(refreshRun.newDistinctDigests).toBe(2);
      expect(duplicateText).toContain('"duplicateScope":"cross-run"');
      expect(duplicateText).toContain(`${runLabel}:source-c/cross-run-alpha.txt`);
      expect(duplicateText).toContain('"duplicateScope":"intra-run"');
      expect(summaryText).toContain(`"runLabel":"${runLabel}"`);
      expect(summaryText).toContain('"newDistinctDigests":2');
    })
  );
});

it.layer(testLayer, { timeout: "30 seconds" })("corpus extract and salvage", (it) => {
  it.effect(
    "rejects a resumed output symlink before touching its target",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-extract-output-link-test-" });
      const victim = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-extract-victim-test-" });
      const stagingRoot = path.join(corpusRoot, "staging");
      const sentinel = path.join(victim, ".staging", "sentinel");
      yield* fs.makeDirectory(stagingRoot);
      yield* fs.makeDirectory(path.dirname(sentinel));
      yield* fs.writeFileString(sentinel, "untouched");
      yield* fs.symlink(victim, path.join(stagingRoot, "extract"));

      const error = yield* extractCorpus(
        CorpusExtractOptions.make({
          concurrency: 1,
          corpusRoot,
          exportChildren: false,
          includeDuplicates: false,
          overwrite: false,
          tikaJarPath: path.join(corpusRoot, "missing-tika.jar"),
        })
      ).pipe(Effect.flip);

      expect(error.message).toContain("cannot contain a symbolic link");
      const readFileString8 = yield* fs.readFileString(sentinel);
      expect(readFileString8).toBe("untouched");
      const exists9 = yield* fs.exists(path.join(stagingRoot, ".extract.extract.lock"));
      expect(exists9).toBe(false);
    })
  );

  it.effect(
    "rejects traversal out labels before writing staging output",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-extract-label-test-" });

      const error = yield* extractCorpus(
        CorpusExtractOptions.make({
          concurrency: 1,
          corpusRoot,
          exportChildren: false,
          includeDuplicates: false,
          outLabel: "../outside",
          overwrite: false,
          tikaJarPath: path.join(corpusRoot, "missing-tika.jar"),
        })
      ).pipe(Effect.flip);
      const escapedExists = yield* fs.exists(path.join(corpusRoot, "outside"));

      expect(error.message).toContain("Invalid corpus extract out-label");
      expect(escapedExists).toBe(false);
    })
  );

  it.effect(
    "extracts a synthetic corpus through stub engines and verifies salvage",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const corpusRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-extract-test-" });
      const rawDir = path.join(corpusRoot, "raw", "source-a");
      yield* fs.makeDirectory(rawDir, { recursive: true });

      const pffexportStubPath = path.join(corpusRoot, "pffexport-stub");
      const javaStubPath = path.join(corpusRoot, "java-stub");
      yield* writeStub(stubPffexport, pffexportStubPath);
      yield* writeStub(stubJava, javaStubPath);

      const pstPath = path.join(rawDir, "mailbox.pst");
      const txtPath = path.join(rawDir, "note.txt");
      yield* fs.writeFileString(pstPath, "not a real pst");
      yield* fs.writeFileString(txtPath, "stub text body");

      const record = (relativePath: string, hash: string, sizeBytes: number, destPath: string): string =>
        Result.getOrThrowWith(
          S.encodeUnknownResult(unknownJson)({
            destPath,
            mtimeEpoch: 1_700_000_000,
            mtimeIso: "2023-11-14T22:13:20Z",
            originPath: `/origin/source-a/${relativePath}`,
            relativePath,
            salvagedAt: "2026-06-11T15:00:00Z",
            sha256: hash,
            sizeBytes,
            sourceLabel: "source-a",
          }),
          identity
        );

      // Real digests so salvage verification passes: sha256("not a real pst") / sha256("stub text body")
      const pstDigest = "166df44db090f14dbb3ec7730fc17e78c170477163a6c913e5485d075c4b92d0";
      const txtDigest = "ed17e4908506d9bfe380ef2aa2b226c484600dc77ada8ee21a6b3380242228c1";

      const manifestLines = [
        record("mailbox.pst", pstDigest, 14, pstPath),
        record("note.txt", txtDigest, 14, txtPath),
        record("copy/note-copy.txt", txtDigest, 14, txtPath),
      ];
      yield* fs.writeFileString(path.join(corpusRoot, "raw", "provenance.jsonl"), `${A.join(manifestLines, "\n")}\n`);

      const summary = yield* extractCorpus(
        CorpusExtractOptions.make({
          concurrency: 2,
          corpusRoot,
          exportChildren: true,
          includeDuplicates: false,
          javaPath: javaStubPath,
          overwrite: false,
          pffexportPath: pffexportStubPath,
          tikaJarPath: path.join(corpusRoot, "raw", "provenance.jsonl"),
        })
      );

      const outDir = path.join(corpusRoot, "staging", "extract");
      const sourcesText = yield* fs.readFileString(path.join(outDir, "sources.jsonl"));
      const runExists = yield* fs.exists(path.join(outDir, "run.json"));
      const pstArtifactId = `artifact:${pstDigest}`;
      const childrenText = yield* fs.readFileString(path.join(outDir, "children", pstArtifactId, "artifacts.jsonl"));

      const salvage = yield* verifySalvage(CorpusSalvageOptions.make({ corpusRoot }));

      expect(summary.sourceCount).toBe(2);
      expect(summary.duplicatesSkipped).toBe(1);
      expect(summary.succeededCount).toBe(2);
      expect(summary.failedCount).toBe(0);
      expect(summary.childArtifactCount).toBe(2);
      expect(summary.textArtifactCount).toBe(1);
      expect(runExists).toBe(true);
      expect(sourcesText).toContain('"status":"succeeded"');
      expect(childrenText).toContain("Attachments/report.pdf");
      expect(salvage.matched).toBe(3);
      expect(salvage.mismatched).toBe(0);
      expect(salvage.missing).toBe(0);
    })
  );

  it.effect(
    "resumes an interrupted run and extracts only the remaining sources",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeExtractResumeFixture([
        { content: "alpha body", name: "alpha.txt" },
        { content: "beta body", name: "beta.txt" },
        { content: "gamma body", name: "gamma.txt", present: false },
        { content: "delta body", name: "delta.txt" },
      ]);

      // The third source is unreadable, so the run dies after two sources.
      const interrupted = yield* fixture.run().pipe(Effect.flip);
      const callsAfterInterrupt = yield* fixture.engineCalls("java");
      const markersAfterInterrupt = yield* fs.readDirectory(path.join(fixture.outDir, "outcomes"));
      const summaryAfterInterrupt = yield* fs.exists(path.join(fixture.outDir, "extract-summary.json"));

      yield* fs.writeFileString(path.join(fixture.rawDir, "gamma.txt"), "gamma body");
      const resumed = yield* fixture.run();
      const callsAfterResume = yield* fixture.engineCalls("java");
      const sourceLines = yield* readProvenanceLines(path.join(fixture.outDir, "sources.jsonl"));
      const stagingEntries = yield* fs.readDirectory(path.join(fixture.outDir, ".staging"));

      const settled = yield* fixture.run();
      const callsAfterSettled = yield* fixture.engineCalls("java");

      expect(interrupted.message).toContain("gamma.txt");
      expect(callsAfterInterrupt).toBe(2);
      expect(A.sort(markersAfterInterrupt, Order.String)).toEqual(
        A.sort([`${contentDigest("alpha body")}.json`, `${contentDigest("beta body")}.json`], Order.String)
      );
      expect(summaryAfterInterrupt).toBe(false);

      expect(resumed.sourceCount).toBe(4);
      expect(resumed.alreadyCompleteCount).toBe(2);
      expect(resumed.extractedCount).toBe(2);
      expect(resumed.failedCount).toBe(0);
      expect(resumed.succeededCount).toBe(4);
      expect(resumed.textArtifactCount).toBe(4);
      expect(callsAfterResume).toBe(4);
      expect(A.length(sourceLines)).toBe(4);
      expect(stagingEntries).toEqual([]);

      expect(settled.alreadyCompleteCount).toBe(4);
      expect(settled.extractedCount).toBe(0);
      expect(settled.succeededCount).toBe(4);
      expect(callsAfterSettled).toBe(4);
    })
  );

  it.effect(
    "redoes sources whose marker or artifacts are partial and never trusts them",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeExtractResumeFixture([
        { content: "alpha body", name: "alpha.txt" },
        { content: "beta body", name: "beta.txt" },
        { content: "gamma body", name: "gamma.txt" },
        { content: "delta body", name: "delta.txt" },
        { content: "not a real pst", name: "mailbox.pst" },
      ]);
      const first = yield* fixture.run();
      // The driver may invoke the binary more than once per export, so the
      // redo is asserted as one more export's worth of calls.
      const pffexportCallsPerExport = yield* fixture.engineCalls("pffexport");
      const textDir = path.join(fixture.outDir, "text");
      const textFiles = yield* fs.readDirectory(textDir);
      const alphaMarker = yield* fs.readFileString(fixture.markerPath("alpha body"));
      const betaMarker = yield* fs.readFileString(fixture.markerPath("beta body"));
      const alphaTextName = yield* Effect.fromOption(
        A.findFirst(textFiles, (name) => pipe(alphaMarker, Str.includes(name)))
      );
      const pstArtifactId = `artifact:${contentDigest("not a real pst")}`;
      const claimPath = path.join(fixture.outDir, "children", `${pstArtifactId}.claim`);

      // alpha: marker intact, text artifact gone. beta: marker cut mid-record,
      // as a non-atomic write would leave it. gamma: text present, no marker.
      // mailbox: no marker, plus the export tree and claim of a killed export.
      yield* fs.remove(path.join(textDir, alphaTextName));
      yield* fs.writeFileString(fixture.markerPath("beta body"), Str.slice(0, 40)(betaMarker));
      yield* fs.remove(fixture.markerPath("gamma body"));
      yield* fs.remove(fixture.markerPath("not a real pst"));
      yield* fs.makeDirectory(claimPath);

      const resumed = yield* fixture.run();
      const alphaTextRestored = yield* fs.exists(path.join(textDir, alphaTextName));
      const betaMarkerAfter = yield* fs.readFileString(fixture.markerPath("beta body"));
      const claimLeft = yield* fs.exists(claimPath);
      const childrenText = yield* fs.readFileString(
        path.join(fixture.outDir, "children", pstArtifactId, "artifacts.jsonl")
      );
      const javaCalls = yield* fixture.engineCalls("java");
      const pffexportCalls = yield* fixture.engineCalls("pffexport");

      expect(first.alreadyCompleteCount).toBe(0);
      expect(first.extractedCount).toBe(5);
      expect(first.succeededCount).toBe(5);

      expect(resumed.sourceCount).toBe(5);
      expect(resumed.alreadyCompleteCount).toBe(1);
      expect(resumed.extractedCount).toBe(4);
      expect(resumed.failedCount).toBe(0);
      expect(resumed.succeededCount).toBe(5);
      expect(resumed.childArtifactCount).toBe(first.childArtifactCount);
      expect(javaCalls).toBe(7);
      expect(pffexportCallsPerExport).toBeGreaterThan(0);
      expect(pffexportCalls).toBe(2 * pffexportCallsPerExport);
      expect(alphaTextRestored).toBe(true);
      expect(betaMarkerAfter).toBe(betaMarker);
      expect(claimLeft).toBe(false);
      expect(childrenText).toContain("Attachments/report.pdf");
    })
  );

  it.effect(
    "redoes every source when overwrite is set or the export choice changes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeExtractResumeFixture([
        { content: "alpha body", name: "alpha.txt" },
        { content: "beta body", name: "beta.txt" },
        { content: "gamma body", name: "gamma.txt" },
      ]);
      yield* fixture.run();
      const leftover = path.join(fixture.outDir, "leftover.txt");
      yield* fs.writeFileString(leftover, "from the previous run");

      const forced = yield* fixture.run({ overwrite: true });
      const leftoverKept = yield* fs.exists(leftover);
      const callsAfterForce = yield* fixture.engineCalls("java");

      // Markers record the export choice they were produced under.
      const otherInputs = yield* fixture.run({ exportChildren: false });
      const callsAfterOtherInputs = yield* fixture.engineCalls("java");

      expect(forced.alreadyCompleteCount).toBe(0);
      expect(forced.extractedCount).toBe(3);
      expect(forced.succeededCount).toBe(3);
      expect(leftoverKept).toBe(false);
      expect(callsAfterForce).toBe(6);

      expect(otherInputs.alreadyCompleteCount).toBe(0);
      expect(otherInputs.extractedCount).toBe(3);
      expect(callsAfterOtherInputs).toBe(9);
    })
  );

  it.effect(
    "retries engine failures on resume but settles sources no engine routes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeExtractResumeFixture([
        { content: "alpha body", name: "alpha.txt" },
        { content: "extract-must-fail", name: "broken.txt" },
        { content: "gamma body", name: "gamma.txt" },
        { content: "opaque payload", name: "mystery.zzunknown" },
      ]);

      const first = yield* fixture.run();
      const brokenMarker = yield* fs.exists(fixture.markerPath("extract-must-fail"));
      const unroutedMarker = yield* fs.readFileString(fixture.markerPath("opaque payload"));
      const resumed = yield* fixture.run();
      const callsAfterResume = yield* fixture.engineCalls("java");

      // A marker written under different routing no longer settles the source.
      const staleRoutingKey = Str.repeat(64)("0");
      const recordedRoutingKey = yield* Effect.fromOption(
        A.get(Str.split(A.get(Str.split(unroutedMarker, '"routingKey":"'), 1).pipe(O.getOrElse(() => "")), '"'), 0)
      );
      yield* fs.writeFileString(
        fixture.markerPath("opaque payload"),
        Str.replace(recordedRoutingKey, staleRoutingKey)(unroutedMarker)
      );
      const rerouted = yield* fixture.run();
      const unroutedMarkerAfter = yield* fs.readFileString(fixture.markerPath("opaque payload"));

      expect(Struct.pick(first, summaryCountKeys)).toEqual({
        alreadyCompleteCount: 0,
        extractedCount: 2,
        failedCount: 2,
        noEngineFailedCount: 1,
        skippedCount: 0,
        sourceCount: 4,
        succeededCount: 2,
      });
      expect(brokenMarker).toBe(false);
      expect(Str.length(recordedRoutingKey)).toBe(64);

      // The engine failure is retried; the unrouted source is reused as settled.
      expect(Struct.pick(resumed, summaryCountKeys)).toEqual({
        alreadyCompleteCount: 3,
        extractedCount: 0,
        failedCount: 2,
        noEngineFailedCount: 1,
        skippedCount: 0,
        sourceCount: 4,
        succeededCount: 2,
      });
      expect(callsAfterResume).toBe(4);

      expect(rerouted.alreadyCompleteCount).toBe(2);
      expect(rerouted.noEngineFailedCount).toBe(1);
      expect(unroutedMarkerAfter).toBe(unroutedMarker);
    })
  );

  it.effect(
    "routes saved mail to the Tika engine",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const fixture = yield* makeExtractResumeFixture([
        {
          content:
            "From: sender@example.test\nTo: reader@example.test\nSubject: Synthetic\n\nSynthetic message body.\n",
          name: "letter.eml",
        },
        { content: "synthetic outlook item", name: "note.msg" },
      ]);

      const summary = yield* fixture.run();
      const sourceLines = yield* readProvenanceLines(path.join(fixture.outDir, "sources.jsonl"));
      const javaCalls = yield* fixture.engineCalls("java");

      expect(Struct.pick(summary, summaryCountKeys)).toEqual({
        alreadyCompleteCount: 0,
        extractedCount: 2,
        failedCount: 0,
        noEngineFailedCount: 0,
        skippedCount: 0,
        sourceCount: 2,
        succeededCount: 2,
      });
      expect(summary.textArtifactCount).toBe(2);
      expect(javaCalls).toBe(2);
      expect(A.some(sourceLines, (line) => pipe(line, Str.includes('"format":"eml"')))).toBe(true);
      expect(A.some(sourceLines, (line) => pipe(line, Str.includes('"format":"msg"')))).toBe(true);
    })
  );

  it.effect(
    "refuses a second extract on a locked output and takes over a dead holder",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeExtractResumeFixture([{ content: "alpha body", name: "alpha.txt" }]);
      yield* fs.makeDirectory(path.dirname(fixture.lockPath), { recursive: true });

      // This test process is alive, so its pid stands in for a running extract.
      yield* fs.writeFileString(fixture.lockPath, `${process.pid}\n`);
      const refused = yield* fixture.run().pipe(Effect.flip);
      const lockKept = yield* fs.readFileString(fixture.lockPath);
      const outputCreated = yield* fs.exists(fixture.outDir);

      // Above the kernel's pid ceiling, so no such process can exist.
      yield* fs.writeFileString(fixture.lockPath, "4999999\n");
      const takenOver = yield* fixture.run();
      const lockReleased = yield* fs.exists(fixture.lockPath);

      expect(refused.message).toContain("Another corpus extract");
      expect(lockKept).toBe(`${process.pid}\n`);
      expect(outputCreated).toBe(false);
      expect(takenOver.succeededCount).toBe(1);
      expect(lockReleased).toBe(false);
    })
  );
});

// These tests race real subprocesses against timeouts, so the block runs on the
// live clock: a test clock never advances past a subprocess that is hanging.
it.layer(testLayer, { excludeTestServices: true, timeout: "60 seconds" })("corpus extract page OCR", (it) => {
  it.effect(
    "applies the configured Tika timeout and retries the timed-out source",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeExtractResumeFixture([
        { content: "alpha body", name: "alpha.txt" },
        { content: "extract-must-hang", name: "slow.txt" },
      ]);

      const started = yield* Clock.currentTimeMillis;
      const summary = yield* fixture.run({ tikaTimeoutMillis: 300 });
      const elapsedMillis = (yield* Clock.currentTimeMillis) - started;
      const slowMarker = yield* fs.exists(fixture.markerPath("extract-must-hang"));

      expect(Struct.pick(summary, summaryCountKeys)).toEqual({
        alreadyCompleteCount: 0,
        extractedCount: 1,
        failedCount: 1,
        noEngineFailedCount: 0,
        skippedCount: 0,
        sourceCount: 2,
        succeededCount: 1,
      });
      expect(slowMarker).toBe(false);
      // The stub would sleep 20 s; finishing well inside that proves the timeout fired.
      expect(elapsedMillis).toBeLessThan(15_000);
    })
  );

  it.effect(
    "reads scans and images page by page and leaves usable text alone",
    Effect.fnUntraced(function* () {
      const scan = "pages=3 synthetic scan";
      const digital = "pages=1 extract-long-text";
      const promise10 = yield* Effect.promise(() =>
        sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } })
          .png()
          .toBuffer()
      );
      const image = new Uint8Array(promise10);
      const fixture = yield* makeExtractResumeFixture([
        { content: scan, name: "scan.pdf" },
        { content: image, name: "photo.png" },
        { content: digital, name: "digital.pdf" },
        { content: "note body", name: "note.txt" },
        { content: "bitmap bytes", name: "drawing.bmp" },
        { content: "no page count here", name: "unreadable.pdf" },
      ]);

      // The second run resumes the first without --overwrite: markers written
      // without OCR must not settle the scans for a run with it, while the
      // libpff exports and good text readings of the first run are kept.
      const withoutOcr = yield* fixture.run();
      const summary = yield* fixture.run({ ocr: true });
      const rows = yield* fixture.pageRows(scan);
      const composed = yield* fixture.readText(`text/${operationIdFor(scan)}.txt`);
      const firstReading = yield* fixture.readText(`ocr/first-reading/${operationIdFor(scan)}.txt`);
      const pageText = yield* fixture.readText(`ocr/text/${operationIdFor(scan)}/2.tesseract.txt`);
      const digitalText = yield* fixture.readText(`text/${operationIdFor(digital)}.txt`);
      const digitalRows = yield* fixture.exists(`ocr/pages/${operationIdFor(digital)}.jsonl`);
      const sources = yield* fixture.readText("sources.jsonl");
      const languages = yield* fixture.readText("ocr/languages.json");
      const recognitionCalls = yield* fixture.recognitionCalls();
      const resumed = yield* fixture.run({ ocr: true });

      expect(withoutOcr.ocrSourceCount).toBe(0);
      expect(withoutOcr.textArtifactCount).toBe(4);
      const exists11 = yield* fixture.exists(`ocr/pages/${operationIdFor(scan)}.jsonl`);
      expect(exists11).toBe(true);

      // Nothing from the non-OCR run is reused: its markers never looked at the pages.
      expect(Struct.pick(summary, ocrSummaryCountKeys)).toEqual({
        alreadyCompleteCount: 0,
        extractedCount: 6,
        failedCount: 0,
        noEngineFailedCount: 0,
        ocrFailedPageCount: 0,
        ocrPageCount: 4,
        ocrSourceCount: 2,
        ocrUncountedSourceCount: 1,
        skippedCount: 0,
        sourceCount: 6,
        succeededCount: 6,
      });
      expect(summary.textArtifactCount).toBe(5);
      expect(A.map(rows, (row) => [row.pageNumber, row.pageCount, row.status])).toEqual([
        [1, 3, "read"],
        [2, 3, "read"],
        [3, 3, "read"],
      ]);
      expect(
        A.map(rows, (row) =>
          row.status === "read" ? [row.engine.engineId, row.languages, row.confidence, row.charCount, row.warnings] : []
        )
      ).toEqual(A.replicate(["tesseract", ["eng"], 0.9, 14, []], 3));
      expect(composed).toBe("Synthetic page\n\f\nSynthetic page\n\f\nSynthetic page");
      expect(firstReading).toBe("stub text body");
      expect(pageText).toBe("Synthetic page");
      expect(digitalText).toContain("born-digital page");
      expect(digitalRows).toBe(false);
      expect(
        A.length(A.filter(Str.split(sources, "\n"), (line) => pipe(line, Str.includes('"engine":"tesseract"'))))
      ).toBe(2);
      expect(languages).toContain('"installed":["eng","osd"]');
      expect(languages).toContain('"missing":[]');
      expect(languages).toContain('"scriptDetection":true');
      expect(A.length(recognitionCalls)).toBe(4);
      expect(A.every(recognitionCalls, (call) => pipe(call, Str.includes(" -l eng tsv")))).toBe(true);

      expect(resumed.alreadyCompleteCount).toBe(6);
      expect(resumed.ocrPageCount).toBe(4);
      const recognitionCalls12 = yield* fixture.recognitionCalls();
      expect(A.length(recognitionCalls12)).toBe(4);
    })
  );

  it.effect(
    "bounds a crash, a failed render and a timeout to their page and reads sources Tika failed",
    Effect.fnUntraced(function* () {
      const crashed = "pages=3 p2=crash extract-must-fail";
      const unrendered = "pages=2 p2=norender";
      const dead = "pages=1 p1=crash extract-must-fail";
      const slow = "pages=2 p1=hang";
      const fixture = yield* makeExtractResumeFixture([
        { content: crashed, name: "crashed.pdf" },
        { content: unrendered, name: "unrendered.pdf" },
        { content: dead, name: "dead.pdf" },
        { content: slow, name: "slow.pdf" },
      ]);

      const summary = yield* fixture.run({ ocr: true, ocrPageTimeoutMillis: 300 });
      const crashedRows = yield* fixture.pageRows(crashed);
      const unrenderedRows = yield* fixture.pageRows(unrendered);
      const deadRows = yield* fixture.pageRows(dead);
      const slowRows = yield* fixture.pageRows(slow);
      const crashedText = yield* fixture.readText(`text/${operationIdFor(crashed)}.txt`);
      const crashedMetadata = yield* fixture.readText(`metadata/${operationIdFor(crashed)}.json`);
      const deadMarker = yield* fixture.exists(`outcomes/${contentDigest(dead)}.json`);
      const resumed = yield* fixture.run({ ocr: true });

      const statuses = (rows: ReadonlyArray<{ readonly status: string }>) => A.map(rows, (row) => row.status);
      const reasons = (rows: typeof crashedRows) =>
        A.map(rows, (row) => (row.status === "failed" ? row.reason : "read"));

      expect(Struct.pick(summary, ocrSummaryCountKeys)).toEqual({
        alreadyCompleteCount: 0,
        extractedCount: 3,
        failedCount: 1,
        noEngineFailedCount: 0,
        ocrFailedPageCount: 4,
        ocrPageCount: 4,
        ocrSourceCount: 3,
        ocrUncountedSourceCount: 0,
        skippedCount: 0,
        sourceCount: 4,
        succeededCount: 3,
      });
      expect(reasons(crashedRows)).toEqual(["read", "recognition-failed", "read"]);
      expect(reasons(unrenderedRows)).toEqual(["read", "render-failed"]);
      expect(reasons(deadRows)).toEqual(["recognition-failed"]);
      expect(reasons(slowRows)).toEqual(["recognition-timed-out", "read"]);
      expect(statuses(slowRows)).toEqual(["failed", "read"]);
      expect(crashedText).toBe("Synthetic page\n\f\n\n\f\nSynthetic page");
      expect(crashedMetadata).toContain('"beep.processing":"ocr"');
      expect(deadMarker).toBe(false);

      // Sources the OCR pass settled are reused; the one with no readable page is retried.
      expect(resumed.alreadyCompleteCount).toBe(3);
      expect(resumed.failedCount).toBe(1);
      expect(resumed.ocrPageCount).toBe(4);
    })
  );

  it.effect(
    "decodes legacy OCR counts without missing models",
    Effect.fnUntraced(function* () {
      const counts = yield* S.decodeEffect(CorpusExtractOcrCounts)({ failedPageCount: 0, readPageCount: 1 });
      assertNone(counts.missingLanguages);
      expect(counts.completed).toBe(true);
    })
  );

  it.effect(
    "keeps missing models on resume and rereads Han pages when any missing model is installed",
    Effect.fnUntraced(function* () {
      const han = "pages=1 p1=han";
      const fixture = yield* makeExtractResumeFixture([{ content: han, name: "notice.pdf" }]);
      yield* fixture.run({ ocr: true });
      const resumed = yield* fixture.run({ ocr: true });
      expect(resumed.alreadyCompleteCount).toBe(1);
      const recognitionCalls13 = yield* fixture.recognitionCalls();
      expect(recognitionCalls13).toHaveLength(1);
      const readText14 = yield* fixture.readText("ocr/languages.json");
      expect(readText14).toContain('"missing":["chi_sim","chi_tra"]');

      yield* fixture.installLanguages(["chi_sim", "eng", "osd"]);
      const installed = yield* fixture.run({ ocr: true });
      expect(installed.alreadyCompleteCount).toBe(0);
      const recognitionCalls15 = yield* fixture.recognitionCalls();
      expect(recognitionCalls15).toHaveLength(2);
      const pageRows16 = yield* fixture.pageRows(han);
      expect(A.map(pageRows16, (row) => row.languages)).toEqual([["chi_sim", "eng"]]);
      const readText17 = yield* fixture.readText("ocr/languages.json");
      expect(readText17).toContain('"missing":["chi_tra"]');
      expect((yield* fixture.run({ ocr: true })).alreadyCompleteCount).toBe(1);
      const readText18 = yield* fixture.readText("ocr/languages.json");
      expect(readText18).toContain('"missing":["chi_tra"]');
    })
  );

  it.effect(
    "retries an empty language plan while keeping sources that need no OCR settled",
    Effect.fnUntraced(function* () {
      const han = "pages=1 p1=han";
      const fixture = yield* makeExtractResumeFixture(
        [
          { content: han, name: "notice.pdf" },
          { content: "plain text", name: "note.txt" },
        ],
        ["osd"]
      );
      yield* fixture.run({ ocr: true });
      const recognitionCalls19 = yield* fixture.recognitionCalls();
      expect(recognitionCalls19).toHaveLength(0);
      const readText20 = yield* fixture.readText(`outcomes/${contentDigest(han)}.json`);
      expect(readText20).toContain('"ocrEnabled":false');
      expect((yield* fixture.run({ ocr: true })).alreadyCompleteCount).toBe(1);
      const readText21 = yield* fixture.readText("ocr/languages.json");
      expect(readText21).toContain('"missing":["chi_sim","chi_tra","eng"]');
      yield* fixture.installLanguages(["chi_sim", "eng", "osd"]);
      expect((yield* fixture.run({ ocr: true })).alreadyCompleteCount).toBe(1);
      const recognitionCalls22 = yield* fixture.recognitionCalls();
      expect(recognitionCalls22).toHaveLength(1);
      expect((yield* fixture.run({ ocr: true })).alreadyCompleteCount).toBe(2);
    })
  );

  it.effect(
    "picks language models from the detected script and reports the missing ones",
    Effect.fnUntraced(function* () {
      const chinese = "pages=1 p1=han";
      const sources = [{ content: chinese, name: "notice.pdf" }];
      const english = yield* makeExtractResumeFixture(sources);
      const multilingual = yield* makeExtractResumeFixture(sources, ["chi_sim", "chi_tra", "eng", "osd"]);
      const undetected = yield* makeExtractResumeFixture(sources, ["chi_sim", "eng"]);
      const modelless = yield* makeExtractResumeFixture(sources, ["osd"]);

      yield* english.run({ ocr: true });
      yield* multilingual.run({ ocr: true });
      yield* undetected.run({ ocr: true });
      const modellessSummary = yield* modelless.run({ ocr: true });

      const englishReport = yield* english.readText("ocr/languages.json");
      const multilingualReport = yield* multilingual.readText("ocr/languages.json");
      const undetectedReport = yield* undetected.readText("ocr/languages.json");
      const modellessReport = yield* modelless.readText("ocr/languages.json");

      const recognitionCalls23 = yield* english.recognitionCalls();
      expect(recognitionCalls23).toHaveLength(1);
      const recognitionCalls24 = yield* english.recognitionCalls();
      expect(A.every(recognitionCalls24, (call) => pipe(call, Str.includes(" -l eng tsv")))).toBe(true);
      expect(englishReport).toContain('"missing":["chi_sim","chi_tra"]');
      const pageRows25 = yield* english.pageRows(chinese);
      expect(A.map(pageRows25, (row) => row.languages)).toEqual([["eng"]]);

      const recognitionCalls26 = yield* multilingual.recognitionCalls();
      expect(A.every(recognitionCalls26, (call) => pipe(call, Str.includes(" -l chi_sim+chi_tra+eng tsv")))).toBe(true);
      expect(multilingualReport).toContain('"missing":[]');

      // Without the osd model there is no script detection: the page is read as English.
      const recognitionCalls27 = yield* undetected.recognitionCalls();
      expect(A.every(recognitionCalls27, (call) => pipe(call, Str.includes(" -l eng tsv")))).toBe(true);
      expect(undetectedReport).toContain('"scriptDetection":false');

      // Not even English is installed: nothing is read and the gap is reported.
      const recognitionCalls28 = yield* modelless.recognitionCalls();
      expect(recognitionCalls28).toHaveLength(0);
      expect(modellessSummary.ocrSourceCount).toBe(0);
      expect(modellessSummary.succeededCount).toBe(1);
      expect(modellessReport).toContain('"missing":["chi_sim","chi_tra","eng"]');
    })
  );

  it.effect(
    "turns OCR off when a Poppler tool is missing and counts PDFs it cannot count",
    Effect.fnUntraced(function* () {
      const sources = [
        { content: "pages=2", name: "scan.pdf" },
        { content: "no page count here", name: "unreadable.pdf" },
      ];
      const withoutPdfinfo = yield* makeExtractResumeFixture(sources);
      const healthy = yield* makeExtractResumeFixture(sources);

      const disabled = yield* withoutPdfinfo.run({ ocr: true, pdfinfoPath: "/nonexistent/beep-test-pdfinfo" });
      const disabledReport = yield* withoutPdfinfo.exists("ocr/languages.json");
      const counted = yield* healthy.run({ ocr: true });
      const unreadableRows = yield* healthy.exists(`ocr/pages/${operationIdFor("no page count here")}.jsonl`);

      // A missing tool disables the pass up front, as a missing tesseract does.
      expect(disabled.ocrSourceCount).toBe(0);
      expect(disabled.ocrUncountedSourceCount).toBe(0);
      expect(disabledReport).toBe(false);

      // With the tools present, the PDF pdfinfo cannot read is counted, not passed over.
      expect(counted.ocrSourceCount).toBe(1);
      expect(counted.ocrPageCount).toBe(2);
      expect(counted.ocrUncountedSourceCount).toBe(1);
      expect(counted.succeededCount).toBe(2);
      expect(unreadableRows).toBe(false);
    })
  );

  it.effect(
    "rejects image-named filename lists before invoking Tesseract",
    Effect.fnUntraced(function* () {
      const fixture = yield* makeExtractResumeFixture([{ content: "/outside/private-image.png\n", name: "image.png" }]);

      const summary = yield* fixture.run({ ocr: true });

      expect(summary.ocrSourceCount).toBe(0);
      const recognitionCalls29 = yield* fixture.recognitionCalls();
      expect(recognitionCalls29).toEqual([]);
    })
  );

  it.effect(
    "reads a single-frame TIFF and leaves a multi-frame TIFF on its first reading",
    Effect.fnUntraced(function* () {
      const promise30 = yield* Effect.promise(() =>
        sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } })
          .tiff()
          .toBuffer()
      );
      const single = new Uint8Array(promise30);
      const multi = syntheticTiff(3);
      const fixture = yield* makeExtractResumeFixture([
        { content: single, name: "single.tif" },
        { content: multi, name: "fax.tiff" },
      ]);

      const summary = yield* fixture.run({ ocr: true });
      const singleRows = yield* fixture.pageRows(single);
      const multiRows = yield* fixture.exists(`ocr/pages/${operationIdFor(multi)}.jsonl`);

      expect(summary.ocrSourceCount).toBe(1);
      expect(summary.ocrPageCount).toBe(1);
      expect(summary.succeededCount).toBe(2);
      expect(A.map(singleRows, (row) => [row.pageNumber, row.pageCount, row.status])).toEqual([[1, 1, "read"]]);
      expect(multiRows).toBe(false);
    })
  );

  it.effect(
    "runs without OCR when Tesseract is not installed",
    Effect.fnUntraced(function* () {
      const fixture = yield* makeExtractResumeFixture([{ content: "pages=2", name: "scan.pdf" }]);

      const summary = yield* fixture.run({ ocr: true, tesseractPath: "/nonexistent/beep-test-tesseract" });
      const report = yield* fixture.exists("ocr/languages.json");

      expect(summary.succeededCount).toBe(1);
      expect(summary.ocrSourceCount).toBe(0);
      expect(report).toBe(false);
    })
  );

  it.effect(
    "reads the scans once the missing tool is installed, without --overwrite",
    Effect.fnUntraced(function* () {
      const scan = "pages=2";
      const sources = [{ content: scan, name: "scan.pdf" }];
      const noTesseract = yield* makeExtractResumeFixture(sources);
      const noPdfinfo = yield* makeExtractResumeFixture(sources);

      // The pass is requested but turned off by a missing tool. Its markers
      // must say the pages were not looked at, and stand while the tool is
      // still missing, so a repeat run does not redo every source.
      const tesseractMissing = { ocr: true, tesseractPath: "/nonexistent/beep-test-tesseract" };
      const pdfinfoMissing = { ocr: true, pdfinfoPath: "/nonexistent/beep-test-pdfinfo" };
      yield* noTesseract.run(tesseractMissing);
      const stillMissing = yield* noTesseract.run(tesseractMissing);
      yield* noPdfinfo.run(pdfinfoMissing);

      // The tool is now present: the same output is resumed and the scans are read.
      const afterTesseract = yield* noTesseract.run({ ocr: true });
      const afterPdfinfo = yield* noPdfinfo.run({ ocr: true });
      const settled = yield* noTesseract.run({ ocr: true });

      expect(stillMissing.alreadyCompleteCount).toBe(1);
      expect(stillMissing.ocrSourceCount).toBe(0);

      expect(afterTesseract.alreadyCompleteCount).toBe(0);
      expect(afterTesseract.ocrSourceCount).toBe(1);
      expect(afterTesseract.ocrPageCount).toBe(2);
      const recognitionCalls31 = yield* noTesseract.recognitionCalls();
      expect(recognitionCalls31).toHaveLength(2);
      expect(afterPdfinfo.alreadyCompleteCount).toBe(0);
      expect(afterPdfinfo.ocrSourceCount).toBe(1);
      const recognitionCalls32 = yield* noPdfinfo.recognitionCalls();
      expect(recognitionCalls32).toHaveLength(2);

      // Once read with the pass on, the source is settled.
      expect(settled.alreadyCompleteCount).toBe(1);
      const recognitionCalls33 = yield* noTesseract.recognitionCalls();
      expect(recognitionCalls33).toHaveLength(2);
    })
  );
});

it.layer(testLayer, { timeout: "30 seconds" })("corpus salvage run labels and dedupe", (it) => {
  it.effect(
    "writes copied files and provenance under the requested run label",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-run-label-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceDir = path.join(root, "source-a");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "a.txt"), "alpha");

      const summary = yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          runLabel: "run-a",
          sources: [sourceSpec("source-a", sourceDir)],
        })
      );

      const copiedExists = yield* fs.exists(path.join(corpusRoot, "raw", "run-a", "source-a", "a.txt"));
      const runManifestExists = yield* fs.exists(path.join(corpusRoot, "raw", "run-a", "provenance.jsonl"));
      const rootManifestExists = yield* fs.exists(path.join(corpusRoot, "raw", "provenance.jsonl"));
      const records = yield* readProvenanceRecords(path.join(corpusRoot, "raw", "run-a", "provenance.jsonl"));

      expect(summary.recordsChecked).toBe(1);
      expect(copiedExists).toBe(true);
      expect(runManifestExists).toBe(true);
      expect(rootManifestExists).toBe(false);
      assertSome(A.head(records).pipe(O.map((record) => record.copyMode)), "copied");
    })
  );

  it.effect(
    "writes every multi-source salvage provenance line as parseable JSON",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-multi-source-manifest-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceADir = path.join(root, "source-a");
      const sourceBDir = path.join(root, "source-b");
      const sourceCDir = path.join(root, "source-c");
      const sourceDDir = path.join(root, "source-d");
      yield* Effect.forEach(
        [sourceADir, sourceBDir, sourceCDir, sourceDDir],
        (sourceDir) => fs.makeDirectory(sourceDir, { recursive: true }),
        { concurrency: 1 }
      );

      const firstFileName = "~first-walked.pst.tmp";
      const firstFileBytes = new Uint8Array(131_072);
      firstFileBytes.fill(0x41);
      yield* fs.writeFile(path.join(sourceADir, firstFileName), firstFileBytes);

      const sharedFiles = [
        { body: "shared-zero", name: "shared-0.txt" },
        { body: "shared-one", name: "shared-1.txt" },
        { body: "shared-two", name: "shared-2.txt" },
        { body: "shared-three", name: "shared-3.txt" },
      ];
      yield* Effect.forEach(
        [sourceBDir, sourceCDir, sourceDDir],
        (sourceDir) =>
          Effect.forEach(sharedFiles, (file) => fs.writeFileString(path.join(sourceDir, file.name), file.body), {
            concurrency: 1,
            discard: true,
          }),
        { concurrency: 1, discard: true }
      );

      const summary = yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          runLabel: "run-multi-source",
          sources: [
            sourceSpec("source-a", sourceADir),
            sourceSpec("source-b", sourceBDir),
            sourceSpec("source-c", sourceCDir),
            sourceSpec("source-d", sourceDDir),
          ],
        })
      );

      const manifestPath = path.join(corpusRoot, "raw", "run-multi-source", "provenance.jsonl");
      const lines = yield* readProvenanceLines(manifestPath);
      const records = yield* Effect.forEach(lines, (line) => decodeCorpusProvenanceRecordJson(line), {
        concurrency: 1,
      });
      const firstLine = yield* Effect.fromOption(A.head(lines));
      const firstRecord = yield* Effect.fromOption(A.head(records));

      expect(A.length(lines)).toBe(summary.recordsChecked);
      expect(A.length(records)).toBe(summary.recordsChecked);
      expect(Str.startsWith("{")(firstLine)).toBe(true);
      expect(Str.includes("\u0000")(firstLine)).toBe(false);
      expect(firstRecord.relativePath).toBe(firstFileName);
      expect(firstRecord.sizeBytes).toBe(131_072);
      expect(firstRecord.copyMode).toBe("copied");
      expect(A.length(A.filter(records, (record) => record.copyMode === "provenance-only"))).toBe(8);
    })
  );

  it.effect(
    "preserves POSIX filenames with punctuation and literal backslashes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-weird-path-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceDir = path.join(root, "source-d");
      const nestedDirName = "nested files";
      const nestedDir = path.join(sourceDir, nestedDirName);
      const weirdName = "weird; (name) [x].docx";
      const backslashName = "back\\slash.txt";
      const weirdRelativePath = path.join(nestedDirName, weirdName);
      const backslashRelativePath = path.join(nestedDirName, backslashName);
      yield* fs.makeDirectory(nestedDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, weirdRelativePath), "punctuation");
      yield* fs.writeFileString(path.join(sourceDir, backslashRelativePath), "backslash");

      const summary = yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          runLabel: "run-weird",
          sources: [sourceSpec("source-d", sourceDir)],
        })
      );

      const weirdDest = path.join(corpusRoot, "raw", "run-weird", "source-d", weirdRelativePath);
      const backslashDest = path.join(corpusRoot, "raw", "run-weird", "source-d", backslashRelativePath);
      const weirdExists = yield* fs.exists(weirdDest);
      const backslashExists = yield* fs.exists(backslashDest);
      const provenancePath = path.join(corpusRoot, "raw", "run-weird", "provenance.jsonl");
      const records = yield* readProvenanceRecords(provenancePath);
      const weirdRecord = yield* Effect.fromOption(
        A.findFirst(records, (record) => record.relativePath === weirdRelativePath)
      );
      const backslashRecord = yield* Effect.fromOption(
        A.findFirst(records, (record) => record.relativePath === backslashRelativePath)
      );

      expect(summary.recordsChecked).toBe(2);
      expect(weirdExists).toBe(true);
      expect(backslashExists).toBe(true);
      expect(weirdRecord.copyMode).toBe("copied");
      expect(weirdRecord.destPath).toBe(weirdDest);
      expect(weirdRecord.originPath).toBe(path.join(sourceDir, weirdRelativePath));
      expect(weirdRecord.sourceLabel).toBe("source-d");
      expect(backslashRecord.copyMode).toBe("copied");
      expect(backslashRecord.destPath).toBe(backslashDest);
      expect(backslashRecord.originPath).toBe(path.join(sourceDir, backslashRelativePath));
      expect(backslashRecord.sourceLabel).toBe("source-d");

      const archiveRoot = path.join(root, "archive");
      const archiveSummary = yield* archiveMoveCorpus(
        CorpusArchiveMoveOptions.make({
          archiveRoot,
          provenancePaths: [provenancePath],
          sourcePaths: [sourceDir],
        })
      );

      const sourceStillExists = yield* fs.exists(sourceDir);
      const weirdArchiveExists = yield* fs.exists(path.join(archiveRoot, "source-d", weirdRelativePath));
      const backslashArchiveExists = yield* fs.exists(path.join(archiveRoot, "source-d", backslashRelativePath));
      const moveManifestPath = path.join(corpusRoot, "raw", "run-weird", "move-manifest.jsonl");
      const moveRecords = yield* readArchiveMoveManifestRecords(moveManifestPath);
      const moveRecord = yield* Effect.fromOption(A.head(moveRecords));

      expect(archiveSummary.sourcesMoved).toBe(1);
      expect(archiveSummary.filesCovered).toBe(2);
      expect(archiveSummary.copiedRecords).toBe(2);
      expect(archiveSummary.provenanceOnlyRecords).toBe(0);
      expect(sourceStillExists).toBe(false);
      expect(weirdArchiveExists).toBe(true);
      expect(backslashArchiveExists).toBe(true);
      expect(A.length(moveRecords)).toBe(1);
      expect(moveRecord.originPath).toBe(sourceDir);
      expect(moveRecord.archivePath).toBe(path.join(archiveRoot, "source-d"));
      expect(moveRecord.fileCount).toBe(2);
    })
  );

  it.effect(
    "uses the DuckDB catalog for dedupe-aware provenance-only salvage",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-catalog-dedupe-test-" });
      const corpusRoot = path.join(root, "corpus");
      const rawSourceDir = path.join(corpusRoot, "raw", "source-a");
      yield* fs.makeDirectory(rawSourceDir, { recursive: true });
      const existingRawPath = path.join(rawSourceDir, "existing.txt");
      yield* fs.writeFileString(existingRawPath, "alpha");
      const existingLine = yield* encodeProvenanceLine(
        provenanceRecord({
          copyMode: "copied",
          destPath: existingRawPath,
          originPath: path.join(root, "origin-a", "existing.txt"),
          relativePath: "existing.txt",
          sha256: alphaDigest,
          sizeBytes: 5,
          sourceLabel: "source-a",
        })
      );
      yield* fs.writeFileString(path.join(corpusRoot, "raw", "provenance.jsonl"), `${existingLine}\n`);
      yield* catalogCorpus(CorpusCatalogOptions.make({ corpusRoot }));

      const sourceDir = path.join(root, "source-b");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "duplicate.txt"), "alpha");

      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          sources: [sourceSpec("source-b", sourceDir)],
        })
      );

      const records = yield* readProvenanceRecords(path.join(corpusRoot, "raw", "provenance.jsonl"));
      const deduped = A.findFirst(records, (record) => record.sourceLabel === "source-b");
      const duplicateCopyExists = yield* fs.exists(path.join(corpusRoot, "raw", "source-b", "duplicate.txt"));

      deduped.pipe(O.isSome, assertTrue);
      if (O.isSome(deduped)) {
        expect(deduped.value.copyMode).toBe("provenance-only");
        expect(deduped.value.destPath).toBe(existingRawPath);
        expect(deduped.value.dedupeOfPath).toBe(existingRawPath);
      }
      expect(duplicateCopyExists).toBe(false);
    })
  );

  it.effect(
    "falls back to scanning raw provenance manifests when the catalog is absent",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-manifest-dedupe-test-" });
      const corpusRoot = path.join(root, "corpus");
      const priorRawDir = path.join(corpusRoot, "raw", "run-one", "source-a");
      yield* fs.makeDirectory(priorRawDir, { recursive: true });
      const existingRawPath = path.join(priorRawDir, "existing.txt");
      yield* fs.writeFileString(existingRawPath, "alpha");
      const existingLine = yield* encodeProvenanceLine(
        provenanceRecord({
          copyMode: "copied",
          destPath: existingRawPath,
          originPath: path.join(root, "origin-a", "existing.txt"),
          relativePath: "existing.txt",
          sha256: alphaDigest,
          sizeBytes: 5,
          sourceLabel: "source-a",
        })
      );
      yield* fs.writeFileString(path.join(corpusRoot, "raw", "run-one", "provenance.jsonl"), `${existingLine}\n`);

      const sourceDir = path.join(root, "source-b");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "duplicate.txt"), "alpha");
      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          runLabel: "run-two",
          sources: [sourceSpec("source-b", sourceDir)],
        })
      );

      const records = yield* readProvenanceRecords(path.join(corpusRoot, "raw", "run-two", "provenance.jsonl"));
      const record = yield* Effect.fromOption(A.head(records));
      const duplicateCopyExists = yield* fs.exists(
        path.join(corpusRoot, "raw", "run-two", "source-b", "duplicate.txt")
      );

      expect(record.copyMode).toBe("provenance-only");
      expect(record.destPath).toBe(existingRawPath);
      expect(duplicateCopyExists).toBe(false);
    })
  );

  it.effect(
    "dedupes files already recorded earlier in the same salvage run",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-same-run-dedupe-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceDir = path.join(root, "source-a");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "a.txt"), "alpha");
      yield* fs.writeFileString(path.join(sourceDir, "b.txt"), "alpha");

      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          sources: [sourceSpec("source-a", sourceDir)],
        })
      );

      const records = yield* readProvenanceRecords(path.join(corpusRoot, "raw", "provenance.jsonl"));
      const copiedExists = yield* fs.exists(path.join(corpusRoot, "raw", "source-a", "a.txt"));
      const duplicateCopyExists = yield* fs.exists(path.join(corpusRoot, "raw", "source-a", "b.txt"));

      expect(A.length(A.filter(records, (record) => record.copyMode === "copied"))).toBe(1);
      expect(A.length(A.filter(records, (record) => record.copyMode === "provenance-only"))).toBe(1);
      expect(copiedExists).toBe(true);
      expect(duplicateCopyExists).toBe(false);
    })
  );

  it.effect(
    "decodes old-shape provenance records without copyMode or dedupeOfPath",
    Effect.fnUntraced(function* () {
      const line =
        '{"destPath":"/tmp/corpus/raw/source-a/a.txt","mtimeEpoch":1700000000,"mtimeIso":"2023-11-14T22:13:20Z","originPath":"/tmp/source-a/a.txt","relativePath":"a.txt","salvagedAt":"2026-06-11T15:00:00Z","sha256":"8ed3f6ad685b959ead7022518e1af76cd816f8e8ec7ccdda1ed4018e8f2223f8","sizeBytes":5,"sourceLabel":"source-a"}';
      const record = yield* decodeCorpusProvenanceRecordJson(line);

      expect(record.sourceLabel).toBe("source-a");
      O.fromUndefinedOr(record.copyMode).pipe(assertNone);
      O.fromUndefinedOr(record.dedupeOfPath).pipe(assertNone);
    })
  );
});

it.layer(testLayer, { timeout: "30 seconds" })("corpus archive-move", (it) => {
  it.effect(
    "moves provenance-covered sources and writes a move manifest",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-archive-move-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceADir = path.join(root, "source-a");
      const sourceBDir = path.join(root, "source-b");
      yield* fs.makeDirectory(sourceADir, { recursive: true });
      yield* fs.makeDirectory(sourceBDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceADir, "a.txt"), "alpha");
      yield* fs.writeFileString(path.join(sourceBDir, "b.txt"), "alpha");

      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          dedupe: true,
          runLabel: "run-a",
          sources: [sourceSpec("source-a", sourceADir), sourceSpec("source-b", sourceBDir)],
        })
      );

      const archiveRoot = path.join(root, "archive");
      const provenancePath = path.join(corpusRoot, "raw", "run-a", "provenance.jsonl");
      const summary = yield* archiveMoveCorpus(
        CorpusArchiveMoveOptions.make({
          archiveRoot,
          provenancePaths: [provenancePath],
          sourcePaths: [sourceADir, sourceBDir],
        })
      );

      const sourceAExists = yield* fs.exists(sourceADir);
      const sourceBExists = yield* fs.exists(sourceBDir);
      const archiveAExists = yield* fs.exists(path.join(archiveRoot, "source-a", "a.txt"));
      const archiveBExists = yield* fs.exists(path.join(archiveRoot, "source-b", "b.txt"));
      const moveManifestExists = yield* fs.exists(path.join(corpusRoot, "raw", "run-a", "move-manifest.jsonl"));

      expect(summary.sourcesMoved).toBe(2);
      expect(summary.filesCovered).toBe(2);
      expect(summary.copiedRecords).toBe(1);
      expect(summary.provenanceOnlyRecords).toBe(1);
      expect(sourceAExists).toBe(false);
      expect(sourceBExists).toBe(false);
      expect(archiveAExists).toBe(true);
      expect(archiveBExists).toBe(true);
      expect(moveManifestExists).toBe(true);
    })
  );

  it.effect(
    "fails archive-move without moving anything when a source file is uncovered",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-archive-uncovered-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceDir = path.join(root, "source-a");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "a.txt"), "alpha");

      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          runLabel: "run-a",
          sources: [sourceSpec("source-a", sourceDir)],
        })
      );
      yield* fs.writeFileString(path.join(sourceDir, "extra.txt"), "bravo");

      const archiveRoot = path.join(root, "archive");
      const error = yield* archiveMoveCorpus(
        CorpusArchiveMoveOptions.make({
          archiveRoot,
          provenancePaths: [path.join(corpusRoot, "raw", "run-a", "provenance.jsonl")],
          sourcePaths: [sourceDir],
        })
      ).pipe(Effect.flip);
      const sourceStillExists = yield* fs.exists(sourceDir);
      const archiveExists = yield* fs.exists(path.join(archiveRoot, "source-a"));

      expect(error._tag).toBe("CorpusArchiveMoveUncoveredFileError");
      expect(sourceStillExists).toBe(true);
      expect(archiveExists).toBe(false);
    })
  );

  it.effect(
    "fails archive-move without moving anything when a raw digest mismatches",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-archive-mismatch-test-" });
      const corpusRoot = path.join(root, "corpus");
      const sourceDir = path.join(root, "source-a");
      yield* fs.makeDirectory(sourceDir, { recursive: true });
      yield* fs.writeFileString(path.join(sourceDir, "a.txt"), "alpha");

      yield* salvageCorpus(
        CorpusSalvageOptions.make({
          corpusRoot,
          runLabel: "run-a",
          sources: [sourceSpec("source-a", sourceDir)],
        })
      );
      yield* fs.writeFileString(path.join(corpusRoot, "raw", "run-a", "source-a", "a.txt"), "changed");

      const archiveRoot = path.join(root, "archive");
      const error = yield* archiveMoveCorpus(
        CorpusArchiveMoveOptions.make({
          archiveRoot,
          provenancePaths: [path.join(corpusRoot, "raw", "run-a", "provenance.jsonl")],
          sourcePaths: [sourceDir],
        })
      ).pipe(Effect.flip);
      const sourceStillExists = yield* fs.exists(sourceDir);
      const archiveExists = yield* fs.exists(path.join(archiveRoot, "source-a"));

      expect(error._tag).toBe("CorpusArchiveMoveDigestMismatchError");
      expect(sourceStillExists).toBe(true);
      expect(archiveExists).toBe(false);
    })
  );
});
