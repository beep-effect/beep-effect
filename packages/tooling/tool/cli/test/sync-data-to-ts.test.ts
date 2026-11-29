import * as NodeZlib from "node:zlib";
import { renderRegistryJson } from "@beep/repo-cli/commands/Identity/Registry";
import { syncDataToTsCommand } from "@beep/repo-cli/commands/SyncDataToTs";
import { DEFAULT_JSON_PRETTY_MAX_LENGTH } from "@beep/repo-cli/test/Cli";
import {
  assembleCourtsData,
  assertPinnedArchive,
  classifyVocabularyAliases,
  decodeReportersDbSourceData,
  extractArchiveTextEntries,
  fetchSource,
  formatJson,
  formatTsDocCommentValue,
  ISO3166_AUTH_HEADER_ENV,
  ISO3166_PART1_CSV_URL_ENV,
  ISO3166_PART2_CSV_URL_ENV,
  ISO3166_SOURCE_URL,
  ISO4217_SOURCE_URL,
  makePinnedVocabulariesTarget,
  normalizeJson,
  outputFile,
  parseCsvSource,
  pinnedVocabularyRows,
  preserveIssuedVocabularyRecords,
  projectCourtVocabulary,
  projectReporterVocabulary,
  readPreviousCourtVocabularyForTesting,
  readPreviousReporterVocabularyForTesting,
  renderUnknownJsonModule,
  SyncDataFetchedSource,
  SyncDataTargetMetadata,
  SyncDataTargetProjection,
  SyncDataTargetResult,
  sourceMetadata,
  syncDataTargets,
  syncTargetForTesting,
} from "@beep/repo-cli/test/SyncDataToTs";
import { it } from "@beep/test-runner";
import { A, O } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Hex from "effect/encoding/Hex";
import * as Tar from "effect/encoding/Tar";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { temporaryWorkingDirectory } from "./support/CommandTest.ts";
import type { SyncDataTarget, VocabularyPin } from "@beep/repo-cli/test/SyncDataToTs";

const decodeSyncDataTargetResult = S.decodeEffect(SyncDataTargetResult);
const encodeSyncDataTargetResult = S.encodeEffect(SyncDataTargetResult);
const isSyncDataTargetMetadata = S.is(SyncDataTargetMetadata);
const isSyncDataTargetResult = S.is(SyncDataTargetResult);
const runSyncDataToTsCommand = Command.runWith(syncDataToTsCommand, { version: "0.0.0" });
const CommandTestLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const generatedOutputPath = "packages/foundation/primitive/data/src/generated/iso4217.ts" as const;
const iso3166GeneratedOutputPath = "packages/foundation/primitive/data/src/generated/iso3166.ts" as const;
const iso3166CanonicalOutputPath = "packages/foundation/primitive/data/src/generated/iso3166.data.json" as const;
const csvGeneratedOutputPath = "packages/foundation/primitive/data/src/generated/test-csv.ts" as const;
const csvCanonicalOutputPath = "packages/foundation/primitive/data/src/generated/test-csv.data.json" as const;
const csvFixtureSourceUrl = "https://example.com/test.csv" as const;
const iso3166Part1FixtureSourceUrl = "https://private.example.test/iso3166-1.csv" as const;
const iso3166Part2FixtureSourceUrl = "https://private.example.test/iso3166-2.csv" as const;

const makeFixtureTar = () =>
  Stream.make(Tar.file("fixture.txt", "fixture")).pipe(Stream.pipeThroughChannel(Tar.encode()), Stream.mkUint8Array);

const expectReportedExit = (exit: Exit.Exit<unknown, unknown>, exitCode = 1) => {
  expect(Exit.isFailure(exit)).toBe(true);
  if (Exit.isFailure(exit)) {
    const error = Cause.squash(exit.cause);
    expect(Runtime.getErrorExitCode(error)).toBe(exitCode);
    expect(Runtime.getErrorReported(error)).toBe(false);
  }
};

const iso4217XmlFixture = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<ISO_4217 Pblshd="2026-01-01">
  <CcyTbl>
    <CcyNtry>
      <CtryNm>AMERICAN SAMOA</CtryNm>
      <CcyNm>US Dollar</CcyNm>
      <Ccy>USD</Ccy>
      <CcyNbr>840</CcyNbr>
      <CcyMnrUnts>2</CcyMnrUnts>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>UNITED STATES OF AMERICA (THE)</CtryNm>
      <CcyNm>US Dollar</CcyNm>
      <Ccy>USD</Ccy>
      <CcyNbr>840</CcyNbr>
      <CcyMnrUnts>2</CcyMnrUnts>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>BOND MARKETS UNIT EUROPEAN COMPOSITE UNIT (EURCO)</CtryNm>
      <CcyNm IsFund="true">Bond Markets Unit European Composite Unit (EURCO)</CcyNm>
      <Ccy>XBA</Ccy>
      <CcyNbr>955</CcyNbr>
      <CcyMnrUnts>N.A.</CcyMnrUnts>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>ZIMBABWE</CtryNm>
      <CcyNm>Zimbabwe Gold</CcyNm>
      <Ccy>ZWG</Ccy>
      <CcyNbr>924</CcyNbr>
      <CcyMnrUnts>2</CcyMnrUnts>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>ANTARCTICA</CtryNm>
      <CcyNm>No universal currency</CcyNm>
    </CcyNtry>
  </CcyTbl>
</ISO_4217>
`;

const csvFixture = `code,name,notes
USD,US Dollar,"Used in, multiple countries"
EUR,Euro,"Line 1
Line 2"
`;

const iso3166Part1CsvFixture = `"Alpha-2 code","Alpha-3 code","Numeric code","English short name"
US,USA,840,United States
GB,GBR,826,United Kingdom
CA,CAN,124,Canada
`;

const iso3166Part2CsvFixture = `"Code","Name","Type","Parent subdivision"
US-CA,California,State,
US-NY,New York,State,
GB-ENG,England,Country,
CA-BC,British Columbia,Province,
`;

const makeWebHandlerClient = (handler: (request: Request) => Response) =>
  HttpClient.make((request, url) =>
    Effect.try({
      try: () =>
        HttpClientResponse.fromWeb(
          request,
          handler(new Request(url.toString(), { method: request.method, headers: request.headers }))
        ),
      catch: (cause) =>
        new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, cause }) }),
    })
  );

const makeTextFixtureClient = (sourceUrl: string, content: string, contentType: string) =>
  makeWebHandlerClient((request) =>
    request.url === sourceUrl
      ? new Response(content, {
          status: 200,
          headers: {
            "content-type": contentType,
          },
        })
      : new Response("missing", { status: 404 })
  );

const makeIso4217Client = () => makeTextFixtureClient(ISO4217_SOURCE_URL, iso4217XmlFixture, "application/xml");

const makeCsvFixtureClient = () => makeTextFixtureClient(csvFixtureSourceUrl, csvFixture, "text/csv");

const makeIso3166Client = () =>
  makeWebHandlerClient((request) => {
    const authorized = request.headers.get("authorization") === "Bearer test-token";

    if (!authorized) {
      return new Response("unauthorized", { status: 401 });
    }

    if (request.url === iso3166Part1FixtureSourceUrl) {
      return new Response(iso3166Part1CsvFixture, {
        status: 200,
        headers: { "content-type": "text/csv" },
      });
    }

    if (request.url === iso3166Part2FixtureSourceUrl) {
      return new Response(iso3166Part2CsvFixture, {
        status: 200,
        headers: { "content-type": "text/csv" },
      });
    }

    return new Response("missing", { status: 404 });
  });

const provideIso4217Client = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provideService(HttpClient.HttpClient, makeIso4217Client()));

const provideCsvFixtureClient = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provideService(HttpClient.HttpClient, makeCsvFixtureClient()));

const provideIso3166Client = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provideService(HttpClient.HttpClient, makeIso3166Client()));

const withEnv = <A, E, R>(
  entries: Readonly<Record<string, string>>,
  use: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const current = yield* ConfigProvider.ConfigProvider;
    const testEnv = ConfigProvider.fromEnv({ env: entries });

    return yield* use.pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.orElse(testEnv, current))
    );
  });

const temporaryRepository = Effect.gen(function* () {
  const tmpDir = yield* temporaryWorkingDirectory;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.join(tmpDir, ".git"), { recursive: true });
  return tmpDir;
});

const registeredTarget = Effect.fnUntraced(function* (target: SyncDataTarget) {
  return yield* Effect.acquireRelease(
    Effect.sync(() => {
      const targets = syncDataTargets as unknown as Array<SyncDataTarget>;
      A.appendInPlace(targets, target);
      return targets;
    }),
    (targets) =>
      Effect.sync(() => {
        const index = O.getOrUndefined(A.findFirstIndex(targets, (candidate) => candidate.id === target.id));

        if (index !== undefined) {
          A.spliceInPlace(targets, { start: index, deleteCount: 1 });
        }
      })
  );
});

const readOutputFile = Effect.fn("SyncDataToTsTest.readOutputFile")(function* (outputPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(process.cwd(), outputPath);
  return yield* fs.readFileString(absolutePath);
});

const outputFileExists = Effect.fn("SyncDataToTsTest.outputFileExists")(function* (outputPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.exists(path.join(process.cwd(), outputPath));
});

const writeOutputFile = Effect.fn("SyncDataToTsTest.writeOutputFile")(function* (outputPath: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(process.cwd(), outputPath);
  yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
  yield* fs.writeFileString(absolutePath, content);
});

const readGeneratedFile = readOutputFile(generatedOutputPath);
const generatedFileExists = outputFileExists(generatedOutputPath);
const writeGeneratedFile = (content: string) => writeOutputFile(generatedOutputPath, content);

const csvTarget: SyncDataTarget = {
  ...SyncDataTargetMetadata.make({
    id: "test-csv",
    access: "public",
    description: "Fixture CSV target used to verify sync-data-to-ts CSV parsing.",
    sourceUrls: [csvFixtureSourceUrl],
  }),
  acquire: Effect.gen(function* () {
    const source = yield* fetchSource("test-csv", "fixture-csv", csvFixtureSourceUrl);
    const rows = yield* parseCsvSource("test-csv", source);
    const canonical = yield* normalizeJson("test-csv", {
      columns: rows.columns ?? [],
      rows,
    });

    return SyncDataTargetProjection.make({
      files: [
        outputFile(csvGeneratedOutputPath, formatJson(canonical)),
        outputFile(csvCanonicalOutputPath, formatJson(canonical)),
      ],
      canonicalPath: csvCanonicalOutputPath,
      canonical,
      recordCount: rows.length,
      summary: `${rows.length} csv rows`,
      sources: [sourceMetadata(source, {})],
    });
  }).pipe(Effect.withSpan("SyncDataToTsTest.acquireCsv")),
};

it.layer(CommandTestLayer, { timeout: "30 seconds" })((it) => {
  describe("sync-data-to-ts", { concurrent: false }, () => {
    it("models flat target metadata and command results with schemas", () => {
      const metadata = SyncDataTargetMetadata.make(csvTarget);
      const result = SyncDataTargetResult.make({
        canonicalPatch: [
          { op: "add", path: "/first", value: 1 },
          { op: "remove", path: "/second" },
          { op: "replace", path: "/third", value: "updated" },
        ],
        canonicalPath: csvCanonicalOutputPath,
        changed: true,
        changedFiles: [csvCanonicalOutputPath],
        fileResults: [],
        outputPaths: [csvGeneratedOutputPath, csvCanonicalOutputPath],
        recordCount: 2,
        sources: [],
        sourceUrls: [csvFixtureSourceUrl],
        summary: "2 csv rows",
        targetId: "test-csv",
      });

      expect(isSyncDataTargetMetadata(metadata)).toBe(true);
      expect(metadata.id).toBe(csvTarget.id);
      expect(isSyncDataTargetResult(result)).toBe(true);
    });

    it.effect("round-trips a non-empty result from the real target producer", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          const result = yield* syncTargetForTesting(process.cwd(), "dry-run", csvTarget);
          const encoded = yield* encodeSyncDataTargetResult(result);
          const decoded = yield* decodeSyncDataTargetResult(encoded);

          expect(result.fileResults).toHaveLength(2);
          expect(result.canonicalPatch.length).toBeGreaterThan(0);
          expect(isSyncDataTargetResult(result)).toBe(true);
          expect(isSyncDataTargetResult(decoded)).toBe(true);
          expect(decoded.targetId).toBe(csvTarget.id);
        }).pipe(provideCsvFixtureClient)
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect(
      "reports JSON normalization failures through the typed error channel",
      Effect.fnUntraced(
        function* () {
          const error = yield* Effect.flip(normalizeJson("test-json", { value: 1n }));

          expect(error).toMatchObject({
            _tag: "SyncDataToTsError",
            targetId: "test-json",
          });
          expect(error.message).toContain("Failed to normalize canonical JSON for test-json");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it("escapes generated JSDoc comment metadata", () => {
      const formatted = formatTsDocCommentValue("2026-01-01 */\nexport const injected = true;");

      expect(formatted).toBe("2026-01-01 * / export const injected = true;");
      expect(formatted).not.toContain("*/");
      expect(formatted).not.toContain("\n");
    });

    it("pretty-prints generated data past the terminal pretty-print cap", () => {
      // The checked-in Free Law Project payloads are megabytes wide; capping them the way
      // terminal output is capped would rewrite them as one unreviewable line.
      const rendered = formatJson({ blob: Str.repeat(DEFAULT_JSON_PRETTY_MAX_LENGTH)("x"), ok: true });

      expect(rendered.length).toBeGreaterThan(DEFAULT_JSON_PRETTY_MAX_LENGTH);
      expect(Str.startsWith(`{\n  "blob": "x`)(rendered)).toBe(true);
      expect(Str.endsWith(`",\n  "ok": true\n}\n`)(rendered)).toBe(true);
    });

    it.effect(
      "rejects Free Law Project archives that do not match the pinned digest",
      Effect.fnUntraced(
        function* () {
          const source = SyncDataFetchedSource.make({
            bytes: new Uint8Array(),
            id: "fixture-archive",
            sha256: "actual",
            text: "",
            url: "https://example.test/archive.tar.gz",
          });
          const error = yield* Effect.flip(
            assertPinnedArchive({
              expectedSha256: "expected",
              source,
              targetId: "fixture-target",
            })
          );

          expect(error).toMatchObject({
            _tag: "SyncDataToTsError",
            targetId: "fixture-target",
          });
          expect(error.message).toContain("SHA-256 mismatch");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "accepts Free Law Project archives that match the pinned digest",
      Effect.fnUntraced(
        function* () {
          const source = SyncDataFetchedSource.make({
            bytes: new Uint8Array(),
            id: "fixture-archive",
            sha256: "expected",
            text: "",
            url: "https://example.test/archive.tar.gz",
          });

          const assertPinnedArchive1 = yield* assertPinnedArchive({
            expectedSha256: "expected",
            source,
            targetId: "fixture-target",
          });
          expect(assertPinnedArchive1).toBe(source);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "reads CSV rows through the header, padding short rows and refusing long rows and bad headings",
      Effect.fnUntraced(function* () {
        const csvSource = (text: string) =>
          SyncDataFetchedSource.make({
            bytes: new Uint8Array(),
            id: "fixture-csv",
            sha256: "fixture",
            text,
            url: "https://example.test/fixture.csv",
          });
        const rows = yield* parseCsvSource("fixture-csv", csvSource("﻿code,name\nUS\n\nGB,United Kingdom\n"));
        const headerOnly = yield* parseCsvSource("fixture-csv", csvSource("code,name\n"));
        const empty = yield* parseCsvSource("fixture-csv", csvSource(""));
        const refused = yield* Effect.forEach(
          ["code,name\nUS,USA,840\n", "code,\nUS,\n", "code,code\nUS,USA\n"],
          (text) => Effect.flip(parseCsvSource("fixture-csv", csvSource(text))),
          { concurrency: 1 }
        );

        expect(A.copy(rows)).toStrictEqual([
          { code: "US", name: "" },
          { code: "", name: "" },
          { code: "GB", name: "United Kingdom" },
        ]);
        expect(rows.columns).toStrictEqual(["code", "name"]);
        expect([A.length(headerOnly), headerOnly.columns]).toStrictEqual([0, ["code", "name"]]);
        expect([A.length(empty), empty.columns]).toStrictEqual([0, []]);
        expect(A.map(refused, (error) => error._tag)).toStrictEqual(A.replicate("SyncDataToTsError", 3));
        expect(refused[0]?.message).toContain("Column header mismatch expected: 2 columns got: 3");
      })
    );

    it.effect(
      "extracts an empty selection from a tar archive",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* makeFixtureTar();
          const entries = yield* extractArchiveTextEntries({
            bytes,
            pathSuffixes: [],
            targetId: "fixture-target",
          });

          expect(entries).toEqual({});
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "extracts an archive entry by its root-relative suffix",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* makeFixtureTar();
          const entries = yield* extractArchiveTextEntries({
            bytes,
            pathSuffixes: ["/fixture.txt"],
            targetId: "fixture-target",
          });

          expect(entries).toEqual({ "/fixture.txt": "fixture" });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "reports required entries missing from a tar archive",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* makeFixtureTar();
          const error = yield* extractArchiveTextEntries({
            bytes,
            pathSuffixes: ["/missing.txt"],
            targetId: "fixture-target",
          }).pipe(Effect.flip);

          expect(error.message).toContain("Archive is missing required entries: /missing.txt.");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "refuses an archive that decodes to zero bytes, plain or compressed",
      Effect.fnUntraced(
        function* () {
          for (const bytes of [
            new Uint8Array(0),
            NodeZlib.gzipSync(new Uint8Array(0)),
            NodeZlib.zstdCompressSync(new Uint8Array(0)),
          ]) {
            for (const pathSuffixes of [["fixture.txt"], []]) {
              const error = yield* extractArchiveTextEntries({ bytes, pathSuffixes, targetId: "fixture-target" }).pipe(
                Effect.flip
              );
              expect(error.message).toBe("Failed to extract pinned Free Law Project archive.");
            }
          }
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "extracts an archive entry from a gzip-compressed tar archive",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* makeFixtureTar();
          const entries = yield* extractArchiveTextEntries({
            bytes: NodeZlib.gzipSync(bytes),
            pathSuffixes: ["/fixture.txt"],
            targetId: "fixture-target",
          });

          expect(entries).toEqual({ "/fixture.txt": "fixture" });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "extracts an archive entry from a zstd-compressed tar archive",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* makeFixtureTar();
          const entries = yield* extractArchiveTextEntries({
            bytes: NodeZlib.zstdCompressSync(bytes),
            pathSuffixes: ["fixture.txt"],
            targetId: "fixture-target",
          });

          expect(entries).toEqual({ "fixture.txt": "fixture" });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "refuses a compressed archive that inflates past its decompression ratio bound",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* Stream.make(Tar.file("fixture.txt", new Uint8Array(8 * 1024 * 1024))).pipe(
            Stream.pipeThroughChannel(Tar.encode()),
            Stream.mkUint8Array
          );
          const error = yield* extractArchiveTextEntries({
            bytes: NodeZlib.zstdCompressSync(bytes),
            pathSuffixes: ["/fixture.txt"],
            targetId: "fixture-target",
            errorMessage: "Failed to extract the fixture archive.",
          }).pipe(Effect.flip);

          expect(error).toMatchObject({
            _tag: "SyncDataToTsError",
            message: "Failed to extract the fixture archive.",
            targetId: "fixture-target",
          });
          expect(error.cause).toMatch(/^max decompression ratio exceeded: \d+\.\d{2} > 1000$/);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "reports a duplicate archive entry for one requested suffix",
      Effect.fnUntraced(
        function* () {
          const bytes = yield* Stream.make(
            Tar.file("a/fixture.txt", "first"),
            Tar.file("b/fixture.txt", "second")
          ).pipe(Stream.pipeThroughChannel(Tar.encode()), Stream.mkUint8Array);
          const error = yield* extractArchiveTextEntries({
            bytes,
            pathSuffixes: ["/fixture.txt"],
            targetId: "fixture-target",
          }).pipe(Effect.flip);

          expect(error).toMatchObject({
            message: "Archive contains duplicate entry for /fixture.txt.",
            targetId: "fixture-target",
            file: "b/fixture.txt",
          });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "reports an unreadable archive with the default extraction message",
      Effect.fnUntraced(
        function* () {
          const error = yield* extractArchiveTextEntries({
            bytes: new Uint8Array(512).fill(0x78),
            pathSuffixes: ["/fixture.txt"],
            targetId: "fixture-target",
          }).pipe(Effect.flip);

          expect(error).toMatchObject({
            message: "Failed to extract pinned Free Law Project archive.",
            targetId: "fixture-target",
          });
          expect(error.file).toBeUndefined();
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "decodes all six reporters-db datasets through target-local schemas",
      Effect.fnUntraced(
        function* () {
          const data = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{"Co.":["Company"]}`,
            "/reporters_db/data/journals.json": `{"Example J.":[{"cite_type":"journal","end":null,"examples":[],"name":"Example Journal","regexes":[],"start":null,"variations":[]}]}`,
            "/reporters_db/data/laws.json": `{"Example Code":[{"cite_type":"statute","end":null,"examples":[],"jurisdiction":"Example","name":"Example Code","regexes":[],"start":null,"variations":[]}]}`,
            "/reporters_db/data/regexes.json": `{"full_cite":{"":"$volume $reporter $page"}}`,
            "/reporters_db/data/reporters.json": `{"Ex.":[{"cite_type":"state","editions":{"Ex.":{"end":null,"start":"2000-01-01"}},"mlz_jurisdiction":[],"name":"Example Reporter","variations":{}}]}`,
            "/reporters_db/data/state_abbreviations.json": `{"Ex.":"Example"}`,
          });

          expect(data.caseNameAbbreviations["Co."]).toEqual(["Company"]);
          expect(data.journals["Example J."]?.[0]?.name).toBe("Example Journal");
          expect(data.laws["Example Code"]?.[0]?.jurisdiction).toBe("Example");
          expect(data.regexes).toMatchObject({ full_cite: { "": "$volume $reporter $page" } });
          expect(data.reporters["Ex."]?.[0]?.editions["Ex."]?.start).toBe("2000-01-01");
          expect(data.stateAbbreviations["Ex."]).toBe("Example");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "reports a reporters-db dataset missing from the extracted entries as a typed error",
      Effect.fnUntraced(
        function* () {
          const error = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{}`,
            "/reporters_db/data/journals.json": `{}`,
            "/reporters_db/data/laws.json": `{}`,
            "/reporters_db/data/regexes.json": `{}`,
            "/reporters_db/data/state_abbreviations.json": `{}`,
          }).pipe(Effect.flip);

          expect(error).toMatchObject({
            _tag: "SyncDataToTsError",
            message: 'Missing archive entry "/reporters_db/data/reporters.json".',
            targetId: "reporters-db",
            file: "/reporters_db/data/reporters.json",
          });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it("separates unique aliases from context-required abbreviation reuse", () => {
      const classified = classifyVocabularyAliases([
        ["first", "First Reporter", ["Unique First", "Reused Rep."]],
        ["second", "Second Reporter", ["Unique Second", "Reused Rep."]],
      ]);

      expect(classified).toStrictEqual([
        ["first", ["Unique First"], [["Reused Rep.", "First Reporter"]]],
        ["second", ["Unique Second"], [["Reused Rep.", "Second Reporter"]]],
      ]);
    });

    it("preserves removed issued identities and never resurrects historical tombstones", () => {
      type FixtureVocabularyRecord = {
        readonly id: string;
        readonly lineageKey: string;
        readonly status: "active" | "tombstone";
        readonly successorId: string | null;
      };
      const previous: ReadonlyArray<FixtureVocabularyRecord> = [
        {
          id: "historical",
          lineageKey: "historical-lineage",
          status: "tombstone",
          successorId: "historical-successor",
        },
        { id: "removed", lineageKey: "replacement-lineage", status: "active", successorId: null },
      ];
      const current: ReadonlyArray<FixtureVocabularyRecord> = [
        { id: "historical", lineageKey: "historical-lineage", status: "active", successorId: null },
        { id: "replacement", lineageKey: "replacement-lineage", status: "active", successorId: null },
      ];
      const reconciled = preserveIssuedVocabularyRecords(
        previous,
        current,
        (issued, regenerated) => (issued.status === "tombstone" ? issued : regenerated),
        (issued, successorId): FixtureVocabularyRecord => ({
          id: issued.id,
          lineageKey: issued.lineageKey,
          status: "tombstone",
          successorId,
        })
      );

      expect(reconciled).toStrictEqual([
        previous[0],
        current[1],
        {
          ...previous[1],
          status: "tombstone",
          successorId: "replacement",
        },
      ]);
    });

    it.effect(
      "assembles courts-db templates and inherits only missing parent fields",
      Effect.fnUntraced(
        function* () {
          const courts = yield* assembleCourtsData(
            `[
          {
            "citation_string": "Parent",
            "dates": [{ "end": null, "start": "2000-01-01" }],
            "examples": [],
            "id": "parent",
            "level": "gjc",
            "location": "Example",
            "name": "Parent Court",
            "regex": ["Parent"],
            "system": "state",
            "type": "trial"
          },
          {
            "citation_string": "",
            "examples": [],
            "id": "child",
            "level": null,
            "name": "Child Court",
            "parent": "parent",
            "regex": ["\${county} \${places} \${1-2} $$ $county"],
            "system": "state"
          }
        ]`,
            `{"county":"County"}`,
            { places: "North\nSouth\n" },
            `ordinals = [
          "first",
          "second",
        ]`
          );

          expect(courts[1]).toMatchObject({
            dates: [{ end: null, start: "2000-01-01" }],
            location: "Example",
            type: "trial",
            regex: ["County (North|South) ((first)|(second)) $ County"],
          });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "rejects unresolved courts-db template variables",
      Effect.fnUntraced(
        function* () {
          const error = yield* Effect.flip(
            assembleCourtsData(
              `[
            {
              "citation_string": "",
              "dates": [{ "end": null, "start": null }],
              "examples": [],
              "id": "missing-variable",
              "level": null,
              "location": "Example",
              "name": "Missing Variable",
              "regex": ["\${missing}"],
              "system": "state",
              "type": null
            }
          ]`,
              `{}`,
              {},
              `ordinals = [
            "first",
          ]`
            )
          );

          expect(error.message).toContain("Unresolved template variables");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "rejects courts-db utilities without the pinned ordinals declaration",
      Effect.fnUntraced(
        function* () {
          const error = yield* Effect.flip(assembleCourtsData(`[]`, `{}`, {}, `# ordinals missing`));
          expect(error.message).toContain("Could not find the ordinals array");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "rejects duplicate assembled court identifiers",
      Effect.fnUntraced(
        function* () {
          const court = `{"citation_string":"Fixture","dates":[],"examples":[],"id":"duplicate","level":null,"location":"Example","name":"Fixture","regex":[],"system":"state","type":null}`;
          const error = yield* Effect.flip(
            assembleCourtsData(
              `[${court},${court}]`,
              `{}`,
              {},
              `ordinals = [
          "first",
        ]`
            )
          );
          expect(error.message).toContain("duplicate court identifiers");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "projects assembled courts into stable vocabulary records and retains issued tombstones",
      Effect.fnUntraced(
        function* () {
          const courts = yield* assembleCourtsData(
            `[{"citation_string":"Fixture Ct.","dates":[],"examples":[],"id":"fixture-court","level":null,"location":"Example","name":"Fixture Court","name_abbreviation":"Fixture Ct.","regex":[],"system":"state","type":null}]`,
            `{}`,
            {},
            `ordinals = [
          "first",
        ]`
          );
          const current = yield* projectCourtVocabulary(courts, []);
          const historical = [{ ...current[0]!, status: "tombstone" as const }];
          const preservedHistorical = yield* projectCourtVocabulary(courts, historical);
          const retained = yield* projectCourtVocabulary([], current);

          expect(current).toMatchObject([
            {
              id: "fixture-court",
              semanticKey: "court:fixture-court",
              aliases: ["Fixture Court", "Fixture Ct."],
              status: "active",
            },
          ]);
          expect(preservedHistorical).toStrictEqual(historical);
          expect(retained).toMatchObject([{ id: "fixture-court", status: "tombstone", successorId: null }]);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "projects reused court and reporter aliases with disambiguating context",
      Effect.fnUntraced(
        function* () {
          const courts = yield* assembleCourtsData(
            `[
          {"citation_string":"Shared","dates":[],"examples":[],"id":"first","level":null,"location":"One","name":"First Court","regex":[],"system":"state","type":null},
          {"citation_string":"Shared","dates":[],"examples":[],"id":"second","level":null,"location":"Two","name":"Second Court","regex":[],"system":"state","type":null}
        ]`,
            `{}`,
            {},
            `ordinals = [
          "first",
        ]`
          );
          const courtVocabulary = yield* projectCourtVocabulary(courts, []);
          const reporterData = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{}`,
            "/reporters_db/data/journals.json": `{}`,
            "/reporters_db/data/laws.json": `{}`,
            "/reporters_db/data/regexes.json": `{}`,
            "/reporters_db/data/reporters.json": `{"Shared":[{"cite_type":"state","editions":{},"mlz_jurisdiction":[],"name":"First Reporter","variations":{}},{"cite_type":"federal","editions":{},"mlz_jurisdiction":[],"name":"Second Reporter","variations":{}}]}`,
            "/reporters_db/data/state_abbreviations.json": `{}`,
          });
          const reporterVocabulary = yield* projectReporterVocabulary(reporterData.reporters, []);

          expect(courtVocabulary).toHaveLength(2);
          expect(reporterVocabulary).toHaveLength(2);
          expect(
            A.map(courtVocabulary, ({ id, semanticKey, contextualAliases }) => ({ id, semanticKey, contextualAliases }))
          ).toEqual(
            expect.arrayContaining([
              {
                id: "first",
                semanticKey: "court:first",
                contextualAliases: [{ alias: "Shared", context: "One: First Court" }],
              },
              {
                id: "second",
                semanticKey: "court:second",
                contextualAliases: [{ alias: "Shared", context: "Two: Second Court" }],
              },
            ])
          );
          expect(
            A.map(reporterVocabulary, ({ id, semanticKey, contextualAliases }) => ({
              id,
              semanticKey,
              contextualAliases,
            }))
          ).toEqual(
            expect.arrayContaining([
              {
                id: "reporter:1bde066d21114aebbc288a9c",
                semanticKey: "Shared\u001fstate\u001fFirst Reporter",
                contextualAliases: [{ alias: "Shared", context: "First Reporter; cite-type=state; editions=" }],
              },
              {
                id: "reporter:c5c83b9042036ff662faa572",
                semanticKey: "Shared\u001ffederal\u001fSecond Reporter",
                contextualAliases: [{ alias: "Shared", context: "Second Reporter; cite-type=federal; editions=" }],
              },
            ])
          );
          expect(A.every(courtVocabulary, ({ contextualAliases }) => contextualAliases.length === 1)).toBe(true);
          expect(A.every(reporterVocabulary, ({ contextualAliases }) => contextualAliases.length === 1)).toBe(true);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "projects reporters into deterministic vocabulary identities and retains issued tombstones",
      Effect.fnUntraced(
        function* () {
          const data = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{"Co.":["Company"]}`,
            "/reporters_db/data/journals.json": `{}`,
            "/reporters_db/data/laws.json": `{}`,
            "/reporters_db/data/regexes.json": `{}`,
            "/reporters_db/data/reporters.json": `{"Ex.":[{"cite_type":"state","editions":{"Ex.":{"end":null,"start":"2000-01-01"}},"mlz_jurisdiction":["us"],"name":"Example Reporter","variations":{"Example":"Ex."}}]}`,
            "/reporters_db/data/state_abbreviations.json": `{}`,
          });
          const current = yield* projectReporterVocabulary(data.reporters, []);
          const repeated = yield* projectReporterVocabulary(data.reporters, current);
          const historical = [{ ...current[0]!, status: "tombstone" as const }];
          const preservedHistorical = yield* projectReporterVocabulary(data.reporters, historical);
          const retained = yield* projectReporterVocabulary({}, current);

          expect(repeated).toStrictEqual(current);
          expect(preservedHistorical).toStrictEqual(historical);
          expect(current[0]).toMatchObject({
            primaryAbbreviation: "Ex.",
            semanticKey: "Ex.\u001fstate\u001fExample Reporter",
            aliases: ["Ex.", "Example"],
            status: "active",
          });
          expect(retained).toMatchObject([{ id: current[0]?.id, status: "tombstone", successorId: null }]);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect(
      "rejects colliding stable reporter identifiers",
      Effect.fnUntraced(
        function* () {
          const data = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{}`,
            "/reporters_db/data/journals.json": `{}`,
            "/reporters_db/data/laws.json": `{}`,
            "/reporters_db/data/regexes.json": `{}`,
            "/reporters_db/data/reporters.json": `{"Ex.":[{"cite_type":"state","editions":{},"mlz_jurisdiction":[],"name":"First Reporter","variations":{}},{"cite_type":"federal","editions":{},"mlz_jurisdiction":[],"name":"Second Reporter","variations":{}}]}`,
            "/reporters_db/data/state_abbreviations.json": `{}`,
          });
          const error = yield* Effect.flip(
            projectReporterVocabulary(data.reporters, [], () => Effect.succeed("reporter-collision"))
          );

          expect(error.message).toContain("hash collision");
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect("reads missing and checked-in vocabulary artifacts for identity reconciliation", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          const readPreviousCourtVocabularyForTesting2 = yield* readPreviousCourtVocabularyForTesting();
          expect(readPreviousCourtVocabularyForTesting2).toStrictEqual([]);
          const readPreviousReporterVocabularyForTesting3 = yield* readPreviousReporterVocabularyForTesting();
          expect(readPreviousReporterVocabularyForTesting3).toStrictEqual([]);

          const courts = yield* assembleCourtsData(
            `[{"citation_string":"Fixture Ct.","dates":[],"examples":[],"id":"fixture-court","level":null,"location":"Example","name":"Fixture Court","regex":[],"system":"state","type":null}]`,
            `{}`,
            {},
            `ordinals = [
            "first",
          ]`
          );
          const courtRecords = yield* projectCourtVocabulary(courts, []);
          const reporters = yield* decodeReportersDbSourceData({
            "/reporters_db/data/case_name_abbreviations.json": `{}`,
            "/reporters_db/data/journals.json": `{}`,
            "/reporters_db/data/laws.json": `{}`,
            "/reporters_db/data/regexes.json": `{}`,
            "/reporters_db/data/reporters.json": `{"Ex.":[{"cite_type":"state","editions":{},"mlz_jurisdiction":[],"name":"Example Reporter","variations":{}}]}`,
            "/reporters_db/data/state_abbreviations.json": `{}`,
          });
          const reporterRecords = yield* projectReporterVocabulary(reporters.reporters, []);
          yield* writeOutputFile(
            "packages/law-practice/domain/src/internal/generated/free-law-project/courts-vocabulary.data.json",
            formatJson({ records: courtRecords })
          );
          yield* writeOutputFile(
            "packages/law-practice/domain/src/internal/generated/free-law-project/reporters-vocabulary.data.json",
            formatJson({ records: reporterRecords })
          );

          const readPreviousCourtVocabularyForTesting4 = yield* readPreviousCourtVocabularyForTesting();
          expect(readPreviousCourtVocabularyForTesting4).toStrictEqual(courtRecords);
          const readPreviousReporterVocabularyForTesting5 = yield* readPreviousReporterVocabularyForTesting();
          expect(readPreviousReporterVocabularyForTesting5).toStrictEqual(reporterRecords);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it("renders internal generated data through Effect Schema", () => {
      const rendered = renderUnknownJsonModule({
        exportName: "FixtureData",
        refreshCommand: "bun run fixture",
        value: { value: "quoted" },
      });

      expect(rendered).toContain('import * as S from "effect/Schema"');
      expect(rendered).toContain("const decodeJson = S.decodeUnknownResult(S.fromJsonString(S.Unknown))");
      expect(rendered).toContain("Result.getOrThrow");
      expect(rendered).toContain("export const FixtureData: unknown");
      expect(rendered).not.toContain("JSON.parse");
    });

    it.effect("writes the generated ISO 4217 module in write mode", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* runSyncDataToTsCommand(["--target", "iso4217"]);

          const content = yield* readGeneratedFile;
          const logs = yield* TestConsole.logLines;

          expect(content).toContain(`export const CurrencyCodeDataPublished = "2026-01-01" as const;`);
          expect(content).toContain(`code: "USD"`);
          expect(content).toContain(`digits: 0`);
          expect(content).toContain(`currency: "Zimbabwe Gold"`);
          expect(content).toContain(`"American Samoa"`);
          expect(content).toContain(`"United States Of America (The)"`);
          expect(content).not.toContain("No universal currency");
          expect(logs).toContain(
            "sync-data-to-ts: updated iso4217 -> packages/foundation/primitive/data/src/generated/iso4217.ts (3 currency entries published 2026-01-01)"
          );
          expect(process.exitCode ?? 0).toBe(0);
        }).pipe(provideIso4217Client)
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("does not write files in dry-run mode", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* runSyncDataToTsCommand(["--target", "iso4217", "--dry-run"]);

          const exists = yield* generatedFileExists;
          const logs = yield* TestConsole.logLines;

          expect(exists).toBe(false);
          expect(logs).toContain(
            "sync-data-to-ts: would update iso4217 -> packages/foundation/primitive/data/src/generated/iso4217.ts (3 currency entries published 2026-01-01)"
          );
          expect(process.exitCode ?? 0).toBe(0);
        }).pipe(provideIso4217Client)
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("fails check mode on drift without modifying the file", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* writeGeneratedFile("stale-content\n");

          const exit = yield* Effect.exit(runSyncDataToTsCommand(["--target", "iso4217", "--check"]));

          const content = yield* readGeneratedFile;
          const errors = yield* TestConsole.errorLines;

          expectReportedExit(exit);
          expect(content).toBe("stale-content\n");
          expect(errors).toContain(
            'sync-data-to-ts: Detected drift in 1 target(s): iso4217. Run "bun run beep sync-data-to-ts --all" to refresh generated files.'
          );
        }).pipe(provideIso4217Client)
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("becomes a no-op when the generated file is already current", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* runSyncDataToTsCommand(["--target", "iso4217"]);
          yield* runSyncDataToTsCommand(["--target", "iso4217"]);

          const logs = yield* TestConsole.logLines;

          expect(logs).toContain("sync-data-to-ts: wrote 0 of 1 target(s)");
          expect(process.exitCode ?? 0).toBe(0);
        }).pipe(provideIso4217Client)
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("parses CSV targets with the canonical @beep/schema CSV implementation", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* runSyncDataToTsCommand(["--target", "test-csv"]);

          const content = yield* readOutputFile(csvGeneratedOutputPath);
          const sidecar = yield* readOutputFile(csvCanonicalOutputPath);

          expect(content).toContain(`"columns": [`);
          expect(content).toContain(`"code": "USD"`);
          expect(content).toContain(`"notes": "Used in, multiple countries"`);
          expect(content).toContain(`"notes": "Line 1\\nLine 2"`);
          expect(sidecar).toBe(content);
          expect(process.exitCode ?? 0).toBe(0);
        }).pipe(provideCsvFixtureClient)
      ).pipe(
        (effect) => Effect.andThen(registeredTarget(csvTarget), effect),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );

    it.effect("writes the authenticated ISO 3166 module without leaking private source URLs", () =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          yield* runSyncDataToTsCommand(["--target", "iso3166"]);

          const content = yield* readOutputFile(iso3166GeneratedOutputPath);
          const sidecar = yield* readOutputFile(iso3166CanonicalOutputPath);
          const logs = yield* TestConsole.logLines;

          expect(content).toContain(`alpha2: "US"`);
          expect(content).toContain(`alpha3: "USA"`);
          expect(content).toContain(`flagEmoji: "🇺🇸"`);
          expect(content).toContain(`code: "US-CA"`);
          expect(content).toContain(`type: "State"`);
          expect(content).toContain(ISO3166_SOURCE_URL);
          expect(content).not.toContain(iso3166Part1FixtureSourceUrl);
          expect(content).not.toContain(iso3166Part2FixtureSourceUrl);
          expect(sidecar).not.toContain(iso3166Part1FixtureSourceUrl);
          expect(sidecar).not.toContain(iso3166Part2FixtureSourceUrl);
          expect(logs).toContain(
            "sync-data-to-ts: updated iso3166 -> packages/foundation/primitive/data/src/generated/iso3166.ts (3 country entries and 4 subdivision entries)"
          );
          expect(process.exitCode ?? 0).toBe(0);
        }).pipe(provideIso3166Client)
      ).pipe(
        (effect) =>
          withEnv(
            {
              [ISO3166_PART1_CSV_URL_ENV]: iso3166Part1FixtureSourceUrl,
              [ISO3166_PART2_CSV_URL_ENV]: iso3166Part2FixtureSourceUrl,
              [ISO3166_AUTH_HEADER_ENV]: "Authorization: Bearer test-token",
            },
            effect
          ),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );
  });
});

const fixtureTurtle = `@prefix ex: <https://example.test/ns#> .
<https://example.test/ns> a owl:Ontology ; owl:versionInfo "1.0.0" .
ex:Thing a owl:Class ;
  rdfs:label "Thing" .
ex:related
    a owl:AnnotationProperty, owl:ObjectProperty ;
  rdfs:domain ex:Thing .
ex:functional a owl:FunctionalProperty .
ex:block
  rdfs:label "Block" ;
  a ex:Custom .
ex:inverse owl:inverseOf ex:related .
ex:untyped rdfs:label "Untyped" ;
  rdfs:comment "Not typed" .
ex:later a owl:Class .
`;
const fixtureRdfXml = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="#Concept">
    <rdf:type rdf:resource="http://www.w3.org/2002/07/owl#Class"/>
  </rdf:Description>
  <rdf:Description rdf:about="#broader">
    <rdf:type rdf:resource="http://www.w3.org/1999/02/22-rdf-syntax-ns#Property"/>
  </rdf:Description>
  <rdf:Description rdf:about="#untyped">
    <rdfs:label>untyped</rdfs:label>
  </rdf:Description>
  <owl:Class rdf:about="https://example.test/sk#Scheme"/>
</rdf:RDF>
`;
const fixtureSpec = `<html><title>Fixture Datatypes</title>
<section id="datatypes"><table><tr><td><code>dt:string</code></td></tr></table></section>
<section id="other"><code>dt:integer</code></section>
<h2 id="index">Index</h2><table><tr><td><code><a href="#boolean">dt:boolean</a></code></td></tr></table>
<h2 id="after"><code>dt:date</code></h2></html>
`;
const fixtureOpenTurtle = `@prefix ex: <https://example.test/ns#> .
ex:open a owl:Class`;
const fixtureOpenSpec = `<html><title>Fixture Datatypes</title>
<section id="open"><code>dt:open</code>`;
const fixtureTexts: Record<string, string> = {
  "https://example.test/ex.ttl": fixtureTurtle,
  "https://example.test/sk.rdf": fixtureRdfXml,
  "https://example.test/dt.html": fixtureSpec,
  "https://example.test/open.ttl": fixtureOpenTurtle,
  "https://example.test/open.html": fixtureOpenSpec,
};

const fixtureSha256 = Effect.fn("fixtureSha256")(function* (text: string) {
  const crypto = yield* Digest.Digest;
  const digest = yield* crypto.digest(Digest.sha256, new TextEncoder().encode(text));
  return Hex.encode(digest);
});

type FixturePin = typeof VocabularyPin.Encoded;

const fixturePins = Effect.fn("fixturePins")(function* () {
  const ex = yield* fixtureSha256(fixtureTurtle);
  const sk = yield* fixtureSha256(fixtureRdfXml);
  const dt = yield* fixtureSha256(fixtureSpec);
  const base = {
    revision: { kind: "retrievedSnapshot", retrievedOn: "2026-11-19" },
    license: "CC-BY-4.0",
    attribution: "Fixture vocabulary.",
    version: "1.0.0",
  } as const;
  const dtPin: FixturePin = {
    ...base,
    prefix: "dt",
    namespace: "https://example.test/dt#",
    location: "https://example.test/dt.html",
    sha256: dt,
    markers: ["<title>Fixture Datatypes</title>"],
    declaration: { _tag: "SpecDocument", section: "datatypes", curiePrefix: "dt" },
    terms: ["string"],
  };
  const exPin: FixturePin = {
    ...base,
    prefix: "ex",
    namespace: "https://example.test/ns#",
    location: "https://example.test/ex.ttl",
    sha256: ex,
    markers: ["@prefix ex: <https://example.test/ns#> ."],
    declaration: { _tag: "Turtle", subjectPrefix: "ex:" },
    terms: ["related", "Thing"],
  };
  const skPin: FixturePin = {
    ...base,
    prefix: "sk",
    namespace: "https://example.test/sk#",
    location: "https://example.test/sk.rdf",
    sha256: sk,
    markers: [],
    declaration: { _tag: "RdfXml" },
    terms: ["broader", "Concept"],
  };
  return { dt: dtPin, ex: exPin, sk: skPin };
});

const fixtureClient = makeWebHandlerClient((request) => new Response(fixtureTexts[request.url] ?? "missing"));

const acquireFixture = (rows: ReadonlyArray<typeof VocabularyPin.Encoded>) =>
  makePinnedVocabulariesTarget(rows).acquire.pipe(Effect.provideService(HttpClient.HttpClient, fixtureClient));

const exShardPath = "packages/foundation/modeling/identity/registry/namespaces/ex.json";

it.layer(CommandTestLayer, { timeout: "30 seconds" })("pinned vocabulary acquisition", (it) => {
  it.effect("pins the twenty-one namespaces at digest-held sources and rejects byte drift", () =>
    Effect.gen(function* () {
      const target = O.getOrThrow(A.findFirst(syncDataTargets, (entry) => entry.id === "pinned-vocabularies"));
      expect(A.map(pinnedVocabularyRows, (row) => row.prefix)).toStrictEqual([
        "as",
        "cito",
        "dcat",
        "dcterms",
        "deo",
        "doco",
        "fabio",
        "gufo",
        "nif",
        "np",
        "oa",
        "owl",
        "prov",
        "rdf",
        "rdfs",
        "schema",
        "semapv",
        "sh",
        "skos",
        "void",
        "xsd",
      ]);
      expect(target.sourceUrls).toHaveLength(21);
      for (const url of target.sourceUrls) {
        expect(url).toMatch(
          /^https:\/\/(?:raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\/|www\.w3\.org\/|www\.dublincore\.org\/)/u
        );
      }
      const error = yield* target.acquire.pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          makeWebHandlerClient(() => new Response("altered pinned content"))
        ),
        Effect.flip
      );
      expect(error._tag).toBe("SyncDataToTsError");
      expect(error.message).toContain("does not match the immutable pin");
    })
  );

  it.effect("proves each declaration format and writes the shards and the pins", () =>
    Effect.gen(function* () {
      const { dt, ex, sk } = yield* fixturePins();
      const projection = yield* acquireFixture([dt, ex, sk]);
      expect(projection.recordCount).toBe(5);
      expect(A.map(projection.files, (file) => file.path)).toStrictEqual([
        "packages/foundation/modeling/identity/registry/namespaces/dt.json",
        "packages/foundation/modeling/identity/registry/namespaces/ex.json",
        "packages/foundation/modeling/identity/registry/namespaces/sk.json",
        "packages/foundation/modeling/rdf/src/Vocab/generated/NamespacePins.data.ts",
        "packages/foundation/modeling/rdf/src/Vocab/generated/namespace-pins.data.json",
      ]);
      const shard = O.getOrThrow(A.head(projection.files));
      expect(shard.content).toContain('"terms": ["string"]');
      const exShard = O.getOrThrow(A.get(projection.files, 1));
      expect(exShard.content).toContain('"terms": ["Thing", "related"]');
      const termsDigest = yield* fixtureSha256("Thing\nrelated");
      const canonical = O.getOrThrow(A.last(projection.files));
      expect(canonical.content).toContain(`"termsDigest": "sha256:${termsDigest}"`);
      expect(canonical.content).toContain('"license": "CC-BY-4.0"');
      const pinModule = O.getOrThrow(A.get(projection.files, 3));
      expect(pinModule.content).toContain("export const NamespacePinRows = [");
    })
  );

  it.effect("refuses an artifact missing a pinned metadata marker", () =>
    Effect.gen(function* () {
      const { dt, ex, sk } = yield* fixturePins();
      const error = yield* acquireFixture([dt, { ...ex, markers: ["owl:versionIRI <absent>"] }, sk]).pipe(Effect.flip);
      expect(error.message).toContain("ex: pinned artifact metadata is missing: owl:versionIRI <absent>");
    })
  );

  it.effect("refuses a curated term the artifact does not declare, in every format", () =>
    Effect.gen(function* () {
      const { dt, ex, sk } = yield* fixturePins();
      const turtle = yield* acquireFixture([{ ...ex, terms: ["Thing", "Missing"] }]).pipe(Effect.flip);
      expect(turtle.message).toContain("ex: curated terms have no declaration in the artifact: Missing");
      const metacharacter = yield* acquireFixture([{ ...ex, terms: ["Th.ng"] }]).pipe(Effect.flip);
      expect(metacharacter.message).toContain("ex: curated terms have no declaration in the artifact: Th.ng");
      const rdfXmlMetacharacter = yield* acquireFixture([{ ...sk, terms: ["Con.ept"] }]).pipe(Effect.flip);
      expect(rdfXmlMetacharacter.message).toContain("sk: curated terms have no declaration in the artifact: Con.ept");
      const rdfXml = yield* acquireFixture([{ ...sk, terms: ["Concept", "narrower"] }]).pipe(Effect.flip);
      expect(rdfXml.message).toContain("sk: curated terms have no declaration in the artifact: narrower");
      const spec = yield* acquireFixture([{ ...dt, terms: ["integer"] }]).pipe(Effect.flip);
      expect(spec.message).toContain("dt: curated terms have no declaration in the artifact: integer");
      const absentSection = yield* acquireFixture([
        { ...dt, declaration: { _tag: "SpecDocument", section: "absent", curiePrefix: "dt" } },
      ]).pipe(Effect.flip);
      expect(absentSection.message).toContain("dt: curated terms have no declaration in the artifact: string");
    })
  );

  it.effect("accepts a typed statement block, an inverse property, a typed node and a heading section", () =>
    Effect.gen(function* () {
      const { dt, ex, sk } = yield* fixturePins();
      const projection = yield* acquireFixture([
        { ...dt, declaration: { _tag: "SpecDocument", section: "index", curiePrefix: "dt" }, terms: ["boolean"] },
        { ...ex, terms: ["block", "inverse", "later"] },
        { ...sk, terms: ["Concept", "Scheme"] },
      ]);
      const shards = A.map(A.take(projection.files, 3), (file) => file.content);
      expect(shards[0]).toContain('"terms": ["boolean"]');
      expect(shards[1]).toContain('"terms": ["block", "inverse", "later"]');
      expect(shards[2]).toContain('"terms": ["Concept", "Scheme"]');
    })
  );

  it.effect("refuses an untyped subject and a term past the section's heading", () =>
    Effect.gen(function* () {
      const { dt, ex, sk } = yield* fixturePins();
      const turtle = yield* acquireFixture([{ ...ex, terms: ["untyped"] }]).pipe(Effect.flip);
      expect(turtle.message).toContain("ex: curated terms have no declaration in the artifact: untyped");
      const rdfXml = yield* acquireFixture([{ ...sk, terms: ["untyped"] }]).pipe(Effect.flip);
      expect(rdfXml.message).toContain("sk: curated terms have no declaration in the artifact: untyped");
      const spec = yield* acquireFixture([
        { ...dt, declaration: { _tag: "SpecDocument", section: "index", curiePrefix: "dt" }, terms: ["date"] },
      ]).pipe(Effect.flip);
      expect(spec.message).toContain("dt: curated terms have no declaration in the artifact: date");
    })
  );

  it.effect("reads an unterminated last Turtle block and an unclosed last section to the artifact's end", () =>
    Effect.gen(function* () {
      const { dt, ex } = yield* fixturePins();
      const openSpecDigest = yield* fixtureSha256(fixtureOpenSpec);
      const openTurtleDigest = yield* fixtureSha256(fixtureOpenTurtle);
      const projection = yield* acquireFixture([
        {
          ...dt,
          location: "https://example.test/open.html",
          sha256: openSpecDigest,
          declaration: { _tag: "SpecDocument", section: "open", curiePrefix: "dt" },
          terms: ["open"],
        },
        { ...ex, location: "https://example.test/open.ttl", sha256: openTurtleDigest, terms: ["open"] },
      ]);
      const shards = A.map(A.take(projection.files, 2), (file) => file.content);
      expect(shards[0]).toContain('"terms": ["open"]');
      expect(shards[1]).toContain('"terms": ["open"]');
    })
  );

  it.effect("accepts an OWL functional property declaration", () =>
    Effect.gen(function* () {
      const { ex } = yield* fixturePins();
      const projection = yield* acquireFixture([{ ...ex, terms: ["functional"] }]);
      const shard = O.getOrThrow(A.head(projection.files));
      expect(shard.content).toContain('"terms": ["functional"]');
    })
  );

  it.effect("refuses malformed pin rows and an invalid license", () =>
    Effect.gen(function* () {
      const { dt } = yield* fixturePins();
      const malformed = yield* acquireFixture([{ ...dt, sha256: "not-a-digest" }]).pipe(Effect.flip);
      expect(malformed.message).toContain("Failed to decode the pinned vocabulary rows");
      const license = yield* acquireFixture([{ ...dt, license: "Not A License" }]).pipe(Effect.flip);
      expect(license.message).toContain("Failed to validate the namespace pins and registry shards");
    })
  );

  it.effect("carries a shard's hand-authored bindings and deprecations through a sync", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      const { ex } = yield* fixturePins();
      const handAuthored = {
        namespace: { prefix: "ex", iri: "https://example.test/ns#" },
        terms: ["Retired", "Thing"],
        bindings: [{ code: "@beep/fixture/Thing", local: "Thing", since: "1.0.0" }],
        deprecations: [{ term: "https://example.test/ns#Retired", since: "1.1.0", replacement: "Thing" }],
      };
      yield* writeOutputFile(exShardPath, formatJson(handAuthored));
      const projection = yield* acquireFixture([ex]);
      const shard = O.getOrThrow(A.findFirst(projection.files, (file) => file.path === exShardPath));
      expect(shard.content).toBe(renderRegistryJson({ ...handAuthored, terms: ["Thing", "related"] }));
      yield* writeOutputFile(exShardPath, shard.content);
      const second = yield* acquireFixture([ex]);
      const rerun = O.getOrThrow(A.findFirst(second.files, (file) => file.path === exShardPath));
      expect(rerun.content).toBe(shard.content);
    })
  );

  it.effect("writes a shard that does not exist yet with empty rows", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      const { ex } = yield* fixturePins();
      const projection = yield* acquireFixture([ex]);
      const shard = O.getOrThrow(A.findFirst(projection.files, (file) => file.path === exShardPath));
      expect(shard.content).toBe(
        renderRegistryJson({
          namespace: { prefix: "ex", iri: "https://example.test/ns#" },
          terms: ["Thing", "related"],
          bindings: [],
          deprecations: [],
        })
      );
    })
  );

  it.effect("fails typed on a malformed existing shard instead of overwriting it", () =>
    Effect.gen(function* () {
      yield* temporaryRepository;
      const { ex } = yield* fixturePins();
      const malformed = formatJson({
        namespace: { prefix: "ex", iri: "https://example.test/ns#" },
        terms: ["Thing"],
        bindings: [],
        deprecations: [{ term: "https://example.test/ns#Retired", since: "not-a-version" }],
      });
      yield* writeOutputFile(exShardPath, malformed);
      const error = yield* acquireFixture([ex]).pipe(Effect.flip);
      expect(error._tag).toBe("SyncDataToTsError");
      expect(error.file).toBe(exShardPath);
      expect(error.message).toContain("ex: the existing registry shard is not a valid RegistryShard");
      const unparsable = yield* writeOutputFile(exShardPath, "{ not json").pipe(
        Effect.andThen(acquireFixture([ex])),
        Effect.flip
      );
      expect(unparsable.message).toContain("ex: the existing registry shard is not a valid RegistryShard");
      const kept = yield* readOutputFile(exShardPath);
      expect(kept).toBe("{ not json");
    })
  );
});

it.layer(CommandTestLayer)("registry term modules", (it) => {
  it.effect("projects every registry namespace module with its pin header", () =>
    Effect.gen(function* () {
      const target = O.getOrThrow(A.findFirst(syncDataTargets, (entry) => entry.id === "vocab-terms"));
      const projection = yield* target.acquire.pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          makeWebHandlerClient(() => new Response("offline"))
        )
      );
      const prov = O.getOrThrow(A.findFirst(projection.files, (file) => Str.endsWith("/Prov.terms.ts")(file.path)));
      expect(prov.content).toContain("export const PROV_NAMESPACE = RegistryVocab.prov.iri;");
      expect(prov.content).toContain(
        "Pinned source: https://www.w3.org/ns/prov-o-20130430 (datedSnapshot:2013-04-30)."
      );
      const unpinned = A.filter(
        projection.files,
        (file) => Str.endsWith(".terms.ts")(file.path) && !Str.includes("Pinned source:")(file.content)
      );
      expect(A.map(unpinned, (file) => file.path)).toStrictEqual([]);
      expect(A.length(projection.files)).toBe(17);
      expect(projection.canonicalPath).toBe(
        "packages/foundation/modeling/rdf/src/Vocab/generated/vocab-terms.data.json"
      );
    })
  );
});
it.layer(CommandTestLayer)("IANA timezone archive projection", (it) => {
  it.effect(
    "preserves aliases, deduplicates zones, and excludes pseudo-zones in both generated artifacts",
    Effect.fnUntraced(function* () {
      const emptyRegions = [
        "africa",
        "antarctica",
        "asia",
        "australasia",
        "backward",
        "etcetera",
        "europe",
        "factory",
        "southamerica",
      ];
      const bytes = yield* Stream.fromIterable([
        Tar.file("version", "2026-fixture\n"),
        Tar.file(
          "northamerica",
          "Zone America/New_York -5:00 - EST\nLink America/New_York US/Eastern\nZone posixrules 0 - UTC\nZone posix/UTC 0 - UTC\n"
        ),
        Tar.file(
          "zone1970.tab",
          "# country coordinates zone\nUS\t+404251-0740023\tAmerica/New_York\nFR\t+4852+00220\tEurope/Paris\ninvalid\n"
        ),
        ...A.map(emptyRegions, (region) => Tar.file(region, "")),
      ]).pipe(Stream.pipeThroughChannel(Tar.encode()), Stream.mkUint8Array);
      const target = O.getOrThrow(A.findFirst(syncDataTargets, (entry) => entry.id === "iana-timezones"));
      const projection = yield* target.acquire.pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          makeWebHandlerClient(() => new Response(new Uint8Array(bytes)))
        )
      );
      expect(projection.recordCount).toBe(4);
      expect(projection.summary).toContain("tzdb 2026-fixture");
      const generated = O.getOrThrow(
        A.findFirst(projection.files, (file) => Str.endsWith("iana-timezones.ts")(file.path))
      );
      expect(generated.content).toContain("US/Eastern");
      expect(generated.content).toContain("Europe/Paris");
      expect(generated.content).not.toContain("posixrules");
      expect(generated.content).not.toContain("posix/UTC");
      const canonical = O.getOrThrow(
        A.findFirst(projection.files, (file) => Str.endsWith("iana-timezones.data.json")(file.path))
      );
      expect(canonical.content).toContain('"America/New_York"');
      expect(canonical.content).toContain('"UTC"');
    })
  );
});
