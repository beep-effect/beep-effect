import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb";
import { $PracticeKgMcpId } from "@beep/identity/packages";
import {
  PracticeKgBundle,
  PracticeKgBundleManifest,
  PracticeKgCounts,
  PracticeKgSchemaVersions,
  PracticeKgSourceRuns,
  PracticeKgToolkit,
} from "@beep/law-practice-server";
import {
  loadPracticeKgBundleContext,
  PracticeKgHostError,
  PracticeKgSelfCheckRefusal,
  PracticeKgSelfCheckReport,
} from "@beep/law-practice-server/PracticeKgHost";
import { connectStdio, withStdioServer } from "@beep/mcp-kit/test/Conformance";
import { it } from "@beep/test-runner";
import { provideScopedLayer } from "@beep/test-utils";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import * as BunServices from "@effect/platform-bun/BunServices";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { buildCommand } from "../src/build.ts";
import { SelfCheckFailure } from "../src/PracticeKgMcp.errors.ts";
import { makePracticeKgHostLayer } from "../src/runtime/Host.ts";
import { printPracticeKgSelfCheck, runPracticeKgMcpSelfCheck } from "../src/runtime/SelfCheck.ts";
import { layerShapeOnlyStderr, shapeOnlyLogLine } from "../src/runtime/Stderr.ts";
import { makePracticeKgSmokeBundle } from "../src/smoke.ts";
import { PRACTICE_KG_EXTENSION_VERSION } from "../src/Version.ts";
import { verifyCommand } from "../src/verify.ts";

const TestServices = Layer.mergeAll(BunFileSystem.layer, BunPath.layer);
const canary = (label: string): string => A.join([label, "Qz", "Canary", "8301"], "");

// decision: shared-smoke-template
const makeSmokeTemplate = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  return yield* Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-template-" });
    const bundle = yield* makePracticeKgSmokeBundle(root, canary("Bundle"));
    return { root, bundle };
  }).pipe(Effect.provideService(Scope.Scope, scope), Effect.cached);
});
const $I = $PracticeKgMcpId.create("test/Host");
class SmokeTemplate extends Context.Service<SmokeTemplate, Effect.Success<typeof makeSmokeTemplate>>()(
  $I`SmokeTemplate`
) {}
const smokeTemplateLayer = Layer.effect(SmokeTemplate, makeSmokeTemplate);

const copySmokeBundle = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const template = yield* yield* SmokeTemplate;
  yield* fs.copy(template.root, root, { overwrite: true });
  return path.join(root, path.relative(template.root, template.bundle));
});
const encodeManifest = S.encodeUnknownEffect(S.fromJsonString(PracticeKgBundleManifest));
const decodeReportLine = S.decodeUnknownEffect(S.fromJsonString(PracticeKgSelfCheckReport));
const decodeFailureLine = S.decodeUnknownEffect(S.fromJsonString(PracticeKgSelfCheckRefusal));
const isString = S.is(S.String);

const printedOnOwnConsole = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.all(
    {
      value: self,
      lines: TestConsole.logLines.pipe(Effect.map(A.filter(isString))),
    },
    { concurrency: 1 }
  ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make));

const runBuild = Command.runWith(buildCommand, { version: "0.0.0", renderErrors: false });
const runVerify = Command.runWith(verifyCommand, { version: "0.0.0", renderErrors: false });
const verify = (bundle: string, ...args: ReadonlyArray<string>) =>
  runVerify(["--bundle-dir", bundle, ...args]).pipe(
    provideScopedLayer(BunServices.layer),
    Effect.result,
    printedOnOwnConsole
  );
const editMatterStore = (databasePath: string, statement: string) =>
  DuckDb.use((db) => db.run(statement)).pipe(
    provideScopedLayer(DuckDb.makeNodeLayer(DuckDbConnectionOptions.make({ databasePath })))
  );

const commandFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  const bundle = yield* copySmokeBundle(root);
  const previous = path.join(root, "previous");
  yield* fs.copy(bundle, previous);
  return { root, bundle, previous, fs, path };
});

const refusalLine = Effect.fnUntraced(function* (bundleDir: string) {
  const { lines, value: error } = yield* runPracticeKgMcpSelfCheck(bundleDir).pipe(
    printPracticeKgSelfCheck,
    Effect.flip,
    printedOnOwnConsole
  );
  expect(error).toBeInstanceOf(SelfCheckFailure);
  expect(lines).toHaveLength(1);
  return yield* decodeFailureLine(lines[0] ?? "");
});

const expectUnopenable = (refusal: PracticeKgSelfCheckRefusal, store: string, bundleDir: string) => {
  expect(refusal.message).toContain(`${store} at "${bundleDir}" could not be opened`);
  expect(refusal.message).toContain("close Claude Desktop");
  expect(refusal.message).not.toContain("install");
  expect(refusal.cause ?? "").not.toBe("");
  expect(refusal.cause ?? "").not.toContain("\n");
  expect(refusal.cause ?? "").not.toMatch(/\bat .+:\d+:\d+/);
};

const runsAsRoot = process.getuid?.() === 0;

const manifest = PracticeKgBundleManifest.make({
  builtAt: "2026-08-13T00:00:00.000Z",
  bundleVersion: "2026.08.1",
  corpusRootExpected: true,
  corpusSnapshotAt: "2026-08-12T00:00:00.000Z",
  counts: PracticeKgCounts.make({
    documents: S.Natural.make(2),
    edges: S.Natural.make(3),
    emails: S.Natural.make(1),
    nodes: S.Natural.make(4),
  }),
  schemaVersion: PracticeKgSchemaVersions.make({ duckdb: "5", pglite: "5" }),
  sourceRuns: PracticeKgSourceRuns.make({
    base: "included",
    includedRuns: ["2026-10-working-files"],
    refresh202607: "excluded",
  }),
});

const encodeReportLine = S.encodeUnknownEffect(S.fromJsonString(PracticeKgSelfCheckReport));
const encodeRefusalLine = S.encodeUnknownEffect(S.fromJsonString(PracticeKgSelfCheckRefusal));
const encodeUnknownJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

it.layer(smokeTemplateLayer, { timeout: "2 minutes" })("shared smoke bundle", (it) => {
  describe("@beep/practice-kg-mcp self-check", () => {
    it.layer(Layer.fresh(TestServices), { timeout: "2 minutes" })((it) => {
      it.effect(
        "validates options before replacing an existing bundle and verifies the rebuilt stores",
        Effect.fnUntraced(function* () {
          const { root, bundle, previous, fs, path } = yield* commandFixture;
          const marker = path.join(bundle, "obsolete");
          yield* fs.writeFileString(marker, "keep until validated");
          const args = [
            "--corpus-root",
            path.join(root, "corpus"),
            "--bundle-out",
            bundle,
            "--overwrite",
            "--skip-emails",
            "--bundle-version",
            "rebuilt",
          ];
          const invalid = yield* runBuild([...args, "--max-text-bytes", "0"]).pipe(
            provideScopedLayer(BunServices.layer),
            Effect.exit
          );
          expect(invalid._tag).toBe("Failure");
          const retained = yield* fs.readFileString(marker);
          expect(retained).toBe("keep until validated");
          yield* runBuild(args).pipe(provideScopedLayer(BunServices.layer));
          const exists = yield* fs.exists(marker);
          expect(exists).toBe(false);
          const context = yield* loadPracticeKgBundleContext(bundle);
          expect(context.manifest.bundleVersion).toBe("rebuilt");
          expect(context.manifest.counts.documents).toBe(1);
          const accepted = yield* verify(bundle, "--compare-to", previous);
          expect(accepted.value).toMatchObject({ _tag: "Success" });
          expect(accepted.lines).toHaveLength(2);
          expect(accepted.lines[0]).toContain('"ok":true');
          expect(accepted.lines[1]).toContain('"lost":false');
        }),
        { timeout: 60000 }
      );

      it.effect(
        "prints an unresolved summary before refusing a bundle missing its document",
        Effect.fnUntraced(function* () {
          const { bundle, path } = yield* commandFixture;
          yield* editMatterStore(path.join(bundle, "practice.duckdb"), "DELETE FROM documents");
          const { value, lines } = yield* verify(bundle);
          expect(lines).toHaveLength(1);
          expect(lines[0]).toContain('"ok":false');
          expect(value).toMatchObject({
            _tag: "Failure",
            failure: {
              _tag: "PracticeKgProjectionError",
              message: expect.stringContaining("rows that do not resolve"),
            },
          });
        }),
        { timeout: 60000 }
      );

      it.effect(
        "rejects a removed docket even when all new graph rows resolve",
        Effect.fnUntraced(function* () {
          const { bundle, previous, path } = yield* commandFixture;
          yield* editMatterStore(
            path.join(previous, "practice.duckdb"),
            "UPDATE matter_dockets SET docket_key = 'earlier-key'"
          );
          const { value, lines } = yield* verify(bundle, "--compare-to", previous);
          expect(lines[0]).toContain('"ok":true');
          expect(lines[1]).toContain('"docketsRemoved":["earlier-key"]');
          expect(value).toMatchObject({
            _tag: "Failure",
            failure: { _tag: "PracticeKgProjectionError", message: expect.stringContaining("lost a matter") },
          });
        }),
        { timeout: 60000 }
      );

      it.effect(
        "names the old bundle when its matter table is unreadable",
        Effect.fnUntraced(function* () {
          const { bundle, previous, path } = yield* commandFixture;
          yield* editMatterStore(path.join(previous, "practice.duckdb"), "DROP TABLE matter_dockets");
          const { value, lines } = yield* verify(bundle, "--compare-to", previous);
          expect(lines).toHaveLength(1);
          expect(lines[0]).toContain('"ok":true');
          expect(value).toMatchObject({
            _tag: "Failure",
            failure: {
              _tag: "PracticeKgProjectionError",
              message: expect.stringContaining(`--compare-to bundle "${previous}"`),
            },
          });
        }),
        { timeout: 60000 }
      );
      it.effect(
        "prints one line naming the versions, both store counts and the toolkit size",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);
          const context = yield* loadPracticeKgBundleContext(bundleDir);

          const { lines } = yield* runPracticeKgMcpSelfCheck(bundleDir).pipe(
            printPracticeKgSelfCheck,
            printedOnOwnConsole
          );

          expect(lines).toHaveLength(1);
          const line = lines[0] ?? "";
          expect(line).toMatch(
            /^\{"ok":true,"extensionVersion":"[^"]+","bundleVersion":"[^"]+","schemaVersion":\{"duckdb":"5","pglite":"5"\},"nodes":\d+,"matters":\d+,"tools":\d+\}$/
          );
          const report = yield* decodeReportLine(line);
          expect(report.extensionVersion).toBe(PRACTICE_KG_EXTENSION_VERSION);
          expect(report.bundleVersion).toBe(context.manifest.bundleVersion);
          expect(report.nodes).toBe(context.manifest.counts.nodes);
          expect(report.nodes).toBeGreaterThan(0);
          expect(report.matters).toBe(1);
          expect(R.keys(PracticeKgToolkit.tools)).toStrictEqual([
            "kg_clients",
            "kg_docket_family",
            "kg_application_lookup",
            "kg_find",
            "corpus_search_text",
            "corpus_get_document",
            "email_search",
            "kg_provenance",
            "kg_matter_lookup",
            "kg_correspondent_lookup",
          ]);
          expect(report.tools).toBe(10);
        })
      );

      it.effect(
        "refuses an old store format with one ok:false line and the typed host error",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const bundleDir = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          yield* fs.writeFileString(
            path.join(bundleDir, "bundle.manifest.json"),
            '{"builtAt":"2026-10-06T00:00:00.000Z","bundleVersion":"2026-10-06-01","corpusRootExpected":true,"corpusSnapshotAt":"2026-10-05T00:00:00.000Z","counts":{"documents":1,"edges":1,"emails":1,"nodes":1},"schemaVersion":{"duckdb":"2","pglite":"2"},"sourceRuns":{"base":"included","refresh202607":"excluded"}}'
          );

          const { lines, value: error } = yield* runPracticeKgMcpSelfCheck(bundleDir).pipe(
            printPracticeKgSelfCheck,
            Effect.flip,
            printedOnOwnConsole
          );

          expect(lines).toHaveLength(1);
          const failure = yield* decodeFailureLine(lines[0] ?? "");
          expect(error).toBeInstanceOf(SelfCheckFailure);
          expect(error[Runtime.errorReported]).toBe(false);
          expect(error.cause).toBeInstanceOf(PracticeKgHostError);
          expect(failure.ok).toBe(false);
          expect(failure.message).toBe(error.message);
          expect(failure.message).toContain("store format pglite 2 / duckdb 2");
          const exists1 = yield* fs.exists(path.join(bundleDir, "kg.pglite"));
          expect(exists1).toBe(false);
        })
      );

      it.effect(
        "reports a bundle folder that lost a store instead of creating an empty one",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const bundleDir = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const argument = path.join(bundleDir, "bundle.manifest.json");
          const encodedManifest = yield* encodeManifest(manifest);
          yield* fs.writeFileString(argument, encodedManifest);

          const missing = yield* Effect.flip(runPracticeKgMcpSelfCheck(bundleDir));
          expect(missing.message).toBe(
            `Practice KG graph store (kg.pglite) at "${bundleDir}" is missing or not an initialised store; install the bundle that matches this server.`
          );
        })
      );

      it.effect(
        "reports a matter store that will not open as unopenable, never as a bundle to replace",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);
          yield* fs.writeFileString(path.join(bundleDir, "practice.duckdb"), "not a database");

          const refusal = yield* refusalLine(bundleDir);

          expectUnopenable(refusal, "matter store (practice.duckdb)", bundleDir);
        })
      );

      it.effect(
        "names the graph store and carries the driver's words when kg.pglite is corrupt",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);
          yield* fs.writeFile(
            path.join(bundleDir, "kg.pglite", "global", "pg_control"),
            new Uint8Array(8192).fill(0x5a)
          );

          const refusal = yield* refusalLine(bundleDir);

          expectUnopenable(refusal, "graph store (kg.pglite)", bundleDir);
          expect(refusal.cause).toContain("PgliteClient");
        })
      );

      it.effect.skipIf(runsAsRoot)(
        "reports an unreadable kg.pglite folder as a graph store that will not open (skipped as root: root reads it)",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);
          const store = path.join(bundleDir, "kg.pglite");
          yield* Effect.acquireRelease(fs.chmod(store, 0o000), () => fs.chmod(store, 0o755).pipe(Effect.orDie));

          const refusal = yield* refusalLine(bundleDir);

          expectUnopenable(refusal, "graph store (kg.pglite)", bundleDir);
          expect(refusal.cause).toContain("PermissionDenied");
        })
      );

      it.effect(
        "refuses an empty kg.pglite folder and a zero-byte practice.duckdb before opening either",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);
          const graphStore = path.join(bundleDir, "kg.pglite");
          const matterStore = path.join(bundleDir, "practice.duckdb");
          yield* fs.remove(graphStore, { recursive: true });
          yield* fs.makeDirectory(graphStore);

          const emptyGraph = yield* refusalLine(bundleDir);
          const graphEntries = yield* fs.readDirectory(graphStore);
          yield* fs.remove(graphStore, { recursive: true });
          yield* fs.writeFileString(graphStore, "not a store folder");
          const fileGraph = yield* refusalLine(bundleDir);
          yield* fs.remove(graphStore);
          yield* fs.makeDirectory(graphStore);
          yield* fs.writeFileString(path.join(graphStore, "PG_VERSION"), "17\n");
          yield* fs.writeFileString(matterStore, "");
          const zeroMatter = yield* refusalLine(bundleDir);
          const matterInfo = yield* fs.stat(matterStore);

          expect(emptyGraph.message).toBe(
            `Practice KG graph store (kg.pglite) at "${bundleDir}" is missing or not an initialised store; install the bundle that matches this server.`
          );
          expect(graphEntries).toEqual([]);
          expect(fileGraph.message).toBe(emptyGraph.message);
          expect(zeroMatter.message).toBe(
            `Practice KG matter store (practice.duckdb) at "${bundleDir}" is missing or not an initialised store; install the bundle that matches this server.`
          );
          expect(Number(matterInfo.size)).toBe(0);
        })
      );

      it.effect(
        "refuses a current-format manifest over matter tables built for the previous format",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-self-check-" });
          const bundleDir = yield* copySmokeBundle(root);

          const dropClientName = Effect.gen(function* () {
            const db = yield* DuckDb;
            yield* db.run("ALTER TABLE matters DROP COLUMN client_name");
          });
          yield* dropClientName.pipe(
            provideScopedLayer(
              DuckDb.makeNodeLayer(
                DuckDbConnectionOptions.make({ databasePath: path.join(bundleDir, "practice.duckdb") })
              )
            )
          );

          const { lines, value: error } = yield* runPracticeKgMcpSelfCheck(bundleDir).pipe(
            printPracticeKgSelfCheck,
            Effect.flip,
            printedOnOwnConsole
          );

          expect(lines).toHaveLength(1);
          const refusal = yield* decodeFailureLine(lines[0] ?? "");
          expect(error).toBeInstanceOf(SelfCheckFailure);
          expect(refusal.ok).toBe(false);
          expect(refusal.message).toBe(
            `Practice KG matter store (practice.duckdb) at "${bundleDir}" does not answer the queries this server's tools run; install the bundle that matches this server.`
          );
          expect(refusal.cause ?? "").toContain("client_name");
        })
      );
    });
  });

  for (const [kind, table] of [
    ["TABLE", "document_text"],
    ["TABLE", "fts_docstats"],
  ]) {
    describe(`practice KG startup without ${table}`, () => {
      const fixtureLayer = Layer.effect(
        PracticeKgBundle,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-practice-kg-startup-" });
          const bundleDir = yield* copySmokeBundle(root);
          yield* DuckDb.use((db) => db.run(`DROP ${kind} ${table}`)).pipe(
            provideScopedLayer(
              DuckDb.makeNodeLayer(
                DuckDbConnectionOptions.make({ databasePath: path.join(bundleDir, "practice.duckdb") })
              )
            )
          );
          const loadedPracticeKgBundleContext = yield* loadPracticeKgBundleContext(bundleDir);
          return PracticeKgBundle.of(loadedPracticeKgBundleContext);
        })
      ).pipe(Layer.provide(TestServices));
      it.layer(Layer.mergeAll(TestServices, fixtureLayer), { timeout: "2 minutes" })((it) => {
        it.effect(
          "refuses self-check and startup with one message before speaking MCP",
          Effect.fnUntraced(function* () {
            const { bundleDir } = yield* PracticeKgBundle;
            const refusal = yield* refusalLine(bundleDir);
            expect(refusal.message).toContain("does not answer the queries this server's tools run");
            expect(refusal.cause).toContain(table);
            const child = Bun.spawn(["bun", "run", "src/bin.ts", "--bundle-dir", bundleDir], {
              stdin: "ignore",
              stdout: "pipe",
              stderr: "pipe",
            });
            const startup = yield* Effect.all(
              {
                exitCode: Effect.promise(() => child.exited),
                stdout: Effect.promise(() => new Response(child.stdout).text()),
                stderr: Effect.promise(() => new Response(child.stderr).text()),
              },
              { concurrency: 1 }
            );
            expect(startup.exitCode).not.toBe(0);
            expect(startup.stdout).toBe("");

            expect(
              startup.stderr,
              "Desktop retains stderr: startup refusal is one shape-only line with no message, path or cause."
            ).toBe(`${shapeOnlyLogLine("Error", O.none())}\n`);
            expect(startup.stderr).not.toContain(bundleDir);
          })
        );
      });
    });
  }

  describe("practice KG self-check lines", () => {
    it.effect.prop(
      "round-trips every generated report through its one-line JSON form",
      [Arbitrary.schema(PracticeKgSelfCheckReport)],
      ([report]) =>
        Effect.gen(function* () {
          const line = yield* encodeReportLine(report);
          expect(line).not.toContain("\n");
          const decodedReportLine = yield* decodeReportLine(line);
          expect(decodedReportLine).toStrictEqual(PracticeKgSelfCheckReport.make(report));
        })
    );

    it.effect.prop(
      "round-trips every generated refusal, with or without a cause, through its one-line JSON form",
      [Arbitrary.schema(PracticeKgSelfCheckRefusal)],
      ([refusal]) =>
        Effect.gen(function* () {
          const line = yield* encodeRefusalLine(refusal);
          expect(line).not.toContain("\n");
          const decodedFailureLine = yield* decodeFailureLine(line);
          expect(decodedFailureLine).toStrictEqual(PracticeKgSelfCheckRefusal.make(refusal));
        })
    );
  });

  const canaries = {
    root: canary("Root"),
    bundle: canary("Bundle"),
    query: canary("Query"),
    family: canary("Family"),
    docket: canary("Docket"),
    sender: canary("Sender"),
    reference: canary("Reference"),
    address: canary("Address"),
    digest: canary("Digest"),
    key: canary("Natural"),
    path: canary("Organized"),
  };

  const sha256Hex = (value: string): string => new Bun.CryptoHasher("sha256").update(value).digest("hex");

  const canaryForms = Effect.forEach(
    R.values(canaries),
    (token) =>
      Effect.map(encodeUnknownJson(token), (json) => [
        token,
        Str.toLowerCase(token),
        encodeURIComponent(token),
        Base64.encode(token),
        Str.slice(1, -1)(json),
        Str.slice(0, 8)(token),
        sha256Hex(token),
      ]),
    { concurrency: 1 }
  ).pipe(Effect.map(A.flatten));

  const countCanaries = (text: string, forms: ReadonlyArray<string>): number =>
    A.reduce(forms, 0, (count, form) => count + A.length(Str.split(text, form)) - 1);

  type ToolCall = readonly [string, Record<string, unknown>];

  const healthyCalls: ReadonlyArray<ToolCall> = [
    ["kg_clients", {}],
    ["kg_docket_family", { family: canaries.family }],
    ["kg_application_lookup", { docket: canaries.docket }],
    ["kg_find", { query: canaries.query }],
    ["kg_find", { query: "" }],
    ["corpus_search_text", { query: "smoke" }],
    ["corpus_search_text", { query: canaries.query, family: canaries.family, limit: -5 }],
    ["corpus_get_document", { organized_path: "dockets/20001/20001US01/fixture.txt" }],
    ["corpus_get_document", { digest: canaries.digest }],
    ["email_search", { query: canaries.query, sender: canaries.sender, family: canaries.family }],
    ["kg_matter_lookup", { reference: canaries.reference }],
    ["kg_correspondent_lookup", { address: canaries.address }],
    ["kg_correspondent_lookup", { address: `${canaries.address}@example.invalid` }],
    ["kg_provenance", {}],
    ["kg_provenance", { natural_key: canaries.key }],
    ["kg_provenance", { digest: canaries.digest }],
  ];

  const brokenStoreCalls: ReadonlyArray<ToolCall> = [
    ["corpus_search_text", { query: canaries.query }],
    ["corpus_get_document", { organized_path: canaries.path }],
    ["kg_provenance", { digest: canaries.digest }],
  ];

  const runHost = Effect.fnUntraced(function* (bundleDir: string, calls: ReadonlyArray<ToolCall>) {
    const path = yield* Path.Path;
    const context = yield* loadPracticeKgBundleContext(bundleDir, path.join(path.dirname(bundleDir), "corpus"));
    const host = makePracticeKgHostLayer(context).pipe(Layer.provide(Layer.merge(TestServices, layerShapeOnlyStderr)));
    return yield* withStdioServer(host)((io) =>
      Effect.gen(function* () {
        const { rpc } = yield* connectStdio(io);
        return yield* Effect.forEach(
          calls,
          ([name, args]) =>
            rpc["tools/call"]({ name, arguments: args }).pipe(
              Effect.result,
              Effect.flatMap(Result.match({ onFailure: encodeUnknownJson, onSuccess: encodeUnknownJson }))
            ),
          { concurrency: 1 }
        );
      })
    );
  });

  describe("practice KG stdio canary", () => {
    it.layer(Layer.fresh(TestServices), { timeout: "3 minutes" })((it) => {
      it.effect(
        "prints no canary from any tool, in any encoding, on success or failure",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: `beep-stdio-${canaries.root}-` });
          const healthyRoot = path.join(root, "healthy");
          const brokenRoot = path.join(root, "broken");
          yield* fs.makeDirectory(healthyRoot);
          yield* fs.makeDirectory(brokenRoot);
          const healthyBundle = yield* copySmokeBundle(healthyRoot);
          const brokenBundle = yield* copySmokeBundle(brokenRoot);

          yield* fs.remove(path.join(brokenBundle, "practice.duckdb"));
          yield* fs.copyFile(
            path.join(brokenRoot, "corpus", "catalog", "corpus.duckdb"),
            path.join(brokenBundle, "practice.duckdb")
          );

          const { results, stderr } = yield* Effect.all(
            {
              results: Effect.all([runHost(healthyBundle, healthyCalls), runHost(brokenBundle, brokenStoreCalls)], {
                concurrency: 1,
              }),
              stderr: TestConsole.errorLines,
            },
            { concurrency: 1 }
          ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make));
          const forms = yield* canaryForms;
          const printedOnOwnConsole = A.join(A.filter(stderr, P.isString), "\n");

          expect(A.join(A.flatten(results), "")).toContain(canaries.bundle);
          expect(countCanaries(A.join(A.flatten(results), "\n"), forms)).toBeGreaterThan(0);
          expect(countCanaries(printedOnOwnConsole, forms)).toBe(0);
        })
      );
    });
  });
});
