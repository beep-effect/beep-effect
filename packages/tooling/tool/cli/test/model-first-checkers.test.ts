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
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { expect, it } from "@effect/vitest";
import { assertFailure } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";

const encode = S.encodeEffect(S.fromJsonString(S.Unknown, { space: 2 }));
const ExportManifest = S.Struct({ exports: S.Record(S.String, S.Unknown) });
const decodeExportManifest = S.decodeEffect(S.fromJsonString(ExportManifest));
const decodePackageManifest = S.decodeEffect(S.fromJsonString(S.Record(S.String, S.Unknown)));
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

const writePackageAliases = Effect.fnUntraced(function* (root: string, directory: string, imports: unknown) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, directory, "package.json");
  const manifestSource = yield* fs.readFileString(file);
  const manifest = yield* decodePackageManifest(manifestSource);
  const encodedValue = yield* encode({ ...manifest, imports });
  yield* fs.writeFileString(file, encodedValue);
});

const installPhysicalSourceLink = Effect.fnUntraced(function* (root: string, form: string, target: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const host = path.join(root, "packages/notes/host/src");
  const entry = path.join(host, "Adapters.ts");
  if (form === "enumerated") {
    yield* fs.remove(entry);
    yield* fs.symlink(target, entry);
    return;
  }
  if (form === "directory") {
    yield* fs.symlink(path.dirname(target), path.join(host, "Linked"));
    yield* fs.writeFileString(entry, 'import "./Linked/Marker";\n');
    return;
  }
  const linked = path.join(host, "Host.ts");
  const next = path.join(host, "Second");
  yield* fs.remove(linked);
  if (form === "two-hops") yield* fs.symlink(target, next);
  yield* fs.symlink(form === "two-hops" ? next : target, linked);
  const specifier = form === "alias" ? "#physical" : "./Host.ts";
  yield* fs.writeFileString(entry, `import ${yield* encode(specifier)};\n`);
  if (form === "alias") yield* writePackageAliases(root, "packages/notes/host", { "#physical": "./src/Host.ts" });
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
  "model-first template imports",
  (it) => {
    for (const loader of ["import", "require"]) {
      it.effect(
        `follows fixed template literals in ${loader} calls`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fixture();
          const entry = "packages/notes/model/src/Notes.model.ts";
          const helper = "packages/notes/model/src/Note/Note.aggregate.ts";
          yield* write(entry, `${loader}(\`./Note/Note.aggregate.ts\`);\n`);
          yield* write(helper, "export {};\n");
          const safeFindings = yield* scan;
          expect(safeFindings).toEqual([]);
          yield* write(helper, 'import "node:fs";\n');
          const findings = yield* scan;
          expect(
            A.some(findings, (item) => item.file === entry && Str.includes("forbidden node:fs")(item.detail))
          ).toBe(true);
        })
      );

      it.effect(
        `rejects interpolated template literals in ${loader} calls`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fixture();
          const entry = "packages/notes/model/src/Note/Note.aggregate.ts";
          yield* write(entry, `${loader}(\`./\${name}.ts\`);\n`);
          const findings = yield* scan;
          expect(
            A.some(findings, (item) => item.file === entry && Str.includes("unresolvable dynamic import")(item.detail))
          ).toBe(true);
        })
      );
    }
  }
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
    it.effect(
      "selects nonempty workspace captures after exact keys and before broader fallback",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fileOrderFixture({ "Safe.ts": safe, "Blocked.ts": forbidden }, "./Helper", {
          "./app/*.js": "./src/Safe.ts",
          "./app/exact.js": "./src/Blocked.ts",
          "./*": "./src/Blocked.ts",
        });
        for (const name of [".js", "exact.js", "valid.js"]) {
          yield* write("packages/notes/model/src/Notes.model.ts", `import "@beep/file-order/app/${name}";\n`);
          const findings = yield* scan;
          if (name === "valid.js") expect(findings).toEqual([]);
          else expect(A.some(findings, (item) => Str.includes("forbidden node:fs")(item.detail))).toBe(true);
        }
      })
    );
    it.effect(
      "follows non-slice workspace exports outside src within their package",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fileOrderFixture({}, "./Helper", "./lib/Entry.ts");
        const entry = "packages/foundation/modeling/file-order/lib/Entry.ts";
        yield* write(entry, safe);
        const safeFindings = yield* scan;
        expect(safeFindings).toEqual([]);
        yield* write(entry, forbidden);
        const forbiddenFindings = yield* scan;
        expect(A.some(forbiddenFindings, (item) => Str.includes("forbidden node:fs")(item.detail))).toBe(true);
      })
    );
    for (const mode of ["export", "import", "dynamic", "require", "equals"]) {
      it.effect(
        `distinguishes encoded URL targets from literal paths for ${mode}`,
        Effect.fnUntraced(function* () {
          const target = "Hidden%23A.ts";
          const { write, scan } = yield* fileOrderFixture(
            { "Hidden#A.ts": forbidden, [target]: safe },
            `./${target}`,
            mode === "export" ? `./src/${target}?v=1#part` : "./src/index.ts"
          );
          const entry = "packages/foundation/modeling/file-order/src/index.ts";
          if (mode === "import") yield* write(entry, `import "./${target}?v=1#part";\n`);
          if (mode === "dynamic") yield* write(entry, `import("./${target}");\n`);
          if (mode === "equals") yield* write(entry, `import Hidden = require("./${target}");\n`);
          const findings = yield* scan;
          if (mode === "require" || mode === "equals") expect(findings).toEqual([]);
          else
            expect(A.some(findings, (item) => Str.includes("Hidden#A.ts imports forbidden node:fs")(item.detail))).toBe(
              true
            );
        })
      );
    }
    for (const target of ["Bad%ZZ.ts", "Bad%2FFile.ts", "Bad%5CFile.ts", "Bad%00.ts"]) {
      it.effect(
        `rejects malformed URL targets in relative imports and export alternatives for ${target}`,
        Effect.fnUntraced(function* () {
          const { write, scan } = yield* fileOrderFixture({ [target]: safe }, "./Helper", [
            "./src/index.ts",
            `./src/${target}`,
          ]);
          yield* write("packages/foundation/modeling/file-order/src/index.ts", `import "./${target}";\n`);
          const findings = yield* scan;
          for (const prefix of ["./src/", "./"])
            expect(
              A.some(findings, (item) => Str.includes(`unresolvable URL target ${prefix}${target}`)(item.detail))
            ).toBe(true);
        })
      );
    }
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

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first package imports aliases",
  (it) => {
    const entries: R.ReadonlyRecord<string, string> = {
      contract: "Note/CreateNote.command.ts",
      model: "Notes.model.ts",
      host: "Adapters.ts",
      web: "Note/Note.screen.tsx",
    };
    const cases: ReadonlyArray<{
      name: string;
      role: string;
      imports: unknown;
      alias: string;
      detail: string;
    }> = [
      {
        name: "local contract ids",
        role: "contract",
        imports: { "#ids": "./src/Note/Note.id.ts" },
        alias: "#ids",
        detail: "",
      },
      {
        name: "local model aggregate",
        role: "model",
        imports: { "#ids": "./src/Note/Note.aggregate.ts" },
        alias: "#ids",
        detail: "",
      },
      {
        name: "contract wildcard",
        role: "contract",
        imports: { "#ids/*": "./src/Note/*.ts" },
        alias: "#ids/Note.id",
        detail: "",
      },
      {
        name: "specific wildcard overrides broad wildcard",
        role: "contract",
        imports: { "#*": "node:fs", "#ids/*": "./src/Note/*.ts" },
        alias: "#ids/Note.id",
        detail: "",
      },
      {
        name: "exact overrides wildcard",
        role: "contract",
        imports: { "#*": "node:fs", "#ids": "./src/Note/Note.id.ts" },
        alias: "#ids",
        detail: "",
      },
      {
        name: "nested local alternatives",
        role: "model",
        imports: {
          "#ids": [{ browser: ["./src/Note/Note.aggregate.ts"] }, { default: "./src/Note/Note.aggregate.ts" }],
        },
        alias: "#ids",
        detail: "",
      },
      {
        name: "alias chain",
        role: "model",
        imports: { "#ids": "#next", "#next": "./src/Note/Note.aggregate.ts" },
        alias: "#ids",
        detail: "",
      },
      { name: "allowed Effect target", role: "model", imports: { "#ids": "effect/Schema" }, alias: "#ids", detail: "" },
      {
        name: "allowed contract package target",
        role: "model",
        imports: { "#ids": "@beep/notes-contract/Note/Note.id" },
        alias: "#ids",
        detail: "",
      },
      {
        name: "forbidden builtin target",
        role: "model",
        imports: { "#ids": "node:fs" },
        alias: "#ids",
        detail: "forbidden node:fs",
      },
      {
        name: "host React target",
        role: "host",
        imports: { "#ids": "react" },
        alias: "#ids",
        detail: "forbidden react",
      },
      {
        name: "mixed local and builtin alternatives",
        role: "model",
        imports: { "#ids": [{ default: "./src/Note/Note.aggregate.ts" }, ["node:fs"]] },
        alias: "#ids",
        detail: "forbidden node:fs",
      },
      {
        name: "host foreign model package",
        role: "host",
        imports: { "#ids": "@beep/tasks-model/Tasks.model" },
        alias: "#ids",
        detail: "forbidden @beep/tasks-model",
      },
      {
        name: "web own model package",
        role: "web",
        imports: { "#ids": "@beep/notes-model/Notes.model" },
        alias: "#ids",
        detail: "forbidden @beep/notes-model",
      },
      { name: "host permitted builtin", role: "host", imports: { "#ids": "node:fs" }, alias: "#ids", detail: "" },
      {
        name: "unmapped host alias",
        role: "host",
        imports: {},
        alias: "#ids",
        detail: "unresolvable package alias #ids",
      },
      {
        name: "unmapped web alias",
        role: "web",
        imports: undefined,
        alias: "#ids",
        detail: "unresolvable package alias #ids",
      },
      {
        name: "malformed imports map",
        role: "host",
        imports: ["./src/Adapters.ts"],
        alias: "#ids",
        detail: "unresolvable package alias #ids",
      },
      {
        name: "null exact blocks wildcard",
        role: "host",
        imports: { "#ids": null, "#*": "./src/Adapters.ts" },
        alias: "#ids",
        detail: "unresolvable package alias #ids",
      },
      {
        name: "growing wildcard aliases terminate with independent duplicate alternatives",
        role: "host",
        imports: { "#loop/*": ["#loop/x/*", "#loop/x/*", "./src/Adapters.ts"] },
        alias: "#loop/start",
        detail: "unresolvable package alias #loop/",
      },
      {
        name: "alias-only cycle",
        role: "host",
        imports: { "#ids": "#next", "#next": "#ids" },
        alias: "#ids",
        detail: "unresolvable package alias #ids",
      },
      {
        name: "file cycle terminates",
        role: "model",
        imports: { "#ids": "./src/Notes.model.ts" },
        alias: "#ids",
        detail: "",
      },
      {
        name: "missing alias file",
        role: "host",
        imports: { "#ids": "./src/Missing.ts" },
        alias: "#ids",
        detail: "imports missing",
      },
      {
        name: "escaping alias target",
        role: "host",
        imports: { "#ids": "./../../../../outside.ts" },
        alias: "#ids",
        detail: "outside the workspace",
      },
    ];
    for (const probe of cases) {
      it.effect(
        probe.name,
        Effect.fnUntraced(function* () {
          const { root, write, addContext, register, scan } = yield* filesystemFixture();
          yield* addContext("tasks");
          yield* register();
          yield* writePackageAliases(root, `packages/notes/${probe.role}`, probe.imports);
          const literal = yield* encode(probe.alias);
          yield* write(`packages/notes/${probe.role}/src/${entries[probe.role]}`, `import ${literal};\n`);
          const findings = yield* scan;
          if (probe.detail === "") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => Str.includes(probe.detail)(entry.detail))).toBe(true);
        })
      );
    }
    for (const role of filesystemRoles) {
      it.effect(
        `keeps transitive alias edges subject to ${role.name} role checks`,
        Effect.fnUntraced(function* () {
          const { root, write, addContext, register, scan } = yield* filesystemFixture();
          yield* addContext("tasks");
          yield* register();
          yield* write(role.entry, 'import "#route";\n');
          const helper = role.name === "host" ? "Host.ts" : "Note/Note.controller.ts";
          yield* writePackageAliases(root, `packages/notes/${role.name}`, { "#route": `./src/${helper}` });
          yield* write(role.helper, 'import "@beep/tasks-model/Tasks.model";\n');
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("forbidden @beep/tasks-model")(entry.detail))).toBe(true);
        })
      );
    }
    for (const forbidden of [false, true]) {
      it.effect(
        `resolves foundation aliases from their declaring package with forbidden=${forbidden}`,
        Effect.fnUntraced(function* () {
          const { root, scan } = yield* fileOrderFixture(
            {
              "internal/retentionReadFailureKind.ts": forbidden ? 'import "#external";\n' : "export {};\n",
            },
            "#retention-diagnostics"
          );
          yield* writePackageAliases(root, "packages/notes/model", { "#retention-diagnostics": "node:fs" });
          yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
            "#retention-diagnostics": "./src/internal/retentionReadFailureKind.ts",
            "#external": "node:fs",
          });
          const findings = yield* scan;
          if (forbidden)
            expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
          else expect(findings).toEqual([]);
        })
      );
    }
    it.effect(
      "replaces every target star for one imports wildcard",
      Effect.fnUntraced(function* () {
        const { root, scan } = yield* fileOrderFixture({ "Item/Map.Item.ts": "export {};\n" }, "#route/Item");
        yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#route/*": "./src/*/Map.*.ts" });
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
    for (const target of ["./src/Helper", "./src/Helper/", ["./src/Helper", "./src/Helper/."]]) {
      it.effect(
        `preserves file and directory intent for an alias target ${String(target)}`,
        Effect.fnUntraced(function* () {
          const { root, scan } = yield* fileOrderFixture(
            { "Helper.js": "export {};\n", "Helper/index.js": 'import "node:fs";\n' },
            "#helper"
          );
          yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#helper": target });
          const findings = yield* scan;
          if (target === "./src/Helper") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
        })
      );
    }
    for (const target of ["type-fest", "node:fs"]) {
      it.effect(
        `retains foundation type-erasure policy through an alias to ${target}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fileOrderFixture({}, "#types");
          yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#types": target });
          yield* write("packages/foundation/modeling/file-order/src/index.ts", 'import type {} from "#types";\n');
          const findings = yield* scan;
          if (target === "type-fest") expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
        })
      );
    }
    it.effect(
      "keeps the prediction exception on the screen declaring an alias",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* filesystemFixture();
        yield* writePackageAliases(root, "packages/notes/web", { "#prediction": "@beep/notes-model/Notes.model" });
        yield* write("packages/notes/web/src/Note/Note.screen.tsx", 'import "#prediction";\n');
        const encodedValue = yield* encode(["packages/notes/web/src/Note/Note.screen.tsx"]);
        yield* write("standards/model-first.prediction-screens.json", encodedValue);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
    it.effect(
      "rejects an alias declared by an unowned source",
      Effect.fnUntraced(function* () {
        const { write, scan } = yield* fixture();
        yield* write("Root.ts", 'import "#unknown";\n');
        yield* write("packages/notes/host/src/Adapters.ts", 'import "../../../../Root.ts";\n');
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("unresolvable package alias #unknown")(entry.detail))).toBe(
          true
        );
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first encoded package alias targets",
  (it) => {
    for (const probe of [
      { name: "escaped identifier", target: "./src/Note/%4Eote.id.ts", file: "Note/Note.id.ts" },
      { name: "escaped space", target: "./src/Path%20A.ts", file: "Path A.ts" },
      { name: "escaped hash", target: "./src/Path%23A.ts", file: "Path#A.ts" },
      { name: "escaped question mark", target: "./src/Path%3FA.ts", file: "Path?A.ts" },
      { name: "escaped percent", target: "./src/Path%25A.ts", file: "Path%A.ts" },
      { name: "literal encoded percent", target: "./src/Percent%2525.ts", file: "Percent%25.ts" },
      { name: "query and fragment", target: "./src/Path%20A.ts?revision=%ZZ#%FF", file: "Path A.ts" },
    ]) {
      for (const forbidden of [false, true]) {
        it.effect(
          `decodes ${probe.name} once and traces the selected file with forbidden=${forbidden}`,
          Effect.fnUntraced(function* () {
            const { root, scan } = yield* fileOrderFixture(
              { [probe.file]: forbidden ? 'import "node:fs";\n' : "export {};\n" },
              "#encoded"
            );
            yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#encoded": probe.target });
            const findings = yield* scan;
            if (forbidden)
              expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
            else expect(findings).toEqual([]);
          })
        );
      }
    }
    for (const [name, target] of [
      ["malformed percent", "./src/%ZZ.ts"],
      ["invalid UTF-8", "./src/%FF.ts"],
      ["incomplete UTF-8", "./src/%E0%A4%A.ts"],
      ["encoded slash", "./src/Bad%2FFile.ts"],
      ["encoded backslash", "./src/Bad%5CFile.ts"],
      ["encoded NUL", "./src/%00.ts"],
      ["raw NUL", "./src/Bad\u0000.ts"],
    ]) {
      it.effect(
        `rejects ${name} in a local alias target`,
        Effect.fnUntraced(function* () {
          const { root, scan } = yield* fileOrderFixture({}, "#encoded");
          yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#encoded": target });
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("unresolvable package alias #encoded")(entry.detail))).toBe(
            true
          );
          expect(A.some(findings, (entry) => Str.includes(root)(entry.detail))).toBe(false);
        })
      );
    }
    for (const mode of ["failure", "non-file"]) {
      it.effect(
        `rejects a ${mode} package URL base from the path provider`,
        Effect.fnUntraced(function* () {
          const { root, scan } = yield* fileOrderFixture({}, "#encoded");
          yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
            "#encoded": "./src/Missing.ts",
          });
          const path = yield* Path.Path;
          const url = yield* S.decodeEffect(S.URLFromString)("https://example.invalid/base");
          const provider: Path.Path = {
            ...path,
            toFileUrl: () =>
              mode === "failure"
                ? Effect.fail(new PlatformError.BadArgument({ module: "Path", method: "toFileUrl" }))
                : Effect.succeed(url),
          };
          const findings = yield* scan.pipe(Effect.provideService(Path.Path, provider));
          expect(A.some(findings, (entry) => Str.includes("unresolvable package alias #encoded")(entry.detail))).toBe(
            true
          );
        })
      );
    }
    it.effect(
      "reports missing alias files without an invented absolute checkout path",
      Effect.fnUntraced(function* () {
        const { root, scan } = yield* fileOrderFixture({}, "#encoded");
        yield* writePackageAliases(root, "packages/foundation/modeling/file-order", { "#encoded": "./src/Missing.ts" });
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("imports missing #encoded")(entry.detail))).toBe(true);
        expect(A.some(findings, (entry) => Str.includes(root)(entry.detail))).toBe(false);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first export condition keys",
  (it) => {
    const shapes: R.ReadonlyRecord<string, (key: string, target: string) => unknown> = {
      root: (key, target) => ({ [key]: target }),
      subpath: (key, target) => ({ [key]: target }),
      nested: (key, target) => ({ require: { [key]: target } }),
      array: (key, target) => [{ [key]: target }],
    };
    for (const [shape, condition] of R.toEntries(shapes)) {
      for (const key of ["0", "1", "42", "4294967294", "4294967295", "01", "-0", "+1", "1.0", "1e0"]) {
        for (const side of ["both", "mirror"]) {
          it.effect(
            `validates ${key} in ${side} ${shape} conditions`,
            Effect.fnUntraced(function* () {
              const { root, write, scan } = yield* fixture();
              const file = "packages/notes/model/package.json";
              const manifest = yield* readExports(root, file);
              const sourceBase = { ...manifest.exports, ".": "./src/index.ts" };
              const mirrorBase = R.map(sourceBase, (target) =>
                S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
              );
              const entry = shape === "root" ? "." : "./Notes.model";
              const sourceTarget = shape === "root" ? "./src/index.ts" : "./src/Notes.model.ts";
              const mirrorTarget = shape === "root" ? "./dist/index.js" : "./dist/Notes.model.js";
              const sourceKey = side === "mirror" ? "default" : key;
              const mirrorKey = key;
              yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
              const encodedValue = yield* encode({
                name: "@beep/notes-model",
                version: "0.0.0",
                exports: { ...sourceBase, [entry]: condition(sourceKey, sourceTarget) },
                publishConfig: { exports: { ...mirrorBase, [entry]: condition(mirrorKey, mirrorTarget) } },
              });
              yield* write(file, encodedValue);
              const findings = yield* scan;
              const invalid = A.contains(["0", "1", "42", "4294967294"], key);
              const detail = side === "mirror" ? "invalid publish export" : "invalid export";
              expect(A.some(findings, (entry) => Str.includes(detail)(entry.detail))).toBe(invalid);
              if (!invalid && side === "both") expect(findings).toEqual([]);
            })
          );
        }
      }
    }
    it.effect(
      "allows a literal numeric export subpath",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const mirror = R.map(manifest.exports, (target) =>
          S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
        );
        const encodedValue = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: { ...manifest.exports, "./0": "./src/Notes.model.ts" },
          publishConfig: { exports: { ...mirror, "./0": "./dist/Notes.model.js" } },
        });
        yield* write(file, encodedValue);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
  }
);

it.layer(Layer.mergeAll(NodeFileSystem.layer, Path.layer), { timeout: "90 seconds" })(
  "model-first prediction policy containment",
  (it) => {
    for (const location of ["inside", "outside"]) {
      it.effect(
        `checks a prediction policy linked ${location} the checkout before reading it`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* filesystemFixture();
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const screen = "packages/notes/web/src/Note/Note.screen.tsx";
          yield* write(screen, 'import "@beep/notes-model/Note/Note.aggregate";\n');
          const policy = path.join(root, "standards/model-first.prediction-screens.json");
          const outside = yield* fs.makeTempDirectoryScoped({ prefix: "model-first-policy-" });
          const target = path.join(location === "inside" ? root : outside, "screens.json");
          const screens = yield* encode([screen]);
          yield* fs.writeFileString(target, screens);
          yield* fs.remove(policy);
          yield* fs.symlink(target, policy);
          const canonical = yield* fs.realPath(target);
          const reads: Array<string> = [];
          const provider: FileSystem.FileSystem = {
            ...fs,
            readFileString: (file, encoding) => {
              reads.push(file);
              return fs.readFileString(file, encoding);
            },
          };
          const checked = scan.pipe(Effect.provideService(FileSystem.FileSystem, provider));
          if (location === "inside") {
            const findings = yield* checked;
            expect(findings).toEqual([]);
            expect(reads).toContain(canonical);
          } else {
            const failure = yield* Effect.flip(checked);
            expect(failure).toMatchObject({
              reason: {
                _tag: "BadArgument",
                description: "standards/model-first.prediction-screens.json resolves outside the workspace",
              },
            });
            expect(reads).not.toContain(canonical);
          }
          expect(reads).not.toContain(policy);
        })
      );
    }
  }
);

it.layer(Layer.mergeAll(NodeFileSystem.layer, Path.layer), { timeout: "90 seconds" })(
  "model-first physical source ownership",
  (it) => {
    for (const destination of ["handler", "driver"]) {
      it.effect(
        `blocks a web import whose canonical destination is a ${destination}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* filesystemFixture();
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const screen = "packages/notes/web/src/Note/Note.screen.tsx";
          const model = "packages/notes/model/src/Note";
          const handler = destination === "handler";
          const target = handler ? `${model}/NoteSummary.handler.ts` : "packages/drivers/example/src/Driver.ts";
          const link = handler ? `${model}/Note.aggregate.ts` : "Entry.ts";
          const specifier = handler ? "@beep/notes-model/Note/Note.aggregate" : "../../../../../Entry.ts";
          const listedScreensJson = yield* encode([screen]);
          yield* write("standards/model-first.prediction-screens.json", listedScreensJson);
          yield* write(screen, `import "${specifier}";\n`);
          yield* write(target, "export {};\n");
          if (handler) yield* fs.remove(path.join(root, link));
          yield* fs.symlink(path.join(root, target), path.join(root, link));
          const findings = yield* scan;
          expect(
            A.some(findings, (item) => item.file === screen && Str.includes(`forbidden ${specifier}`)(item.detail))
          ).toBe(true);
        })
      );
    }
    for (const location of ["outside", "other-package", "unowned", "test-directory", "same-owner"]) {
      for (const form of ["enumerated", "transitive", "directory", "two-hops", "alias"]) {
        it.effect(
          `checks ${form} links to ${location} before reading source`,
          Effect.fnUntraced(function* () {
            const { root, addContext, register, scan } = yield* fixture();
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* addContext("tasks");
            yield* register();
            const outside = yield* fs.makeTempDirectoryScoped({ prefix: "model-first-inert-target-" });
            const locations: R.ReadonlyRecord<string, string> = {
              outside,
              "other-package": path.join(root, "packages/tasks/model/src"),
              unowned: path.join(root, "unowned"),
              "test-directory": path.join(root, "packages/notes/host/test"),
              "same-owner": path.join(root, "packages/notes/host/src/private"),
            };
            const targetDirectory = yield* S.decodeUnknownEffect(S.String)(locations[location]);
            yield* fs.makeDirectory(targetDirectory, { recursive: true });
            const target = path.join(targetDirectory, "Marker");
            yield* fs.writeFileString(target, "export {};\n");
            yield* installPhysicalSourceLink(root, form, target);
            const canonicalTarget = yield* fs.realPath(target);
            let reads = 0;
            const provider: FileSystem.FileSystem = {
              ...fs,
              readFileString: Effect.fnUntraced(function* (file: string, encoding?: string) {
                const canonical = yield* fs.realPath(file).pipe(Effect.option);
                if (O.isSome(canonical) && canonical.value === canonicalTarget) reads++;
                return yield* fs.readFileString(file, encoding);
              }),
            };
            const findings = yield* scan.pipe(Effect.provideService(FileSystem.FileSystem, provider));
            if (location === "same-owner") {
              expect(reads).toBeGreaterThan(0);
              expect(findings).toEqual([]);
            } else {
              expect(reads).toBe(0);
              expect(A.some(findings, (entry) => Str.includes("source resolves")(entry.detail))).toBe(true);
            }
            expect(
              A.some(findings, (entry) => Str.includes(root)(entry.detail) || Str.includes(outside)(entry.detail))
            ).toBe(false);
          })
        );
      }
    }
    it.effect(
      "resolves a same-owner link cycle from its physical declaring directory",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* write("packages/notes/host/src/private/Marker", 'import "../Host.ts";\n');
        yield* installPhysicalSourceLink(root, "transitive", path.join(root, "packages/notes/host/src/private/Marker"));
        const findings = yield* scan;
        expect(findings).toEqual([]);
        const realFile = yield* fs.realPath(path.join(root, "packages/notes/host/src/Host.ts"));
        expect(realFile).toBe(path.join(root, "packages/notes/host/src/private/Marker"));
      })
    );
    it.effect(
      "reports a dangling enumerated source link without reading it",
      Effect.fnUntraced(function* () {
        const { root, scan } = yield* fixture();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const entry = path.join(root, "packages/notes/host/src/Host.ts");
        yield* fs.remove(entry);
        yield* fs.symlink(path.join(root, "Missing"), entry);
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("source resolves to no readable file")(entry.detail))).toBe(
          true
        );
      })
    );
    it.effect(
      "discovers and reads sources through a linked checkout root",
      Effect.fnUntraced(function* () {
        const { root } = yield* fixture();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const parent = yield* fs.makeTempDirectoryScoped({ prefix: "model-first-root-link-" });
        const link = path.join(parent, "checkout");
        yield* fs.symlink(root, link);
        let reads = 0;
        const provider: FileSystem.FileSystem = {
          ...fs,
          readFileString: (file, encoding) => {
            if (Str.endsWith("/src/Notes.model.ts")(file)) reads++;
            return fs.readFileString(file, encoding);
          },
        };
        const findings = yield* collectModelFirstViolations(link).pipe(
          Effect.provideService(FileSystem.FileSystem, provider)
        );
        expect(findings).toEqual([]);
        expect(reads).toBeGreaterThan(0);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first selected alias conditions",
  (it) => {
    for (const key of ["0", "42", "4294967294", "4294967295", "01"]) {
      for (const shape of ["exact", "nested", "wildcard"]) {
        it.effect(
          `validates ${key} in the selected ${shape} imports value`,
          Effect.fnUntraced(function* () {
            const { root, write, scan } = yield* fixture();
            const values: R.ReadonlyRecord<string, unknown> = {
              exact: { "#ids": { [key]: "./src/Note/Note.id.ts" } },
              nested: { "#ids": [{ default: [{ [key]: "./src/Note/Note.id.ts" }] }] },
              wildcard: { "#ids/*": [{ [key]: "./src/Note/*.ts" }] },
            };
            const alias = shape === "wildcard" ? "#ids/Note.id" : "#ids";
            yield* writePackageAliases(root, "packages/notes/contract", values[shape]);
            yield* write("packages/notes/contract/src/Note/CreateNote.command.ts", `import ${yield* encode(alias)};\n`);
            const findings = yield* scan;
            if (A.contains(["0", "42", "4294967294"], key))
              expect(
                A.some(findings, (entry) => Str.includes(`unresolvable package alias ${alias}`)(entry.detail))
              ).toBe(true);
            else expect(findings).toEqual([]);
          })
        );
      }
    }
    for (const imports of [
      { "#ids": "./src/Note/Note.id.ts", "#unused": { "0": "node:fs" } },
      { "#ids": "./src/Note/Note.id.ts", "#*": { "0": "node:fs" } },
      { "#ids/*": { "01": "./src/Note/*.ts" }, "#*": { "0": "node:fs" } },
    ]) {
      it.effect(
        `leaves unrelated or shadowed malformed imports unselected: ${String(imports)}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          yield* writePackageAliases(root, "packages/notes/contract", imports);
          const alias = "#ids/*" in imports ? "#ids/Note.id" : "#ids";
          yield* write("packages/notes/contract/src/Note/CreateNote.command.ts", `import ${yield* encode(alias)};\n`);
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
    }
    for (const value of [42, { "./bad": "./src/Note/Note.id.ts" }]) {
      it.effect(
        `rejects an invalid selected imports target ${String(value)}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          yield* writePackageAliases(root, "packages/notes/contract", { "#ids": value });
          yield* write("packages/notes/contract/src/Note/CreateNote.command.ts", 'import "#ids";\n');
          const findings = yield* scan;
          expect(A.some(findings, (entry) => Str.includes("unresolvable package alias #ids")(entry.detail))).toBe(true);
        })
      );
    }
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first bounded alias expansion",
  (it) => {
    it.effect(
      "bounds distinct recursive alternatives with one original-edge failure",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const path = yield* Path.Path;
        yield* write("packages/notes/host/src/Host.ts", "export {};\n");
        yield* write("packages/notes/host/src/Adapters.ts", 'import "#loop/start";\n');
        yield* writePackageAliases(root, "packages/notes/host", {
          "#loop/*": ["./src/Host.ts", "#loop/a/*", "#loop/b/*"],
        });
        let conversions = 0;
        const provider: Path.Path = {
          ...path,
          toFileUrl: (file) => {
            conversions++;
            return path.toFileUrl(file);
          },
        };
        const findings = yield* scan.pipe(Effect.provideService(Path.Path, provider));
        expect(findings).toHaveLength(1);
        expect(findings[0]?.detail).toBe(
          "packages/notes/host/src/Adapters.ts imports unresolvable package alias #loop/start (alias expansion budget exceeded: operations)"
        );
        expect(conversions).toBeGreaterThan(0);
        expect(conversions).toBeLessThanOrEqual(256);
      })
    );
    for (const probe of [
      {
        name: "wide alternatives",
        alias: "#wide",
        imports: { "#wide": A.map(A.range(0, 300), (index) => `#leaf/${index}`) },
        reason: "operations",
      },
      {
        name: "cumulative characters",
        alias: "#bytes",
        imports: { "#bytes": A.map(A.range(0, 20), (index) => `effect/${Str.repeat(3500)("x")}${index}`) },
        reason: "characters",
      },
      {
        name: "raw target size",
        alias: "#raw",
        imports: { "#raw": `effect/${Str.repeat(4096)("x")}` },
        reason: "specifier-size",
      },
      {
        name: "wildcard output size",
        alias: "#grow/start",
        imports: { "#grow/*": `#grow/${Str.repeat(16)("*x")}` },
        reason: "specifier-size",
      },
      { name: "original specifier size", alias: `#${Str.repeat(4200)("x")}`, imports: {}, reason: "specifier-size" },
    ]) {
      it.effect(
        `bounds ${probe.name} before further expansion`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          yield* writePackageAliases(root, "packages/notes/host", probe.imports);
          yield* write("packages/notes/host/src/Adapters.ts", `import ${yield* encode(probe.alias)};\n`);
          const findings = yield* scan;
          expect(findings).toHaveLength(1);
          const detail = findings[0]?.detail ?? "";
          expect(detail).toContain(`alias expansion budget exceeded: ${probe.reason}`);
          expect(detail).toContain(Str.slice(0, 4096)(probe.alias));
          expect(detail.length).toBeLessThan(4300);
        })
      );
    }
    it.effect(
      "bounds cumulative alias-key characters before entering the next mapping",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const path = yield* Path.Path;
        const keys = A.map(A.range(0, 9), (index) => `#${Str.repeat(3797)("x")}${index}`);
        const imports = {
          "#entry": A.headNonEmpty(keys),
          ...R.fromEntries(
            A.map(keys, (key, index): readonly [string, string] => [key, keys[index + 1] ?? "./src/Host.ts"])
          ),
        };
        yield* writePackageAliases(root, "packages/notes/host", imports);
        yield* write("packages/notes/host/src/Adapters.ts", 'import "#entry";\n');
        let conversions = 0;
        const provider: Path.Path = {
          ...path,
          toFileUrl: (file) => {
            conversions++;
            return path.toFileUrl(file);
          },
        };
        const findings = yield* scan.pipe(Effect.provideService(Path.Path, provider));
        expect(findings).toHaveLength(1);
        expect(findings[0]?.detail).toContain("package alias #entry (alias expansion budget exceeded: characters)");
        expect(conversions).toBe(0);
      })
    );
    it.effect(
      "preserves legitimate independent nested alternatives within the shared budget",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        yield* writePackageAliases(root, "packages/notes/contract", {
          "#safe": [
            { default: ["./src/Note/Note.id.ts", "effect/Schema"], browser: [["effect/Effect", "effect/Array"]] },
            "effect/String",
          ],
        });
        yield* write("packages/notes/contract/src/Note/CreateNote.command.ts", 'import "#safe";\n');
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
    for (const probe of [
      { alias: "#app/.js", imports: { "#app/*.js": "node:fs", "#*": "./src/Note/Note.id.ts" }, forbidden: false },
      { alias: "#app/X.js", imports: { "#app/*.js": "node:fs", "#*": "./src/Note/Note.id.ts" }, forbidden: true },
      { alias: "#util", imports: { "#util*": "node:fs", "#*": "./src/Note/Note.id.ts" }, forbidden: false },
      { alias: "#utilX", imports: { "#util*": "node:fs", "#*": "./src/Note/Note.id.ts" }, forbidden: true },
      { alias: "#util", imports: { "#util": "./src/Note/Note.id.ts", "#util*": "node:fs" }, forbidden: false },
    ]) {
      it.effect(
        `keeps exact and nonempty wildcard selection for ${probe.alias}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          yield* writePackageAliases(root, "packages/notes/contract", probe.imports);
          yield* write(
            "packages/notes/contract/src/Note/CreateNote.command.ts",
            `import ${yield* encode(probe.alias)};\n`
          );
          const findings = yield* scan;
          if (probe.forbidden)
            expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
          else expect(findings).toEqual([]);
        })
      );
    }
    it.effect(
      "preserves a literal percent in the checkout containing a local alias",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* filesystemFixture("/repo/model-first-alias-100%");
        yield* writePackageAliases(root, "packages/notes/model", { "#aggregate": "./src/Note/Note.aggregate.ts" });
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "#aggregate";\n');
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first literal repeated wildcard targets",
  (it) => {
    for (const form of ["workspace", "alias"]) {
      for (const middle of ["Note", "$&", "$`", "$'", "$$"]) {
        for (const forbidden of [false, true]) {
          it.effect(
            `resolves every literal ${form} wildcard for ${middle} with forbidden=${forbidden}`,
            Effect.fnUntraced(function* () {
              const exports =
                form === "workspace" ? { "./*": [{ default: ["./src/*/*.ts"] }] } : { ".": "./src/index.ts" };
              const { root, write, scan } = yield* fileOrderFixture(
                {
                  [`${middle}/${middle}.ts`]: forbidden ? 'export * from "./Blocked.ts";\n' : "export {};\n",
                  [`${middle}/Blocked.ts`]: 'import "node:fs";\n',
                },
                `#route/${middle}`,
                exports
              );
              if (form === "workspace") {
                const literal = yield* encode(`@beep/file-order/${middle}`);
                yield* write("packages/notes/model/src/Notes.model.ts", `import ${literal};\n`);
              } else
                yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
                  "#route/*": [{ default: ["./src/*/*.ts"] }],
                });
              const findings = yield* scan;
              if (forbidden)
                expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
              else expect(findings).toEqual([]);
            })
          );
        }
      }
      it.effect(
        `keeps an exact ${form} key ahead of the repeated-wildcard target`,
        Effect.fnUntraced(function* () {
          const exports =
            form === "workspace" ? { "./Exact": "./src/Exact.ts", "./*": "./src/*/*.ts" } : { ".": "./src/index.ts" };
          const { root, write, scan } = yield* fileOrderFixture(
            { "Exact.ts": "export {};\n", "Exact/Exact.ts": 'import "node:fs";\n' },
            "#route/Exact",
            exports
          );
          if (form === "workspace")
            yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/file-order/Exact";\n');
          else
            yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
              "#route/Exact": "./src/Exact.ts",
              "#route/*": "./src/*/*.ts",
            });
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
    }
  }
);
