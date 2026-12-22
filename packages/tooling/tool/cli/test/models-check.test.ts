import {
  CatalogModel,
  CatalogSnapshot,
  CodexModelsCache,
  ModelId,
  ModelsCatalog,
  ModelsCatalogLive,
  ModelsCatalogOptions,
  ModelsCatalogSources,
  ModelsCheck,
  ModelsCheckLive,
  ModelsCheckOptions,
  ModelsCheckReport,
  ModelsLedger,
  ModelsLedgerLive,
  ModelsLocatorReaderLive,
  ModelsManifestStore,
  ModelsManifestStoreLive,
  ModelsTargetLocation,
  resolveTargetPath,
  seedModelsManifest,
  UpstreamCatalog,
} from "@beep/repo-cli/commands/Models";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { assertNone, assertSome, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  FixtureCatalogSources,
  FixtureCatalogSourcesCursorOnly,
  FixtureCatalogSourcesWithoutProxy,
  readFixtureText,
} from "./helpers/models-fixtures.ts";
import type { DriftKind } from "@beep/repo-cli/commands/Models";

const decodeModelId = S.decodeEffect(ModelId);
const decodeUpstream = S.decodeEffect(UpstreamCatalog);
const decodeCodex = S.decodeEffect(CodexModelsCache);
const encodeReportJson = S.encodeUnknownEffect(S.fromJsonString(ModelsCheckReport));
const encodeJsonText = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const encodeReport = S.encodeUnknownEffect(ModelsCheckReport);
const decodeReport = S.decodeUnknownEffect(ModelsCheckReport);

const stagedFixtures = ["locators.toml", "locators.xml", "locators.env", "locators.json", "locators.md", "locators.sh"];

const stageWorkspace = Effect.fnUntraced(function* (manifestFixture = "manifest.yaml") {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({
    prefix: ".models-check-test-",
  });

  yield* Effect.forEach(
    stagedFixtures,
    (name) => Effect.flatMap(readFixtureText(name), (content) => fs.writeFileString(path.join(root, name), content)),
    { concurrency: 1, discard: true }
  );

  const manifestPath = path.join(root, "models.yaml");
  const readFixtureText1 = yield* readFixtureText(manifestFixture);
  yield* fs.writeFileString(manifestPath, readFixtureText1);

  return { root, manifestPath };
});

const runCheckIn = Effect.fnUntraced(function* (manifestFixture: string, offline: boolean) {
  const workspace = yield* stageWorkspace(manifestFixture);
  const check = yield* ModelsCheck;
  const report = yield* check.run(
    ModelsCheckOptions.make({
      home: workspace.root,
      repo: workspace.root,
      manifestPath: workspace.manifestPath,
      offline,
    })
  );
  return { workspace, report };
});

const runCheck = (manifestFixture: string) => Effect.map(runCheckIn(manifestFixture, false), (run) => run.report);

const kindsOf = (report: ModelsCheckReport): ReadonlyArray<string> =>
  A.dedupe(A.map(report.findings, (entry) => `${entry.targetId}:${entry.kind}`));

const platform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const models = Layer.mergeAll(
  ModelsCatalogLive,
  ModelsCheckLive,
  ModelsLedgerLive,
  ModelsLocatorReaderLive,
  ModelsManifestStoreLive,
  FixtureCatalogSources
).pipe(Layer.provide(platform));

layer(Layer.mergeAll(platform, models), { timeout: "30 seconds" })((it) => {
  it.effect("keeps task-assigned panels separate from R16 defaults and specialist routes", () =>
    Effect.gen(function* () {
      const pin = (role: string, surface: string) =>
        A.findFirst(seedModelsManifest.bindings, (entry) => entry.role === role && entry.surface === surface);
      const neon = yield* decodeModelId("gemini-pro-orchestrator-neon");
      assertSome(
        O.map(pin("orchestrator", "antigravity"), (entry) => entry.modelId),
        neon
      );
      strictEqual(
        A.some(seedModelsManifest.bindings, (entry) => entry.modelId === "gpt-6.2-sol"),
        false
      );
      strictEqual(
        A.some(seedModelsManifest.superseded, (entry) => entry.id === "gpt-6.2-sol"),
        true
      );
      const argument = O.map(pin("codex.heavy", "codex-cli"), (entry) => entry.modelId);
      const decodedModelId = yield* decodeModelId("gpt-6.3-astra");
      assertSome(argument, decodedModelId);
      assertSome(
        O.flatMap(pin("codex.heavy", "codex-cli"), (entry) => entry.effort),
        "medium"
      );
      const argument1 = O.map(pin("orchestrator", "claude-code"), (entry) => entry.modelId);
      const decodedModelId1 = yield* decodeModelId("claude-fable-5-2");
      assertSome(argument1, decodedModelId1);
      const argument2 = O.map(pin("child.heavy", "claude-code"), (entry) => entry.modelId);
      const decodedModelId2 = yield* decodeModelId("claude-opus-5-6");
      assertSome(argument2, decodedModelId2);
      const argument3 = O.map(pin("fallback.cursor", "cursor-seat"), (entry) => entry.modelId);
      const decodedModelId3 = yield* decodeModelId("claude-opus-5-6-medium");
      assertSome(argument3, decodedModelId3);
      const argument4 = O.map(pin("child.lightweight", "proxy-workflow"), (entry) => entry.modelId);
      const decodedModelId4 = yield* decodeModelId("gpt-6-luna");
      assertSome(argument4, decodedModelId4);
      const argument5 = O.map(pin("research.web", "proxy-workflow"), (entry) => entry.modelId);
      const decodedModelId5 = yield* decodeModelId("grok-4.7");
      assertSome(argument5, decodedModelId5);
      const argument6 = O.map(pin("review.panel", "codex-cli"), (entry) => entry.modelId);
      const decodedModelId6 = yield* decodeModelId("gpt-6.3-astra");
      assertSome(argument6, decodedModelId6);
      assertSome(
        O.flatMap(pin("review.panel", "codex-cli"), (entry) => entry.effort),
        "xhigh"
      );
      const argument7 = O.map(pin("muse.opt-in", "proxy-workflow"), (entry) => entry.modelId);
      const decodedModelId7 = yield* decodeModelId("muse-wonder-1.0");
      assertSome(argument7, decodedModelId7);
      const argument8 = O.map(pin("junie.default", "junie-cli"), (entry) => entry.modelId);
      const decodedModelId8 = yield* decodeModelId("gemini-3-flash-preview");
      assertSome(argument8, decodedModelId8);
      strictEqual(
        A.some(seedModelsManifest.superseded, (entry) => entry.id === "gpt-6.2-astra"),
        true
      );
      strictEqual(
        A.some(seedModelsManifest.superseded, (entry) => entry.id === "gpt-6-astra"),
        true
      );
    })
  );
  it.effect.prop(
    "round trips schema-derived check reports",
    [ModelsCheckReport],
    Effect.fnUntraced(function* ([report]) {
      const encodedReport5 = yield* encodeReport(report);
      const decodedReport = yield* decodeReport(encodedReport5);
      expect(decodedReport).toEqual(report);
    }),
    { arbitrary: fcRuns(16) }
  );

  it.effect("excludes raw account and extension metadata from persisted snapshots and reports", () =>
    Effect.gen(function* () {
      const sources = yield* ModelsCatalogSources;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const rawOnly = "__raw_only_metadata__";
      const upstream = yield* decodeUpstream({
        "codex-pro": [{ id: "gpt-6-astra", extension: rawOnly, thinking: { levels: ["medium"], extension: rawOnly } }],
      });
      const codex = yield* decodeCodex({
        identity: { account: rawOnly },
        models: [
          {
            slug: "gpt-6-astra",
            extension: rawOnly,
            supported_reasoning_levels: [{ effort: "medium", extension: rawOnly }],
          },
        ],
      });
      expect(codex.identity).toEqual({ account: rawOnly });
      const { workspace, report } = yield* runCheckIn("manifest.yaml", false).pipe(
        Effect.provideService(ModelsCatalogSources, {
          ...sources,
          fetchUpstream: Effect.succeed(upstream),
          readCodexCache: () => Effect.succeedSome(codex),
        })
      );
      const persisted = yield* fs.readFileString(
        path.join(workspace.root, ".local", "state", "beep", "models", "latest.json")
      );
      expect(persisted).toContain("gpt-6-astra");
      expect(persisted).not.toContain(rawOnly);
      const encodedReportJson = yield* encodeReportJson(report);
      expect(encodedReportJson).not.toContain(rawOnly);
    })
  );

  it.effect("validates a Codex binding against its cache ladder rather than upstream levels", () =>
    Effect.gen(function* () {
      const catalog = yield* ModelsCatalog;
      const snapshot = yield* catalog.snapshot(ModelsCatalogOptions.make({ home: "/home/op", offline: false }));
      const restricted = CatalogSnapshot.make({
        ...snapshot,
        models: A.map(snapshot.models, (model) =>
          model.id === "gpt-6-astra" ? CatalogModel.make({ ...model, codexLevels: ["low"] }) : model
        ),
      });
      const report = yield* runCheck("manifest.yaml").pipe(
        Effect.provideService(ModelsCatalog, { snapshot: () => Effect.succeed(restricted) })
      );
      expect(kindsOf(report)).toContain("clean.toml:invalid-effort");
      assertSome(
        O.flatMap(
          A.findFirst(report.findings, (entry) => entry.targetId === "clean.toml"),
          (entry) => entry.current
        ),
        "gpt-6-astra"
      );
    })
  );

  it.effect("checks the Claude effort through the bound model, never a literal pointer key", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const check = yield* ModelsCheck;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: ".models-check-effort-" });
      const manifestPath = path.join(root, "models.yaml");
      const settingsPath = path.join(root, "settings.json");
      yield* fs.writeFileString(
        manifestPath,
        A.join(
          [
            "version: beep-models/v1",
            "bindings:",
            "  - role: orchestrator",
            "    surface: claude-code",
            "    modelId: claude-opus-5",
            "    effort: medium",
            "targets:",
            "  - id: claude.settings",
            "    root: repo",
            "    path: settings.json",
            "    optional: false",
            "    locators:",
            "      - _tag: json-key",
            "        binding: { role: orchestrator, surface: claude-code, field: effort }",
            "        render: { _tag: verbatim }",
            '        pointer: [modelSettings, "{model}", effortLevel]',
            "        fallbacks: [[effortLevel]]",
            "superseded: []",
            "",
          ],
          "\n"
        )
      );
      const effortFindings = Effect.fnUntraced(function* (settings: unknown) {
        const encodedJsonText = yield* encodeJsonText(settings);
        yield* fs.writeFileString(settingsPath, encodedJsonText);
        const report = yield* check.run(
          ModelsCheckOptions.make({ home: root, repo: root, manifestPath, offline: false })
        );
        return A.filter(report.findings, (entry) => entry.targetId === "claude.settings");
      });

      // The bound model's own entry is medium while the top-level effort is
      // high. Reading through the binding passes; a check that skipped the
      // binding would miss the literal `{model}` key, fall back to the
      // top-level `high`, and report drift.
      const effortFindings2 = yield* effortFindings({
        effortLevel: "high",
        modelSettings: { "claude-opus-5": { effortLevel: "medium" } },
      });
      expect(effortFindings2).toHaveLength(0);

      // The reverse: the bound model's entry is low while the top-level effort
      // is medium. Only a check that reads the bound entry reports the drift.
      const drift = yield* effortFindings({
        effortLevel: "medium",
        modelSettings: { "claude-opus-5": { effortLevel: "low" } },
      });
      expect(A.map(drift, (entry) => entry.kind)).toEqual(["stale"]);
      assertSome(
        O.flatMap(A.head(drift), (finding) => finding.current),
        "low"
      );
    })
  );

  it.effect("reports routable unbound Codex candidates without proposing hidden or already-bound slugs", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest.yaml");
      expect(report.candidates).toEqual(["gpt-5.6-luna"]);
    })
  );

  it.effect("never proposes an id the superseded ledger retires as a candidate", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const check = yield* ModelsCheck;
      const workspace = yield* stageWorkspace("manifest.yaml");
      const fixture = yield* fs.readFileString(workspace.manifestPath);
      const run = Effect.fnUntraced(function* (superseded: string) {
        yield* fs.writeFileString(workspace.manifestPath, Str.replace(/^superseded:[\s\S]*$/m, superseded)(fixture));
        const report = yield* check.run(
          ModelsCheckOptions.make({
            home: workspace.root,
            repo: workspace.root,
            manifestPath: workspace.manifestPath,
            offline: true,
          })
        );
        return report.candidates;
      });

      const unretired = yield* run("superseded: []\n");
      expect(unretired).toEqual(["gpt-5.6-luna", "gpt-5.6-sol"]);

      const retired = yield* run(
        A.join(
          [
            "superseded:",
            "  - id: gpt-5.6-sol",
            '    retiredAt: "2026-09-22T00:00:00Z"',
            "  - id: gpt-5.6-luna",
            '    retiredAt: "2026-10-14T00:00:00Z"',
            "",
          ],
          "\n"
        )
      );
      expect(retired).toEqual([]);
    })
  );

  it("resolves a manifest path against either root", () => {
    const at = (root: "home" | "repo", path: string) =>
      resolveTargetPath(ModelsTargetLocation.make({ root, path, home: "/home/op", repo: "/repo" }));

    assertSome(at("home", "$HOME/.zshrc"), "/home/op/.zshrc");
    assertSome(at("home", ".config/beep/models.yaml"), "/home/op/.config/beep/models.yaml");
    assertSome(at("repo", "AGENTS.md"), "/repo/AGENTS.md");
    assertSome(at("repo", "docs/./runbooks/../README.md"), "/repo/docs/README.md");
  });

  it("refuses a manifest path that leaves its declared root", () => {
    const at = (root: "home" | "repo", path: string) =>
      resolveTargetPath(ModelsTargetLocation.make({ root, path, home: "/home/op", repo: "/repo" }));

    // A manifest is operator-written text; neither root may be escaped by
    // spelling, and a `repo` path is relative to the checkout and nothing else.
    assertNone(at("home", "$HOME/../etc/passwd"));
    assertNone(at("home", "../etc/passwd"));
    assertNone(at("repo", "../x"));
    assertNone(at("repo", "docs/../../x"));
    assertNone(at("repo", "/etc/passwd"));
  });

  it.effect("records only an online snapshot as the ledger baseline", () =>
    Effect.gen(function* () {
      const ledger = yield* ModelsLedger;

      // An offline snapshot has no upstream layer; recording it would turn the
      // next online run into a wall of phantom `added` models.
      const offline = yield* runCheckIn("manifest.yaml", true);
      const latest3 = yield* ledger.latest(offline.workspace.root);
      assertNone(latest3);

      const online = yield* runCheckIn("manifest.yaml", false);
      const recorded = yield* ledger.latest(online.workspace.root);
      strictEqual(O.isSome(recorded), true);
      strictEqual(online.report.diffScope, "full");

      // Against that online baseline — the SAME workspace, so the offline run
      // actually reads it — an offline run must not report the upstream-only
      // models it never fetched as `removed`, and must say the diff is
      // suppressed rather than leaving an empty diff to read as "catalog
      // stable".
      const check = yield* ModelsCheck;
      const offlineAgain = yield* check.run(
        ModelsCheckOptions.make({
          home: online.workspace.root,
          repo: online.workspace.root,
          manifestPath: online.workspace.manifestPath,
          offline: true,
        })
      );
      strictEqual(A.length(offlineAgain.diff.added), 0);
      strictEqual(A.length(offlineAgain.diff.removed), 0);
      strictEqual(A.length(offlineAgain.diff.levelsChanged), 0);
      strictEqual(offlineAgain.diffScope, "suppressed-offline");

      // The offline run neither recorded nor cleared the baseline.
      const afterOffline = yield* ledger.latest(online.workspace.root);
      strictEqual(O.isSome(afterOffline), true);
      strictEqual(
        O.getOrUndefined(O.map(afterOffline, (entry) => entry.summary.contentSha256)),
        O.getOrUndefined(O.map(recorded, (entry) => entry.summary.contentSha256))
      );
    })
  );

  it.effect("reports one finding per drift kind and stays clean where the file agrees", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest.yaml");

      strictEqual(report.hasDrift, true);
      const kinds = kindsOf(report);

      expect(kinds).toContain("stale.xml:stale");
      expect(kinds).toContain("missing.file:missing-file");
      expect(kinds).toContain("missing.locator:missing-locator");
      expect(kinds).toContain("unknown.model:unknown-model");
      assertSome(
        O.flatMap(
          A.findFirst(report.findings, (entry) => entry.targetId === "unknown.model"),
          (entry) => entry.current
        ),
        "claude-fable-5-1"
      );
      expect(kinds).toContain("missing.block:missing-locator");
      expect(kinds).toContain("invalid.effort:invalid-effort");

      // A target whose file agrees with the manifest, an absent-but-optional
      // target, and a generated block that already holds the rendered table
      // each contribute nothing.
      expect(A.map(report.findings, (entry) => entry.targetId)).not.toContain("clean.toml");
      expect(A.map(report.findings, (entry) => entry.targetId)).not.toContain("optional.file");
      expect(A.map(report.findings, (entry) => entry.targetId)).not.toContain("clean.block");

      const stale = A.findFirst(report.findings, (entry) => entry.targetId === "stale.xml");
      assertSome(
        O.map(stale, (entry) => entry.expected),
        "gpt-6-astra"
      );
      assertSome(
        O.flatMap(stale, (entry) => entry.current),
        "gpt-5.6-sol"
      );
    })
  );

  it.effect("reports a retired model before invalid effort when grok-cache and router-for-me answer", () =>
    Effect.gen(function* () {
      const workspace = yield* stageWorkspace("manifest-retired-effort.yaml");
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(`${workspace.root}/locators.env`, "GROK_RETIRED_MODEL=grok-4.5\n");
      const check = yield* ModelsCheck;
      const report = yield* check.run(
        ModelsCheckOptions.make({
          home: workspace.root,
          repo: workspace.root,
          manifestPath: workspace.manifestPath,
          offline: false,
        })
      );
      expect(report.catalog.sources).toContain("grok-cache");
      expect(report.catalog.sources).toContain("router-for-me");
      expect(kindsOf(report)).toEqual(["retired.grok:unknown-model"]);
    })
  );

  it.effect("round-trips the report through its encoded form", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest.yaml");

      const encodedReport = yield* encodeReport(report);
      const restored = yield* decodeReport(encodedReport);
      strictEqual(restored.hasDrift, report.hasDrift);
      strictEqual(A.length(restored.findings), A.length(report.findings));
      strictEqual(restored.catalog.contentSha256, report.catalog.contentSha256);
      expect(A.map(restored.findings, (entry): DriftKind => entry.kind)).toEqual(
        A.map(report.findings, (entry): DriftKind => entry.kind)
      );
    })
  );

  it.effect("flags a proxy-workflow binding the answered proxy overlay omits", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest-proxy.yaml");

      // The proxy overlay answered and does not list `claude-sonnet-5`, so the
      // binding names a model this box cannot route on that surface — even
      // though the file already holds the id the manifest asks for.
      expect(kindsOf(report)).toEqual(["proxy.env:unknown-model"]);
    })
  );

  it.effect("accepts a Junie binding without a catalog overlay for JetBrains-route models", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest-junie.yaml");
      expect(report.findings).toEqual([]);
    })
  );

  it.effect("seeds a manifest once and refuses to overwrite it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({
        prefix: ".models-init-test-",
      });
      const store = yield* ModelsManifestStore;
      const target = path.join(root, "nested", "models.yaml");

      const init4 = yield* store.init(target, seedModelsManifest);
      strictEqual(init4, target);

      const loaded = yield* store.load(target);
      strictEqual(loaded.version, "beep-models/v1");
      strictEqual(A.length(loaded.bindings), A.length(seedModelsManifest.bindings));
      strictEqual(A.length(loaded.targets), A.length(seedModelsManifest.targets));

      const second = yield* Effect.result(store.init(target, seedModelsManifest));
      strictEqual(second._tag, "Failure");
    })
  );
});

// An absent overlay is not drift: with no admitted proxy credential the check
// run cannot know whether a proxy-workflow model is routable, so it says
// nothing rather than reporting every binding as unknown.
const modelsWithoutProxy = Layer.mergeAll(
  ModelsCatalogLive,
  ModelsCheckLive,
  ModelsLedgerLive,
  ModelsLocatorReaderLive,
  ModelsManifestStoreLive,
  FixtureCatalogSourcesWithoutProxy
).pipe(Layer.provide(platform));

layer(Layer.mergeAll(platform, modelsWithoutProxy), { timeout: "30 seconds" })((it) => {
  it.effect("stays silent on a proxy-workflow binding when the proxy overlay is absent", () =>
    Effect.gen(function* () {
      const report = yield* runCheck("manifest-proxy.yaml");

      strictEqual(report.hasDrift, false);
      expect(A.map(report.findings, (entry) => entry.targetId)).not.toContain("proxy.env");
    })
  );
});

layer(
  Layer.mergeAll(
    platform,
    Layer.mergeAll(
      ModelsCatalogLive,
      ModelsCheckLive,
      ModelsLedgerLive,
      ModelsLocatorReaderLive,
      ModelsManifestStoreLive,
      FixtureCatalogSourcesCursorOnly
    ).pipe(Layer.provide(platform))
  ),
  { timeout: "30 seconds" }
)((it) => {
  it.effect("does not infer Codex retirement from a Cursor-only offline catalog", () =>
    Effect.gen(function* () {
      const { report } = yield* runCheckIn("manifest-codex-current.yaml", true);
      expect(report.findings).toEqual([]);
    })
  );
});
