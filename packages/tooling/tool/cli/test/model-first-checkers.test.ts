import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { renderPackageJsonOperation } from "@beep/repo-cli/commands/Architecture";
import { modelFirstOperationsFor } from "@beep/repo-cli/commands/Architecture/internal/ModelFirstContext";
import {
  ModelFirstContextRequest,
  modelFirstContextNamesFor,
} from "@beep/repo-cli/commands/Architecture/internal/ModelFirstTemplates";
import { CI_LANE_DESCRIPTORS, CiLaneRunOptions, ciLaneStepsForTesting } from "@beep/repo-cli/commands/Ci";
import {
  collectModelFirstRatchetFailures,
  collectModelFirstViolations,
  runModelFirstLint,
} from "@beep/repo-cli/commands/Lint";
import { githubCheckCheapGateLanes } from "@beep/repo-cli/test/Quality";
import { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting";
import * as BunPath from "@effect/platform-bun/BunPath";
import { expect, it } from "@effect/vitest";
import { assertFailure } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";

const encode = S.encodeEffect(S.fromJsonString(S.Unknown, { space: 2 }));
const ExportManifest = S.Struct({ exports: S.Record(S.String, S.Unknown) });
const decodeExportManifest = S.decodeEffect(S.fromJsonString(ExportManifest));
const predictionTargets: R.ReadonlyRecord<string, string> = {
  foreign: "@beep/tasks-model/Note/Note.aggregate",
  handler: "@beep/notes-model/Note/NoteSummary.handler",
  adapter: "@beep/notes-host/Adapters",
};
const fixture = Effect.fnUntraced(function* (rootOverride?: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = rootOverride ?? (yield* fs.makeTempDirectoryScoped({ prefix: "model-first-checkers-" }));
  const write = Effect.fnUntraced(function* (file: string, text: string) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
    yield* fs.writeFileString(path.join(root, file), text);
  });
  const workspaces: Array<string> = [];
  const addContext = Effect.fnUntraced(function* (context: string) {
    const names = modelFirstContextNamesFor(ModelFirstContextRequest.make({ context, module: "Note" }));
    const operations = modelFirstOperationsFor(names, { contract: [], model: [], host: [] });
    for (const role of ["contract", "model", "host"]) workspaces.push(`packages/${context}/${role}`);
    for (const operation of operations) {
      if (operation.kind === "write-package-json") {
        const rendered = yield* renderPackageJsonOperation(operation);
        yield* write(operation.path, rendered);
      } else if (operation.kind === "write-file") yield* write(operation.path, operation.content);
    }
  });
  const register = Effect.fnUntraced(function* () {
    const rootManifestJson = yield* encode({
      name: "@beep/checker-fixture",
      version: "0.0.0",
      private: true,
      workspaces,
    });
    yield* write("package.json", rootManifestJson);
  });
  for (const { name, directory } of [
    { name: "@beep/identity", directory: "packages/foundation/modeling/identity" },
    { name: "@beep/contract-kit", directory: "packages/foundation/modeling/contract-kit" },
  ]) {
    workspaces.push(directory);
    const substrateManifestJson = yield* encode({ name, version: "0.0.0", exports: { "./*": "./src/*.ts" } });
    yield* write(`${directory}/package.json`, substrateManifestJson);
    for (const file of name === "@beep/identity" ? ["packages"] : ["Catalog", "waitsOnProjection"])
      yield* write(`${directory}/src/${file}.ts`, "export {};\n");
  }
  yield* addContext("notes");
  yield* register();
  yield* write("standards/model-first.prediction-screens.json", "[]");
  for (const rule of ["role-placement", "exact-exports", "context-imports"]) {
    const baselineJson = yield* encode({ schemaVersion: "model-first-baseline/v1", rule, entries: [] });
    yield* write(`standards/model-first.${rule}.baseline.json`, baselineJson);
  }
  return { root, write, register, workspaces, addContext, scan: collectModelFirstViolations(root) };
});

const readExports = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* fs.readFileString(path.join(root, file));
  return yield* decodeExportManifest(source);
});

const filesystemFixture = Effect.fnUntraced(function* (rootOverride?: string) {
  const setup = yield* fixture(rootOverride);
  setup.workspaces.push("packages/notes/web");
  const manifest = yield* encode({
    name: "@beep/notes-web",
    version: "0.0.0",
    exports: {
      "./Note/Note.screen": "./src/Note/Note.screen.tsx",
      "./Note/Note.controller": "./src/Note/Note.controller.ts",
    },
    publishConfig: {
      exports: {
        "./Note/Note.screen": "./dist/Note/Note.screen.js",
        "./Note/Note.controller": "./dist/Note/Note.controller.js",
      },
    },
  });
  yield* setup.write("packages/notes/web/package.json", manifest);
  yield* setup.write("packages/notes/web/src/Note/Note.screen.tsx", "export {};\n");
  yield* setup.write("packages/notes/web/src/Note/Note.controller.ts", "export {};\n");
  yield* setup.register();
  return setup;
});
const filesystemRoles = [
  { name: "host", entry: "packages/notes/host/src/Adapters.ts", helper: "packages/notes/host/src/Host.ts" },
  {
    name: "web",
    entry: "packages/notes/web/src/Note/Note.screen.tsx",
    helper: "packages/notes/web/src/Note/Note.controller.ts",
  },
];
const filesystemSpecifier = Effect.fnUntraced(function* (absolute: string, form: string) {
  if (form === "absolute") return absolute;
  const path = yield* Path.Path;
  const url = yield* path.toFileUrl(absolute);
  if (form === "url-encoded") return Str.replace("Tasks.model.ts", "%54asks.model.ts")(url.href);
  if (form === "url-upper") return Str.replace(/^file:/u, "FiLe:")(url.href);
  if (form === "url-query") return `${url.href}?revision=1#source`;
  return url.href;
});

const fileOrderFixture = Effect.fnUntraced(function* (
  files: R.ReadonlyRecord<string, string>,
  specifier = "./Helper",
  exports: unknown = { ".": "./src/index.ts" }
) {
  const setup = yield* fixture();
  const directory = "packages/foundation/modeling/file-order";
  setup.workspaces.push(directory);
  const manifest = yield* encode({ name: "@beep/file-order", version: "0.0.0", exports });
  yield* setup.write(`${directory}/package.json`, manifest);
  const literal = yield* encode(specifier);
  yield* setup.write(`${directory}/src/index.ts`, `require(${literal});\n`);
  for (const [file, source] of R.toEntries(files)) yield* setup.write(`${directory}/src/${file}`, source);
  yield* setup.write("packages/notes/model/src/Notes.model.ts", 'import "@beep/file-order";\n');
  yield* setup.register();
  return setup;
});

const liveFoundation = [
  {
    directory: "packages/foundation/modeling/identity",
    prefix: "@beep/identity/",
    sources: import.meta.glob<string>("@beep/identity/**/*.ts", { eager: true, import: "default", query: "?raw" }),
    manifests: import.meta.glob<string>("@beep/identity/../package.json", {
      eager: true,
      import: "default",
      query: "?raw",
    }),
  },
  {
    directory: "packages/foundation/modeling/contract-kit",
    prefix: "@beep/contract-kit/",
    sources: import.meta.glob<string>("@beep/contract-kit/**/*.ts", { eager: true, import: "default", query: "?raw" }),
    manifests: import.meta.glob<string>("@beep/contract-kit/../package.json", {
      eager: true,
      import: "default",
      query: "?raw",
    }),
  },
  {
    directory: "packages/foundation/primitive/types",
    prefix: "@beep/types/",
    sources: import.meta.glob<string>("@beep/types/**/*.ts", { eager: true, import: "default", query: "?raw" }),
    manifests: import.meta.glob<string>("@beep/types/../package.json", {
      eager: true,
      import: "default",
      query: "?raw",
    }),
  },
];

it.effect.prop(
  "round-trips generated JSON export targets without changing their structure or evaluation order",
  [Arbitrary.schema(S.Record(S.String, S.Json))],
  Effect.fnUntraced(function* ([exports]) {
    const encoded = yield* encode({ exports });
    const decoded = yield* decodeExportManifest(encoded);
    expect(R.keys(decoded.exports)).toEqual(R.keys(exports));
    const reencoded = yield* encode(decoded);
    expect(reencoded).toBe(encoded);
  })
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer, TestConsole.layer), { timeout: "60 seconds" })(
  "model-first checkers",
  (it) => {
    it.effect(
      "accepts the actual scaffolder's sources and exact export mirrors without baseline entries",
      Effect.fnUntraced(function* () {
        const { scan } = yield* fixture();
        const scaffoldFindings = yield* scan;
        expect(scaffoldFindings).toEqual([]);
      })
    );

    it.effect(
      "plants wrong-role, retired, kind-folder and nested Module files",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        for (const file of [
          "Note/Bad.aggregate.ts",
          "Note/Bad.live.ts",
          "commands/Bad.command.ts",
          "Note/Nested/Bad.command.ts",
          "Bad.command.ts",
        ]) {
          yield* write(`packages/notes/contract/src/${file}`, "export const Bad = 1;\n");
        }
        const findings = yield* scan;
        expect(A.filter(findings, (entry) => entry.rule === "role-placement")).toHaveLength(5);
      })
    );

    it.effect(
      "plants wildcard exports, nonexistent targets, mirror drift and a non-reexport root",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/host/src/index.ts", "export const secret = 1;\n");
        const hostManifestJson = yield* encode({
          name: "@beep/notes-host",
          version: "0.0.0",
          exports: { ".": "./src/index.ts", "./*": "./src/*.ts", "./missing": "./src/missing.ts" },
          publishConfig: { exports: { ".": "./dist/wrong.js" } },
        });
        yield* write("packages/notes/host/package.json", hostManifestJson);
        const exportFindings = yield* scan;
        const findings = A.filter(exportFindings, (entry) => entry.rule === "exact-exports");
        for (const detail of [
          "wildcard",
          "targets no source",
          "publish mirror differs",
          "root entry must",
          "no exact export",
        ]) {
          expect(A.some(findings, (entry) => Str.includes(detail)(entry.detail))).toBe(true);
        }
      })
    );

    it.effect(
      "finds private cross-context imports through aliases, relative paths, exports, dynamic imports and import types",
      Effect.fnUntraced(function* () {
        const { write, addContext, register, scan } = yield* fixture();
        yield* addContext("other");
        yield* register();
        yield* write(
          "packages/notes/model/src/Note/Note.aggregate.ts",
          A.join(
            [
              'import { Note } from "@beep/other-model/Note/Note.aggregate";',
              'export * from "../../../../other/model/src/Note/Note.aggregate.ts";',
              'const load = () => import("@beep/other-model/Other.model");',
              'type Other = import("@beep/other-model/Other.model").OtherModel;',
              'const text = "import(\\"@beep/other-model/Fake\\")";',
              '// import("@beep/other-model/Comment")',
            ],
            "\n"
          )
        );
        const importFindings = yield* scan;
        const findings = A.filter(
          importFindings,
          (entry) =>
            entry.rule === "context-imports" &&
            Str.endsWith("Note.aggregate.ts")(entry.file) &&
            Str.includes("/notes/")(entry.file)
        );
        expect(findings).toHaveLength(4);
        expect(
          A.some(findings, (entry) => Str.includes("Fake")(entry.detail) || Str.includes("Comment")(entry.detail))
        ).toBe(false);
      })
    );

    it.effect(
      "allows a host to consume a foreign contract and rejects a model consuming that contract",
      Effect.fnUntraced(function* () {
        const { write, addContext, register, scan } = yield* fixture();
        yield* addContext("other");
        yield* register();
        const source = 'export { NoteId } from "@beep/other-contract/Note/Note.id";\n';
        yield* write("packages/notes/host/src/Adapters.ts", source);
        const hostFindings = yield* scan;
        expect(A.filter(hostFindings, (entry) => entry.rule === "context-imports")).toEqual([]);
        yield* write("packages/notes/model/src/Note/Note.aggregate.ts", source);
        const modelFindings = yield* scan;
        expect(A.some(modelFindings, (entry) => entry.rule === "context-imports")).toBe(true);
      })
    );

    it.effect(
      "follows a legal foundation entry to a forbidden driver and rejects unlisted entries",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge", "packages/drivers/driver");
        const bridgeManifestJson = yield* encode({
          name: "@beep/bridge",
          version: "0.0.0",
          exports: { ".": "./src/index.ts" },
        });
        yield* write("packages/foundation/modeling/bridge/package.json", bridgeManifestJson);
        yield* write("packages/foundation/modeling/bridge/src/index.ts", 'export * from "@beep/driver";\n');
        const driverManifestJson = yield* encode({
          name: "@beep/driver",
          version: "0.0.0",
          exports: { ".": "./src/index.ts" },
        });
        yield* write("packages/drivers/driver/package.json", driverManifestJson);
        yield* write("packages/drivers/driver/src/index.ts", "export const driver = 1;\n");
        yield* register();
        yield* write(
          "packages/notes/model/src/Note/Note.aggregate.ts",
          'import "@beep/bridge";\nimport "@beep/bridge/private";\n'
        );
        const bridgeFindings = yield* scan;
        const findings = A.filter(bridgeFindings, (entry) => entry.rule === "context-imports");
        expect(A.some(findings, (entry) => Str.includes("forbidden @beep/driver")(entry.detail))).toBe(true);
        expect(A.some(findings, (entry) => Str.includes("unlisted entry")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "rejects Node and React in a model, including nonliteral dynamic imports",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write(
          "packages/notes/model/src/Note/Note.aggregate.ts",
          'import "node:fs";\nimport "fs";\nimport "react";\nconst load = (target: string) => import(target);\n'
        );
        const runtimeFindings = yield* scan;
        expect(
          A.filter(
            runtimeFindings,
            (entry) =>
              entry.rule === "context-imports" && entry.file === "packages/notes/model/src/Note/Note.aggregate.ts"
          )
        ).toHaveLength(4);
      })
    );

    it.effect(
      "keeps the seven-role legacy shape legal and rejects mixing it into a modern context",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        for (const role of ["domain", "use-cases", "tables", "server", "client", "ui", "config"]) {
          workspaces.push(`packages/legacy/${role}`);
          const legacyManifestJson = yield* encode({
            name: `@beep/legacy-${role}`,
            version: "0.0.0",
            exports: { "./*": "./src/*.ts" },
          });
          yield* write(`packages/legacy/${role}/package.json`, legacyManifestJson);
        }
        yield* register();
        const legacyFindings = yield* scan;
        expect(legacyFindings).toEqual([]);
        workspaces.push("packages/notes/domain");
        const mixedManifestJson = yield* encode({ name: "@beep/notes-domain", version: "0.0.0" });
        yield* write("packages/notes/domain/package.json", mixedManifestJson);
        yield* register();
        const mixedFindings = yield* scan;
        expect(A.some(mixedFindings, (entry) => Str.includes("legacy role mixed")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "each planted rule fails the ratchet and stale baseline entries must be removed",
      Effect.fnUntraced(function* () {
        const { root, write } = yield* fixture();
        const initialFailures = yield* collectModelFirstRatchetFailures(root);
        expect(initialFailures).toEqual([]);
        yield* write("packages/notes/contract/src/Note/Bad.aggregate.ts", 'import "@beep/notes-model/Notes.model";\n');
        const failures = yield* collectModelFirstRatchetFailures(root);
        for (const rule of ["role-placement", "exact-exports", "context-imports"])
          expect(A.some(failures, (entry) => Str.startsWith(rule)(entry))).toBe(true);
        const staleBaselineJson = yield* encode({
          schemaVersion: "model-first-baseline/v1",
          rule: "role-placement",
          entries: ["removed.ts: old violation"],
        });
        yield* write("standards/model-first.role-placement.baseline.json", staleBaselineJson);
        const staleFailures = yield* collectModelFirstRatchetFailures(root);
        expect(A.some(staleFailures, (entry) => Str.includes("remove stale baseline")(entry))).toBe(true);
      })
    );

    it.effect(
      "checks listed prediction screens and rejects handler imports from web",
      Effect.fnUntraced(function* () {
        const { root, write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/notes/web");
        const webManifestJson = yield* encode({
          name: "@beep/notes-web",
          version: "0.0.0",
          exports: { "./Note/Note.screen": "./src/Note/Note.screen.tsx" },
          publishConfig: { exports: { "./Note/Note.screen": "./dist/Note/Note.screen.js" } },
        });
        yield* write("packages/notes/web/package.json", webManifestJson);
        const screen = "packages/notes/web/src/Note/Note.screen.tsx";
        yield* write(screen, 'import { Note } from "@beep/notes-model/Note/Note.aggregate";\n');
        yield* register();
        const unlistedScreenFindings = yield* scan;
        expect(A.some(unlistedScreenFindings, (entry) => entry.rule === "context-imports")).toBe(true);
        const listedScreensJson = yield* encode([screen]);
        yield* write("standards/model-first.prediction-screens.json", listedScreensJson);
        const listedScreenFindings = yield* collectModelFirstViolations(root);
        expect(listedScreenFindings).toEqual([]);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const adaptersFile = "packages/notes/host/src/Adapters.ts";
        const originalAdapters = yield* fs.readFileString(path.join(root, adaptersFile));
        yield* write(adaptersFile, 'import "@beep/notes-web/Note/Note.screen";\n');
        const hostWebFindings = yield* scan;
        expect(
          A.some(
            hostWebFindings,
            (entry) => entry.rule === "context-imports" && Str.includes("forbidden @beep/notes-web/")(entry.detail)
          )
        ).toBe(true);
        yield* write(adaptersFile, originalAdapters);
        yield* write(screen, 'import "@beep/notes-model/Note/NoteSummary.handler";\n');
        const handlerFindings = yield* scan;
        expect(A.some(handlerFindings, (entry) => entry.rule === "context-imports")).toBe(true);
      })
    );

    it.effect(
      "detects a model package placed outside its role directory",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/wrong/other");
        const wrongRoleManifestJson = yield* encode({ name: "@beep/wrong-model", version: "0.0.0" });
        yield* write("packages/wrong/other/package.json", wrongRoleManifestJson);
        yield* register();
        const misplacedFindings = yield* scan;
        expect(
          A.some(
            misplacedFindings,
            (entry) => entry.rule === "role-placement" && Str.includes("must live under")(entry.detail)
          )
        ).toBe(true);
      })
    );

    it.effect(
      "rejects changed export conditions even when the mirror has the same leaf targets",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        const mirrorManifestJson = yield* encode({
          name: "@beep/notes-host",
          version: "0.0.0",
          exports: { "./Host": { default: "./src/Host.ts" }, "./Adapters": "./src/Adapters.ts" },
          publishConfig: { exports: { "./Host": { browser: "./dist/Host.js" }, "./Adapters": "./dist/Adapters.js" } },
        });
        yield* write("packages/notes/host/package.json", mirrorManifestJson);
        const mirrorFindings = yield* scan;
        expect(A.some(mirrorFindings, (entry) => entry.detail === "publish mirror differs at ./Host")).toBe(true);
      })
    );

    it.effect(
      "keeps driver packages outside slice rules even when their leaf is a role word",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/drivers/host");
        const manifestJson = yield* encode({
          name: "@beep/host",
          version: "0.0.0",
          exports: { ".": "./src/index.ts" },
        });
        yield* write("packages/drivers/host/package.json", manifestJson);
        yield* write("packages/drivers/host/src/index.ts", "export const driver = 1;\n");
        yield* write("packages/notes/host/src/Adapters.ts", 'import "@beep/host";\n');
        yield* register();
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );

    it.effect(
      "accepts generated context imports through the live foundation source closure",
      Effect.fnUntraced(function* () {
        const { root, write, workspaces, register, scan } = yield* fixture();
        for (const pkg of liveFoundation) {
          const manifest = yield* S.decodeUnknownEffect(S.String)(R.values(pkg.manifests)[0]);
          yield* write(`${pkg.directory}/package.json`, manifest);
          if (!A.contains(workspaces, pkg.directory)) workspaces.push(pkg.directory);
          expect(R.keys(pkg.sources).length).toBeGreaterThan(0);
          for (const [name, source] of R.toEntries(pkg.sources)) {
            const relative = Str.includes("/src/")(name)
              ? Str.split(name, "/src/")[1]
              : Str.replace(pkg.prefix, "")(name);
            yield* write(`${pkg.directory}/src/${relative}`, source);
          }
        }
        yield* register();
        const findings = yield* scan;
        expect(findings).toEqual([]);
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const idFile = "packages/foundation/modeling/identity/src/Id.ts";
        const idSource = yield* fs.readFileString(path.join(root, idFile));
        expect(Str.includes('import type { Get, Paths } from "type-fest";')(idSource)).toBe(true);
        yield* write(
          idFile,
          Str.replace(
            'import type { Get, Paths } from "type-fest";',
            'import { Get, Paths } from "type-fest";'
          )(idSource)
        );
        const runtimeFindings = yield* scan;
        expect(A.some(runtimeFindings, (entry) => Str.includes("forbidden type-fest")(entry.detail))).toBe(true);
      })
    );

    for (const spelling of [
      { specifier: "./Hidden", file: "Hidden.ts" },
      { specifier: "./Hidden.js", file: "Hidden.ts" },
      { specifier: "./folder", file: "folder/index.ts" },
      { specifier: "./Hidden.js", file: "Hidden.js" },
      { specifier: "./Hidden.mjs", file: "Hidden.mts" },
    ]) {
      it.effect(
        `follows foundation code through ${spelling.specifier} to ${spelling.file}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/foundation/modeling/bridge");
          const manifest = yield* encode({
            name: "@beep/bridge",
            version: "0.0.0",
            exports: { ".": "./src/index.ts" },
          });
          yield* write("packages/foundation/modeling/bridge/package.json", manifest);
          yield* write("packages/foundation/modeling/bridge/src/index.ts", `import "${spelling.specifier}";\n`);
          yield* write(`packages/foundation/modeling/bridge/src/${spelling.file}`, 'import "node:fs";\n');
          yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge";\n');
          yield* register();
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
        })
      );
    }

    it.effect(
      "checks the second conditional foundation export branch",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge");
        const manifest = yield* encode({
          name: "@beep/bridge",
          version: "0.0.0",
          exports: { ".": { browser: "./src/safe.ts", default: "./src/Hidden.ts" } },
        });
        yield* write("packages/foundation/modeling/bridge/package.json", manifest);
        yield* write("packages/foundation/modeling/bridge/src/safe.ts", "export {};\n");
        yield* write("packages/foundation/modeling/bridge/src/Hidden.ts", 'import "node:fs";\n');
        yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge";\n');
        yield* register();
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("Hidden.ts imports forbidden node:fs")(entry.detail))).toBe(
          true
        );
      })
    );

    for (const rootTarget of ["./src/Notes.model.ts", { browser: "./src/index.ts", default: "./src/Notes.model.ts" }]) {
      it.effect(
        `checks actual root export targets ${S.is(S.String)(rootTarget) ? "direct" : "conditional"}`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fixture();
          const manifest = yield* encode({ name: "@beep/notes-model", version: "0.0.0", exports: { ".": rootTarget } });
          yield* write("packages/notes/model/package.json", manifest);
          yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
          const findings = yield* scan;
          expect(
            A.some(
              findings,
              (entry) =>
                entry.file === "packages/notes/model/src/Notes.model.ts" &&
                entry.detail === "root entry must contain only re-exports"
            )
          ).toBe(true);
        })
      );
    }

    for (const declaration of ['import { type Get } from "type-fest";', 'export { type Paths } from "type-fest";']) {
      it.effect(
        `rejects the runtime edge retained by ${declaration}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/foundation/modeling/bridge");
          const manifest = yield* encode({
            name: "@beep/bridge",
            version: "0.0.0",
            exports: { ".": "./src/index.ts" },
          });
          yield* write("packages/foundation/modeling/bridge/package.json", manifest);
          yield* write("packages/foundation/modeling/bridge/src/index.ts", declaration);
          yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge";');
          yield* register();
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("forbidden type-fest")(entry.detail))).toBe(true);
        })
      );
    }

    it.effect(
      "allows only type-only third-party edges declared inside legal foundation",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge");
        const manifest = yield* encode({ name: "@beep/bridge", version: "0.0.0", exports: { ".": "./src/index.ts" } });
        yield* write("packages/foundation/modeling/bridge/package.json", manifest);
        yield* write(
          "packages/foundation/modeling/bridge/src/index.ts",
          'import type { Get } from "type-fest";\nexport type { Paths } from "type-fest";\ntype Shape = import("type-fest").Paths<{}>;\n'
        );
        yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge";\n');
        yield* register();
        const allowed = yield* scan;
        expect(allowed).toEqual([]);
        yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import type { Get } from "type-fest";\n');
        const forbidden = yield* scan;
        expect(A.some(forbidden, (entry) => Str.includes("forbidden type-fest")(entry.detail))).toBe(true);
      })
    );

    for (const specifier of ["node:fs", "react"]) {
      it.effect(
        `retains the foundation type-only boundary for ${specifier}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/foundation/modeling/bridge");
          const manifest = yield* encode({
            name: "@beep/bridge",
            version: "0.0.0",
            exports: { ".": "./src/index.ts" },
          });
          yield* write("packages/foundation/modeling/bridge/package.json", manifest);
          yield* write(
            "packages/foundation/modeling/bridge/src/index.ts",
            `import type * as Forbidden from "${specifier}";\n`
          );
          yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge";\n');
          yield* register();
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes(`forbidden ${specifier}`)(entry.detail))).toBe(true);
        })
      );
    }

    it.effect(
      "reports unresolved relative source edges instead of treating them as terminal",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "./Missing";\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("imports missing ./Missing")(entry.detail))).toBe(true);
      })
    );

    for (const deny of ["exact", "pattern"]) {
      it.effect(
        `respects ${deny} export denials before broader wildcards`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/foundation/modeling/bridge");
          const exports =
            deny === "exact"
              ? { "./*": "./src/*.ts", "./internal/private": null }
              : { "./*": "./src/*.ts", "./internal/*": null };
          const manifest = yield* encode({ name: "@beep/bridge", version: "0.0.0", exports });
          yield* write("packages/foundation/modeling/bridge/package.json", manifest);
          yield* write("packages/foundation/modeling/bridge/src/internal/private.ts", "export const Private = 1;\n");
          yield* write("packages/notes/model/src/Note/Note.aggregate.ts", 'import "@beep/bridge/internal/private";\n');
          yield* register();
          const findings = yield* scan;
          expect(
            A.some(findings, (entry) => Str.includes("unlisted entry @beep/bridge/internal/private")(entry.detail))
          ).toBe(true);
        })
      );
    }

    it.effect(
      "checks a conditional root map without an explicit dot key",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        const manifest = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: { browser: "./src/index.ts", default: "./src/Notes.model.ts" },
        });
        yield* write("packages/notes/model/package.json", manifest);
        yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
        const findings = yield* scan;
        expect(
          A.some(
            findings,
            (entry) =>
              entry.file === "packages/notes/model/src/Notes.model.ts" &&
              entry.detail === "root entry must contain only re-exports"
          )
        ).toBe(true);
      })
    );

    it.effect(
      "accepts supported root and Module-local host surfaces with the minimal composers",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const packageFile = "packages/notes/host/package.json";
        const original = yield* fs.readFileString(path.join(root, packageFile));
        const manifest = yield* decodeExportManifest(original);
        const exports = { ...manifest.exports };
        for (const file of [
          "NotesApi.http.ts",
          "NotesApi.mcp.ts",
          "Notes.route.ts",
          "Note/Note.http.ts",
          "Note/Note.mcp.ts",
          "Note/Note.route.ts",
          "Config.ts",
          "Notes.cluster.ts",
          "Notes.descriptor.ts",
        ]) {
          exports[`./${Str.replace(/\.ts$/u, "")(file)}`] = `./src/${file}`;
          yield* write(`packages/notes/host/src/${file}`, "export {};\n");
        }
        const updated = yield* encode({
          name: "@beep/notes-host",
          version: "0.0.0",
          exports,
          publishConfig: {
            exports: R.map(exports, (target) =>
              S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
            ),
          },
        });
        yield* write(packageFile, updated);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );

    for (const declaration of ["direct", "model-closure", "helper", "unlisted", "foreign", "handler", "adapter"]) {
      it.effect(
        `checks the declaring prediction screen through a web root: ${declaration}`,
        Effect.fnUntraced(function* () {
          const { root, write, workspaces, register, addContext, scan } = yield* fixture();
          if (declaration === "foreign") yield* addContext("tasks");
          workspaces.push("packages/notes/web");
          const screen = "packages/notes/web/src/Note/Note.screen.tsx";
          const exports = {
            ".": "./src/index.ts",
            "./Note/Note.screen": "./src/Note/Note.screen.tsx",
            "./Note/Note.controller": "./src/Note/Note.controller.ts",
          };
          const manifest = yield* encode({
            name: "@beep/notes-web",
            version: "0.0.0",
            exports,
            publishConfig: {
              exports: R.map(exports, (target) =>
                Str.replace(/\.tsx?$/u, ".js")(Str.replace("./src/", "./dist/")(target))
              ),
            },
          });
          yield* write("packages/notes/web/package.json", manifest);
          yield* write("packages/notes/web/src/index.ts", 'export * from "./Note/Note.screen.tsx";\n');
          const specifier = predictionTargets[declaration] ?? "@beep/notes-model/Note/Note.aggregate";
          yield* write(
            screen,
            declaration === "helper" ? 'import "./Note.controller.ts";\n' : `import "${specifier}";\n`
          );
          yield* write(
            "packages/notes/web/src/Note/Note.controller.ts",
            declaration === "helper" ? `import "${specifier}";\n` : "export {};\n"
          );
          if (declaration === "model-closure") {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const modelFile = "packages/notes/model/package.json";
            const original = yield* fs.readFileString(path.join(root, modelFile));
            const model = yield* decodeExportManifest(original);
            const updated = yield* encode({
              name: "@beep/notes-model",
              version: "0.0.0",
              exports: { ...model.exports, "./Note/Note.rules": "./src/Note/Note.rules.ts" },
              publishConfig: {
                exports: R.map({ ...model.exports, "./Note/Note.rules": "./src/Note/Note.rules.ts" }, (target) =>
                  S.is(S.String)(target)
                    ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target))
                    : target
                ),
              },
            });
            yield* write(modelFile, updated);
            yield* write(
              "packages/notes/model/src/Note/Note.aggregate.ts",
              'import "./Note.rules.ts";\nexport const Note = 1;\n'
            );
            yield* write("packages/notes/model/src/Note/Note.rules.ts", "export const Rules = 1;\n");
          }
          const predictions = yield* encode(declaration === "unlisted" ? [] : [screen]);
          yield* write("standards/model-first.prediction-screens.json", predictions);
          yield* register();
          const findings = yield* scan;
          if (A.contains(["direct", "model-closure"], declaration)) expect(findings).toEqual([]);
          else
            expect(A.some(findings, (entry) => entry.rule === "context-imports" && entry.file === screen)).toBe(true);
        })
      );
    }

    it("runs model-first in every hosted Repo Sanity command inventory", () => {
      expect(A.some(CI_LANE_DESCRIPTORS, (lane) => lane.id === "repo-sanity" && lane.required)).toBe(true);
      for (const docsOnly of [false, true])
        for (const push of [false, true]) {
          const options = CiLaneRunOptions.make({
            affected: false,
            base: "origin/main",
            head: "HEAD",
            summarize: false,
            mode: "affected",
            to: "HEAD",
            last: false,
            changesetStatus: !push,
            validateEnvelopes: false,
            docsOnly,
            push,
          });
          const steps = ciLaneStepsForTesting("/repo", "repo-sanity", options);
          expect(A.filter(steps, (step) => A.join(step.args, " ") === "run beep lint model-first")).toHaveLength(1);
        }
    });

    it("routes the command and runs it in the required cheap-gate inventory", () => {
      expect(A.contains(LINT_POLICY_SUBCOMMANDS, "model-first")).toBe(true);
      const lane = A.findFirst(githubCheckCheapGateLanes("/repo"), (entry) => entry.id === "lint:model-first");
      expect(lane._tag).toBe("Some");
      if (lane._tag === "Some") expect(lane.value.tier).toBe("cheap-gates");
    });
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer, TestConsole.layer), { timeout: "60 seconds" })(
  "model-first rejection paths and command",
  (it) => {
    for (const probe of [
      { name: "null denial", source: null, mirror: null },
      { name: "mirror-only entry", source: undefined, mirror: "./dist/Missing.js" },
      { name: "invalid numeric target", source: 42, mirror: 42 },
      { name: "invalid conditional mirror", source: { default: "./src/Notes.model.ts" }, mirror: 7 },
    ]) {
      it.effect(
        `validates publish mirrors for ${probe.name}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          const file = "packages/notes/model/package.json";
          const manifest = yield* readExports(root, file);
          const mirror = R.map(manifest.exports, (target) =>
            S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
          );
          const updated = yield* encode({
            name: "@beep/notes-model",
            version: "0.0.0",
            exports: { ...manifest.exports, "./Probe": probe.source },
            publishConfig: { exports: { ...mirror, "./Probe": probe.mirror } },
          });
          yield* write(file, updated);
          const findings = yield* scan;
          if (probe.name === "null denial") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => entry.detail === "publish mirror differs at ./Probe")).toBe(true);
        })
      );
    }

    it.effect(
      "rejects missing modern export maps and workspace entries without an export map",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge");
        const bridge = yield* encode({ name: "@beep/bridge", version: "0.0.0" });
        const model = yield* encode({ name: "@beep/notes-model", version: "0.0.0" });
        yield* write("packages/foundation/modeling/bridge/package.json", bridge);
        yield* write("packages/notes/model/package.json", model);
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/bridge";\n');
        yield* register();
        const findings = yield* scan;
        expect(A.some(findings, (entry) => entry.detail === "missing exact export map")).toBe(true);
        expect(A.some(findings, (entry) => Str.includes("unlisted entry @beep/bridge")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "rejects unowned root and partial shared paths from a pure model",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "../../../..";\nimport "../../../shared";\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("forbidden ../../../..")(entry.detail))).toBe(true);
        expect(A.some(findings, (entry) => Str.includes("forbidden ../../../shared")(entry.detail))).toBe(true);
      })
    );

    for (const source of [
      "type Shape = import(Foreign).Shape;",
      "type Shape = import(42).Shape;",
      "import Unknown = require(target);",
    ]) {
      it.effect(
        `fails closed on an unsupported module edge: ${source}`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fixture();
          yield* write("packages/notes/model/src/Notes.model.ts", source);
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("unresolvable import")(entry.detail))).toBe(true);
        })
      );
    }

    for (const typeOnly of [false, true]) {
      it.effect(
        `checks foundation import-equals with declaration-level type erasure: ${typeOnly}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/foundation/modeling/bridge");
          const manifest = yield* encode({
            name: "@beep/bridge",
            version: "0.0.0",
            exports: { ".": "./src/index.ts" },
          });
          yield* write("packages/foundation/modeling/bridge/package.json", manifest);
          yield* write(
            "packages/foundation/modeling/bridge/src/index.ts",
            `import ${typeOnly ? "type " : ""}Shape = require("type-fest");`
          );
          yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/bridge";\n');
          yield* register();
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("forbidden type-fest")(entry.detail))).toBe(!typeOnly);
        })
      );
    }

    for (const role of ["domain", "contract"]) {
      it.effect(
        `permits only the legacy shared kernel from a model: ${role}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, addContext, scan } = yield* fixture();
          if (role === "contract") yield* addContext("shared");
          else {
            workspaces.push("packages/shared/domain");
            const manifest = yield* encode({
              name: "@beep/shared-domain",
              version: "0.0.0",
              exports: { ".": "./src/index.ts" },
            });
            yield* write("packages/shared/domain/package.json", manifest);
            yield* write("packages/shared/domain/src/index.ts", "export {};\n");
          }
          const specifier = role === "domain" ? "@beep/shared-domain" : "@beep/shared-contract/Note/Note.id";
          yield* write("packages/notes/model/src/Notes.model.ts", `import "${specifier}";\n`);
          yield* register();
          const findings = yield* scan;
          if (role === "domain") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => Str.includes(`forbidden ${specifier}`)(entry.detail))).toBe(true);
        })
      );
    }

    it.effect(
      "checks existing host assets as terminals and follows extensionless source files",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/host/src/Adapters.ts", 'import "./Data.json";\nimport "./Plain";\n');
        yield* write("packages/notes/host/src/Data.json", "{}");
        yield* write("packages/notes/host/src/Plain", "export {};\n");
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );

    it.effect(
      "rejects host relative imports that escape the workspace before filesystem traversal",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/host/src/Adapters.ts", 'import "../../../../../escape.ts";\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("outside the workspace")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "rejects mismatched package names and the resulting missing required role identity",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const updated = yield* encode({ name: "@beep/incorrect-model", version: "0.0.0", exports: manifest.exports });
        yield* write(file, updated);
        const findings = yield* scan;
        expect(A.some(findings, (entry) => entry.detail === "package name does not match context and role")).toBe(true);
        expect(A.some(findings, (entry) => entry.detail === "missing model package")).toBe(true);
      })
    );

    it.effect(
      "rejects swapped baseline rule identities and duplicate finding rows",
      Effect.fnUntraced(function* () {
        const { root, write } = yield* fixture();
        const baseline = yield* encode({
          schemaVersion: "model-first-baseline/v1",
          rule: "exact-exports",
          entries: ["removed.ts: old", "removed.ts: old"],
        });
        yield* write("standards/model-first.role-placement.baseline.json", baseline);
        const failures = yield* collectModelFirstRatchetFailures(root);
        expect(A.contains(failures, "role-placement: baseline rule mismatch")).toBe(true);
        expect(A.contains(failures, "role-placement: duplicate baseline entries")).toBe(true);
      })
    );

    it.effect(
      "runs the command with a discovered root and reports a typed refusal for violations",
      Effect.fnUntraced(function* () {
        const { write } = yield* fixture(process.cwd());
        yield* write("bun.lock", "");
        yield* runModelFirstLint();
        const logs = yield* TestConsole.logLines;
        expect(A.contains(logs, "[model-first] OK: role placement, exact exports and context imports")).toBe(true);
        yield* write("packages/notes/contract/src/Note/Bad.aggregate.ts", "export const Bad = 1;\n");
        const outcome = yield* Effect.result(runModelFirstLint());
        assertFailure(
          outcome,
          CliReportedExit.make({ message: "model-first: architecture violations found", exitCode: 1 })
        );
        const errors = yield* TestConsole.errorLines;
        expect(
          A.some(errors, (line) => S.is(S.String)(line) && Str.includes("[model-first] role-placement")(line))
        ).toBe(true);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first ordered export targets",
  (it) => {
    for (const probe of [
      {
        name: "matching nested fallback arrays",
        source: [
          "./src/Notes.model.ts",
          [],
          [null, { browser: ["./src/Note/Note.aggregate.ts"], default: [["./src/Notes.model.ts"]] }],
        ],
        mirror: [
          "./dist/Notes.model.js",
          [],
          [null, { browser: ["./dist/Note/Note.aggregate.js"], default: [["./dist/Notes.model.js"]] }],
        ],
        matches: true,
      },
      {
        name: "changed nested fallback order",
        source: [["./src/Notes.model.ts", "./src/Note/Note.aggregate.ts"]],
        mirror: [["./dist/Note/Note.aggregate.js", "./dist/Notes.model.js"]],
        matches: false,
      },
      {
        name: "changed fallback cardinality",
        source: ["./src/Notes.model.ts", "./src/Note/Note.aggregate.ts"],
        mirror: ["./dist/Notes.model.js"],
        matches: false,
      },
      {
        name: "replaced fallback array with a scalar",
        source: ["./src/Notes.model.ts"],
        mirror: "./dist/Notes.model.js",
        matches: false,
      },
      {
        name: "reversed browser and default conditions",
        source: { browser: "./src/Notes.model.ts", default: "./src/Note/Note.aggregate.ts" },
        mirror: { default: "./dist/Note/Note.aggregate.js", browser: "./dist/Notes.model.js" },
        matches: false,
      },
      {
        name: "reversed nested conditions",
        source: {
          node: { browser: "./src/Notes.model.ts", default: "./src/Note/Note.aggregate.ts" },
          default: "./src/Notes.model.ts",
        },
        mirror: {
          node: { default: "./dist/Note/Note.aggregate.js", browser: "./dist/Notes.model.js" },
          default: "./dist/Notes.model.js",
        },
        matches: false,
      },
    ]) {
      it.effect(
        `preserves export target structure and evaluation order: ${probe.name}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          const file = "packages/notes/model/package.json";
          const manifest = yield* readExports(root, file);
          const published = R.map(manifest.exports, (target) =>
            S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
          );
          const updated = yield* encode({
            name: "@beep/notes-model",
            version: "0.0.0",
            exports: { ...manifest.exports, "./Probe": probe.source },
            publishConfig: { exports: { ...published, "./Probe": probe.mirror } },
          });
          yield* write(file, updated);
          const findings = yield* scan;
          if (probe.matches) expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => entry.detail === "publish mirror differs at ./Probe")).toBe(true);
        })
      );
    }

    it.effect(
      "ignores harmless top-level subpath map reordering",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const published = R.map(manifest.exports, (target) =>
          S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
        );
        const reversed = R.fromEntries(A.reverse(R.toEntries(published)));
        expect(R.keys(reversed)).not.toEqual(R.keys(manifest.exports));
        const updated = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: manifest.exports,
          publishConfig: { exports: reversed },
        });
        yield* write(file, updated);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );

    it.effect(
      "follows every nested fallback array target in an allowed foundation entry",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge");
        const manifest = yield* encode({
          name: "@beep/bridge",
          version: "0.0.0",
          exports: { ".": ["./src/safe.ts", [{ browser: "./src/safe.ts", default: ["./src/Hidden.ts"] }]] },
        });
        yield* write("packages/foundation/modeling/bridge/package.json", manifest);
        yield* write("packages/foundation/modeling/bridge/src/safe.ts", "export {};\n");
        yield* write("packages/foundation/modeling/bridge/src/Hidden.ts", 'import "node:fs";\n');
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/bridge";\n');
        yield* register();
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("imports forbidden node:fs")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "enforces root purity on every nested fallback target",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const updated = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: { ...manifest.exports, ".": ["./src/index.ts", ["./src/Notes.model.ts"]] },
        });
        yield* write(file, updated);
        yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
        const findings = yield* scan;
        expect(
          A.some(
            findings,
            (entry) =>
              entry.file === "packages/notes/model/src/Notes.model.ts" &&
              entry.detail === "root entry must contain only re-exports"
          )
        ).toBe(true);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first manifest and baseline authority",
  (it) => {
    const shapes = [
      { name: "root string", source: "./src/index.ts", mirror: "./dist/index.js" },
      {
        name: "root fallback array",
        source: [null, { browser: "./src/index.ts", default: ["./src/index.ts"] }],
        mirror: [null, { browser: "./dist/index.js", default: ["./dist/index.js"] }],
      },
      {
        name: "root conditions",
        source: { browser: "./src/index.ts", default: "./src/index.ts" },
        mirror: { browser: "./dist/index.js", default: "./dist/index.js" },
      },
      { name: "subpath map", source: { ".": "./src/index.ts" }, mirror: { ".": "./dist/index.js" } },
    ];
    for (const shape of shapes) {
      it.effect(
        `accepts discovery-legal exports in an unrelated workspace: ${shape.name}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("apps/independent");
          const manifest = yield* encode({
            name: "@beep/independent",
            version: "0.0.0",
            exports: shape.source,
            publishConfig: { exports: shape.mirror },
          });
          yield* write("apps/independent/package.json", manifest);
          yield* register();
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
      it.effect(
        `accepts exact modern root targets and publish mirrors: ${shape.name}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/notes/web");
          const manifest = yield* encode({
            name: "@beep/notes-web",
            version: "0.0.0",
            exports: shape.source,
            publishConfig: { exports: shape.mirror },
          });
          yield* write("packages/notes/web/package.json", manifest);
          yield* write("packages/notes/web/src/index.ts", "");
          yield* register();
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
    }
    for (const probe of [
      { name: "boolean root", source: true },
      { name: "invalid fallback member", source: ["./src/index.ts", true] },
      { name: "invalid conditional member", source: { browser: "./src/index.ts", default: true } },
      { name: "mixed subpaths and conditions", source: { ".": "./src/index.ts", browser: "./src/index.ts" } },
      { name: "subpath nested beneath a condition", source: { browser: { ".": "./src/index.ts" } } },
    ]) {
      it.effect(
        `reports invalid modern export structure: ${probe.name}`,
        Effect.fnUntraced(function* () {
          const { write, workspaces, register, scan } = yield* fixture();
          workspaces.push("packages/notes/web");
          const manifest = yield* encode({
            name: "@beep/notes-web",
            version: "0.0.0",
            exports: probe.source,
            publishConfig: { exports: probe.source },
          });
          yield* write("packages/notes/web/package.json", manifest);
          yield* write("packages/notes/web/src/index.ts", "");
          yield* register();
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.startsWith("invalid export")(entry.detail))).toBe(true);
        })
      );
    }
    for (const publishConfig of [undefined, {}]) {
      it.effect(
        `requires the scaffold publish mirror even for a private modern package: ${String(publishConfig)}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          const file = "packages/notes/model/package.json";
          const manifest = yield* readExports(root, file);
          const updated = yield* encode({
            name: "@beep/notes-model",
            version: "0.0.0",
            private: true,
            exports: manifest.exports,
            publishConfig,
          });
          yield* write(file, updated);
          const findings = yield* scan;
          expect(A.some(findings, (entry) => entry.detail === "missing publish export mirror")).toBe(true);
        })
      );
    }
    for (const shallow of [false, true]) {
      it.effect(
        `new matching baseline exceptions cannot suppress findings without a base ref: shallow=${shallow}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          if (shallow) yield* write(".git/shallow", "0000000000000000000000000000000000000000\n");
          const initial = yield* collectModelFirstRatchetFailures(root);
          expect(initial).toEqual([]);
          yield* write("packages/notes/contract/src/Note/Bad.aggregate.ts", "export {};\n");
          const findings = yield* scan;
          expect(findings.length).toBeGreaterThan(0);
          for (const rule of ["role-placement", "exact-exports", "context-imports"]) {
            const baseline = yield* encode({
              schemaVersion: "model-first-baseline/v1",
              rule,
              entries: A.map(
                A.filter(findings, (entry) => entry.rule === rule),
                (entry) => `${entry.file}: ${entry.detail}`
              ),
            });
            yield* write(`standards/model-first.${rule}.baseline.json`, baseline);
          }
          const failures = yield* collectModelFirstRatchetFailures(root);
          for (const entry of findings)
            expect(A.contains(failures, `${entry.rule}: ${entry.file}: ${entry.detail}`)).toBe(true);
          expect(A.some(failures, (entry) => Str.includes("empty day-one baseline")(entry))).toBe(true);
        })
      );
    }
    it.effect(
      "follows root fallback import closures after normalizing their package manifest",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, addContext, scan } = yield* fixture();
        yield* addContext("tasks");
        workspaces.push("packages/notes/web");
        const manifest = yield* encode({
          name: "@beep/notes-web",
          version: "0.0.0",
          exports: [null, { default: "./src/index.ts" }],
          publishConfig: { exports: [null, { default: "./dist/index.js" }] },
        });
        yield* write("packages/notes/web/package.json", manifest);
        yield* write("packages/notes/web/src/index.ts", 'export * from "@beep/tasks-model/Tasks.model";\n');
        yield* register();
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("forbidden @beep/tasks-model")(entry.detail))).toBe(true);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first filesystem edges",
  (it) => {
    for (const role of filesystemRoles) {
      for (const form of ["absolute", "url", "url-encoded", "url-upper"]) {
        it.effect(
          `checks foreign model files from ${role.name} through ${form}`,
          Effect.fnUntraced(function* () {
            const { root, write, addContext, register, scan } = yield* filesystemFixture();
            const path = yield* Path.Path;
            yield* addContext("tasks");
            yield* register();
            const specifier = yield* filesystemSpecifier(
              path.join(root, "packages/tasks/model/src/Tasks.model.ts"),
              form
            );
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            const findings = yield* scan;
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes(`forbidden ${specifier}`)(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
      for (const form of ["absolute", "url", "url-query"]) {
        it.effect(
          `accepts safe local ${role.name} imports through ${form}`,
          Effect.fnUntraced(function* () {
            const { root, write, scan } = yield* filesystemFixture();
            const path = yield* Path.Path;
            const specifier = yield* filesystemSpecifier(path.join(root, role.helper), form);
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            const findings = yield* scan;
            expect(findings).toEqual([]);
          })
        );
      }
      it.effect(
        `retains normal package import controls for ${role.name}`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* filesystemFixture();
          yield* write(role.entry, 'import "@beep/notes-contract/Note/Note.id";\n');
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
      for (const form of ["absolute", "url"]) {
        it.effect(
          `follows a safe ${role.name} filesystem helper into a forbidden transitive model: ${form}`,
          Effect.fnUntraced(function* () {
            const { root, write, addContext, register, scan } = yield* filesystemFixture();
            const path = yield* Path.Path;
            yield* addContext("tasks");
            yield* register();
            const specifier = yield* filesystemSpecifier(path.join(root, role.helper), form);
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            yield* write(role.helper, 'import "@beep/tasks-model/Tasks.model";\n');
            const findings = yield* scan;
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes(`${role.helper} imports forbidden`)(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first filesystem containment",
  (it) => {
    for (const role of filesystemRoles) {
      for (const destination of ["existing", "missing", "traversal", "parent"]) {
        for (const form of ["absolute", "url"]) {
          it.effect(
            `rejects ${role.name} ${form} outside checkout: ${destination}`,
            Effect.fnUntraced(function* () {
              const { root, write, scan } = yield* filesystemFixture();
              const path = yield* Path.Path;
              yield* write("../outside/Foreign.model.ts", "export {};\n");
              const destinations: R.ReadonlyRecord<string, string> = {
                existing: path.resolve(root, "../outside/Foreign.model.ts"),
                missing: path.resolve(root, "../outside/Missing.model.ts"),
                traversal: `${root}/packages/notes/host/src/../../../../../outside/Foreign.model.ts`,
                parent: path.dirname(root),
              };
              const absolute = yield* S.decodeUnknownEffect(S.String)(destinations[destination]);
              const specifier = yield* filesystemSpecifier(absolute, form);
              const literal = yield* encode(specifier);
              yield* write(role.entry, `import ${literal};\n`);
              const findings = yield* scan;
              expect(
                A.some(
                  findings,
                  (entry) => entry.file === role.entry && Str.includes("outside the workspace")(entry.detail)
                )
              ).toBe(true);
            })
          );
        }
      }
      it.effect(
        `normalizes encoded parent segments in an outside ${role.name} file URL`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* filesystemFixture();
          const path = yield* Path.Path;
          const rootUrl = yield* path.toFileUrl(root);
          const specifier = `${rootUrl.href}/%2e%2e/outside/Missing.model.ts`;
          const literal = yield* encode(specifier);
          yield* write(role.entry, `import ${literal};\n`);
          const findings = yield* scan;
          expect(
            A.some(
              findings,
              (entry) => entry.file === role.entry && Str.includes("outside the workspace")(entry.detail)
            )
          ).toBe(true);
        })
      );
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first file URL refusal",
  (it) => {
    for (const role of filesystemRoles) {
      for (const specifier of [
        "file://remote.invalid/source.ts",
        "file:///tmp/%2Fsource.ts",
        "file:///tmp/%ZZsource.ts",
        "file://[broken",
      ]) {
        it.effect(
          `reports an unresolvable ${role.name} file URL: ${specifier}`,
          Effect.fnUntraced(function* () {
            const { write, scan } = yield* filesystemFixture();
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            const findings = yield* scan;
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes(`unresolvable file URL ${specifier}`)(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, BunPath.layer), { timeout: "60 seconds" })(
  "model-first concrete Bun filesystem URLs",
  (it) => {
    for (const role of filesystemRoles) {
      for (const specifier of [
        "file://remote.invalid/source.ts",
        "file:///tmp/%2Fsource.ts",
        "file:///tmp/%ZZsource.ts",
        "file://[broken",
        "file:///tmp/%FFsource.ts",
        "file:///tmp/%E0%A4%A",
        "file:///tmp/%00source.ts",
        "file:///tmp/\u0000source.ts",
      ]) {
        it.effect(
          `rejects malformed file URLs with concrete BunPath for ${role.name}: ${specifier}`,
          Effect.fnUntraced(function* () {
            const { write, scan } = yield* filesystemFixture();
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            const findings = yield* scan;
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes("unresolvable file URL")(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
      it.effect(
        `preserves literal percent paths and ignores query/fragment with BunPath for ${role.name}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* filesystemFixture(`/repo/model-first-${role.name}-100%`);
          const path = yield* Path.Path;
          const url = yield* path.toFileUrl(path.join(root, role.helper));
          const specifier = `${url.href}?part=%FF#%E0%A4%A`;
          expect(Str.includes("%25")(specifier)).toBe(true);
          const literal = yield* encode(specifier);
          yield* write(role.entry, `import ${literal};\n`);
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
      it.effect(
        `checks foreign model file URLs through concrete BunPath for ${role.name}`,
        Effect.fnUntraced(function* () {
          const { root, write, addContext, register, scan } = yield* filesystemFixture();
          const path = yield* Path.Path;
          yield* addContext("tasks");
          yield* register();
          const specifier = yield* filesystemSpecifier(
            path.join(root, "packages/tasks/model/src/Tasks.model.ts"),
            "url"
          );
          const literal = yield* encode(specifier);
          yield* write(role.entry, `import ${literal};\n`);
          const findings = yield* scan;
          expect(
            A.some(findings, (entry) => entry.file === role.entry && Str.includes("imports forbidden")(entry.detail))
          ).toBe(true);
        })
      );
      for (const form of ["absolute", "relative"]) {
        it.effect(
          `rejects NULs in a ${role.name} ${form} path before filesystem access`,
          Effect.fnUntraced(function* () {
            const { root, write, scan } = yield* filesystemFixture();
            const path = yield* Path.Path;
            const specifier = form === "absolute" ? path.join(root, "bad\u0000.ts") : "./bad\u0000.ts";
            const literal = yield* encode(specifier);
            yield* write(role.entry, `import ${literal};\n`);
            const findings = yield* scan;
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes("unresolvable filesystem path")(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
      for (const result of ["empty", "relative", "nul"]) {
        it.effect(
          `rejects an unusable ${result} file destination for ${role.name}`,
          Effect.fnUntraced(function* () {
            const { root, write, scan } = yield* filesystemFixture();
            const path = yield* Path.Path;
            const url = yield* path.toFileUrl(path.join(root, role.helper));
            const literal = yield* encode(url.href);
            yield* write(role.entry, `import ${literal};\n`);
            const destinations: R.ReadonlyRecord<string, string> = {
              empty: "",
              relative: "relative.ts",
              nul: path.join(root, "bad\u0000.ts"),
            };
            const destination = yield* S.decodeUnknownEffect(S.String)(destinations[result]);
            const provider: Path.Path = { ...path, fromFileUrl: () => Effect.succeed(destination) };
            const findings = yield* scan.pipe(Effect.provideService(Path.Path, provider));
            expect(
              A.some(
                findings,
                (entry) => entry.file === role.entry && Str.includes("unresolvable file URL")(entry.detail)
              )
            ).toBe(true);
          })
        );
      }
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first file before directory",
  (it) => {
    const safe = "export {};\n";
    const forbidden = 'import "node:fs";\n';
    const cases: ReadonlyArray<{
      name: string;
      files: R.ReadonlyRecord<string, string>;
      specifier: string;
      forbidden: boolean;
    }> = [
      {
        name: "JavaScript file shadows directory",
        files: { "Helper.js": safe, "Helper/index.js": forbidden },
        specifier: "./Helper",
        forbidden: false,
      },
      {
        name: "TypeScript file shadows directory",
        files: { "Helper.ts": safe, "Helper/index.ts": forbidden },
        specifier: "./Helper",
        forbidden: false,
      },
      {
        name: "JavaScript directory fallback",
        files: { "Helper/index.js": forbidden },
        specifier: "./Helper",
        forbidden: true,
      },
      {
        name: "TypeScript directory fallback",
        files: { "Helper/index.ts": forbidden },
        specifier: "./Helper",
        forbidden: true,
      },
      {
        name: "selected JavaScript file is traced",
        files: { "Helper.js": forbidden, "Helper/index.js": safe },
        specifier: "./Helper",
        forbidden: true,
      },
      {
        name: "selected TypeScript file is traced",
        files: { "Helper.ts": forbidden, "Helper/index.ts": safe },
        specifier: "./Helper",
        forbidden: true,
      },
      {
        name: "exact extensionless file shadows suffixed files",
        files: { Helper: safe, "Helper.js": forbidden, "Helper.ts": forbidden },
        specifier: "./Helper",
        forbidden: false,
      },
      {
        name: "selected exact extensionless file is traced",
        files: { Helper: forbidden, "Helper.js": safe },
        specifier: "./Helper",
        forbidden: true,
      },
      {
        name: "JavaScript source replacement stays checked",
        files: { "Helper.js": safe, "Helper.ts": forbidden },
        specifier: "./Helper.js",
        forbidden: true,
      },
      {
        name: "module source replacement stays checked",
        files: { "Helper.mjs": safe, "Helper.mts": forbidden },
        specifier: "./Helper.mjs",
        forbidden: true,
      },
      {
        name: "CommonJS source replacement stays checked",
        files: { "Helper.cjs": safe, "Helper.cts": forbidden },
        specifier: "./Helper.cjs",
        forbidden: true,
      },
    ];
    for (const probe of cases) {
      it.effect(
        probe.name,
        Effect.fnUntraced(function* () {
          const { scan } = yield* fileOrderFixture(probe.files, probe.specifier);
          const findings = yield* scan;
          if (probe.forbidden)
            expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
          else expect(findings).toEqual([]);
        })
      );
    }
    for (const extension of ["js", "ts"]) {
      for (const suffix of ["/", "/."]) {
        it.effect(
          `retains explicit directory intent for ${extension} through ${suffix}`,
          Effect.fnUntraced(function* () {
            const { scan } = yield* fileOrderFixture(
              { [`Helper.${extension}`]: safe, [`Helper/index.${extension}`]: forbidden },
              `./Helper${suffix}`
            );
            const findings = yield* scan;
            expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
          })
        );
      }
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first declared resolution targets",
  (it) => {
    for (const form of ["absolute", "url"]) {
      for (const suffix of ["", "/", "/."]) {
        it.effect(
          `retains file and directory intent for ${form} with suffix ${suffix}`,
          Effect.fnUntraced(function* () {
            const { root, write, scan } = yield* fileOrderFixture({
              "Helper.js": "export {};\n",
              "Helper/index.js": 'import "node:fs";\n',
            });
            const path = yield* Path.Path;
            const base = yield* filesystemSpecifier(
              path.join(root, "packages/foundation/modeling/file-order/src/Helper"),
              form
            );
            const literal = yield* encode(`${base}${suffix}`);
            yield* write("packages/foundation/modeling/file-order/src/index.ts", `require(${literal});\n`);
            const findings = yield* scan;
            if (suffix === "") expect(findings).toEqual([]);
            else expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
          })
        );
      }
    }
    for (const exports of [
      ["./src/Helper", "./src/Helper/"],
      [{ default: "./src/Helper" }, { browser: ["./src/Helper/."] }],
    ]) {
      it.effect(
        `checks every separately declared file and directory target: ${String(exports)}`,
        Effect.fnUntraced(function* () {
          const { scan } = yield* fileOrderFixture(
            { "Helper.js": "export {};\n", "Helper/index.js": 'import "node:fs";\n' },
            "./Helper",
            exports
          );
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
        })
      );
    }
    for (const suffix of ["", "/"]) {
      it.effect(
        `preserves file and directory selection through a foundation wildcard: ${suffix}`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fileOrderFixture(
            { "Helper.js": "export {};\n", "Helper/index.js": 'import "node:fs";\n' },
            "./Helper",
            { "./*": "./src/*" }
          );
          const literal = yield* encode(`@beep/file-order/Helper${suffix}`);
          yield* write("packages/notes/model/src/Notes.model.ts", `import ${literal};\n`);
          const findings = yield* scan;
          if (suffix === "") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
        })
      );
    }
    it.effect(
      "rejects the filesystem-root URL outside the checkout",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("packages/notes/host/src/Adapters.ts", 'require("file:///");\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("outside the workspace: file:///")(entry.detail))).toBe(true);
      })
    );
    it.effect(
      "rejects an unowned root source file from a pure model",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("Root.ts", "export {};\n");
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "../../../../Root.ts";\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("forbidden ../../../../Root.ts")(entry.detail))).toBe(true);
      })
    );
    it.effect(
      "preserves an explicit checkout-root directory without turning it into an absolute slash",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        yield* write("index.js", "export {};\n");
        const literal = yield* encode(`${root}/.`);
        yield* write("packages/notes/host/src/Adapters.ts", `require(${literal});\n`);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
  }
);
