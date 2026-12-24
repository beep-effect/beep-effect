import { renderPackageJsonOperation } from "@beep/repo-cli/commands/Architecture";
import { modelFirstOperationsFor } from "@beep/repo-cli/commands/Architecture/internal/ModelFirstContext";
import {
  ModelFirstContextRequest,
  modelFirstContextNamesFor,
} from "@beep/repo-cli/commands/Architecture/internal/ModelFirstTemplates";
import { collectModelFirstViolations } from "@beep/repo-cli/commands/Lint";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";

type RenderedFile = readonly [file: string, text: string];

const ExportManifest = S.Struct({ exports: S.Record(S.String, S.Unknown) });
const decodePackageManifest = S.decodeEffect(S.fromJsonString(S.Record(S.String, S.Unknown)));
const renderedContexts = MutableHashMap.empty<string, ReadonlyArray<RenderedFile>>();

const renderContextOnce = Effect.fnUntraced(function* (context: string) {
  const known = MutableHashMap.get(renderedContexts, context);
  if (O.isSome(known)) return known.value;
  const names = modelFirstContextNamesFor(ModelFirstContextRequest.make({ context, module: "Note" }));
  const operations = modelFirstOperationsFor(names, { contract: [], model: [], host: [] });
  const files: Array<RenderedFile> = [];
  for (const operation of operations) {
    if (operation.kind === "write-package-json") {
      const rendered = yield* renderPackageJsonOperation(operation);
      files.push([operation.path, rendered]);
    } else if (operation.kind === "write-file") files.push([operation.path, operation.content]);
  }
  MutableHashMap.set(renderedContexts, context, files);
  return files;
});

const encodePrettyJson = S.encodeEffect(S.fromJsonString(S.Unknown, { space: 2 }));

const decodeExportManifestJson = S.decodeEffect(S.fromJsonString(ExportManifest));

/**
 * Encodes a fixture value as the pretty JSON a manifest holds.
 *
 * **Example** (Encode a manifest)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { encode } from "./ModelFirstFixture.ts"
 *
 * Effect.runPromise(encode({ name: "@beep/example" })).then(console.log)
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const encode = (value: unknown) => encodePrettyJson(value);

/**
 * Decodes the export map of a manifest's source text.
 *
 * **Example** (Decode an export map)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { decodeExportManifest } from "./ModelFirstFixture.ts"
 *
 * Effect.runPromise(decodeExportManifest('{"exports":{".":"./src/index.ts"}}')).then(console.log)
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const decodeExportManifest = (source: string) => decodeExportManifestJson(source);

/**
 * Scaffolds a repository that holds the generated `notes` context, its foundation packages and empty
 * baselines, in a fresh temporary directory unless a root is given.
 *
 * **Details**
 *
 * The scaffolder renders each context once per worker and every fixture writes its own copy, so a case
 * can change any file without reaching another case.
 *
 * **Example** (Scan an untouched scaffold)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { fixture } from "./ModelFirstFixture.ts"
 *
 * const findings = Effect.gen(function* () {
 *   const { scan } = yield* fixture()
 *   return yield* scan
 * })
 * console.log(Effect.isEffect(findings)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const fixture = Effect.fnUntraced(function* (rootOverride?: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = rootOverride ?? (yield* fs.makeTempDirectoryScoped({ prefix: "model-first-checkers-" }));
  const write = Effect.fnUntraced(function* (file: string, text: string) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
    yield* fs.writeFileString(path.join(root, file), text);
  });
  const workspaces: Array<string> = [];
  const addContext = Effect.fnUntraced(function* (context: string) {
    const rendered = yield* renderContextOnce(context);
    for (const role of ["contract", "model", "host"]) workspaces.push(`packages/${context}/${role}`);
    for (const [file, text] of rendered) yield* write(file, text);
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

/**
 * Reads the export map of one manifest in a fixture repository.
 *
 * **Example** (Read the model package's exports)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readExports } from "./ModelFirstFixture.ts"
 *
 * console.log(Effect.isEffect(readExports("/fixture", "packages/notes/model/package.json"))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const readExports = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* fs.readFileString(path.join(root, file));
  return yield* decodeExportManifest(source);
});

/**
 * Adds a foundation package whose entry requires one specifier, and a model that imports the package.
 *
 * **Example** (Resolve a helper file)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { fileOrderFixture } from "./ModelFirstFixture.ts"
 *
 * console.log(Effect.isEffect(fileOrderFixture({ "Helper.ts": "export {};" }))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const fileOrderFixture = Effect.fnUntraced(function* (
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

/**
 * Replaces the `imports` map of one package manifest and keeps its other fields.
 *
 * **Example** (Alias one source file)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { writePackageAliases } from "./ModelFirstFixture.ts"
 *
 * const aliased = writePackageAliases("/fixture", "packages/notes/host", { "#host": "./src/Host.ts" })
 * console.log(Effect.isEffect(aliased)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const writePackageAliases = Effect.fnUntraced(function* (root: string, directory: string, imports: unknown) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, directory, "package.json");
  const manifestSource = yield* fs.readFileString(file);
  const manifest = yield* decodePackageManifest(manifestSource);
  const encodedValue = yield* encode({ ...manifest, imports });
  yield* fs.writeFileString(file, encodedValue);
});
