import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { renderPackageJsonOperation } from "@beep/repo-cli/commands/Architecture";
import { modelFirstOperationsFor } from "@beep/repo-cli/commands/Architecture/internal/ModelFirstContext";
import {
  ModelFirstContextRequest,
  modelFirstContextNamesFor,
} from "@beep/repo-cli/commands/Architecture/internal/ModelFirstTemplates";
import { collectModelFirstRatchetFailures, collectModelFirstViolations } from "@beep/repo-cli/commands/Lint";
import { githubCheckCheapGateLanes } from "@beep/repo-cli/test/Quality";
import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const encode = S.encodeEffect(S.fromJsonString(S.Unknown, { space: 2 }));
const fixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "model-first-checkers-" });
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

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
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

    it("routes the command and runs it in the required cheap-gate inventory", () => {
      expect(A.contains(LINT_POLICY_SUBCOMMANDS, "model-first")).toBe(true);
      const lane = A.findFirst(githubCheckCheapGateLanes("/repo"), (entry) => entry.id === "lint:model-first");
      expect(lane._tag).toBe("Some");
      if (lane._tag === "Some") expect(lane.value.tier).toBe("cheap-gates");
    });
  }
);
