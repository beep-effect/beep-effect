/**
 * Extract the installed Effect modules from `node_modules`: every public leaf
 * of the `effect` package, as its `exports` map resolves the files it ships,
 * and one entry per installed `@effect/*` package the root catalog names.
 *
 * **Details**
 *
 * A module's summary is the first sentence of the leading documentation
 * comment of its installed `src/` file. A package entry whose `src/index.ts`
 * has no prose falls back to its `package.json` description; a module with
 * neither has no summary. Nothing is read from the reference checkout.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { RuntimePackageExports } from "../IdiomIndex/IdiomIndex.model.ts";
import { readPackageManifest } from "../IdiomIndex/IdiomIndex.ts";
import { jsDocSummary } from "../SchemaIdioms/SchemaIdioms.extract.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { EffectInstalledModule, EffectInstalledModules } from "./EffectIdioms.model.ts";
import type { SemVer } from "effect/SemVer";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectIdioms.extract");

const EffectRootManifest = S.Struct({
  version: S.SemVerFromString,
  exports: RuntimePackageExports,
}).pipe(
  $I.annoteSchema("EffectRootManifest", {
    description: "The installed effect package.json fields the module index reads: its version and exports map.",
  })
);

const EffectPackageManifest = S.Struct({
  version: S.SemVerFromString,
  description: S.OptionFromOptionalKey(S.String),
}).pipe(
  $I.annoteSchema("EffectPackageManifest", {
    description: "The installed @effect/* package.json fields the module index reads: its version and description.",
  })
);

const RootCatalogManifest = S.Struct({
  catalog: S.Record(S.String, S.String),
}).pipe(
  $I.annoteSchema("RootCatalogManifest", {
    description: "The root package.json dependency catalog, whose @effect/* names the module index lists.",
  })
);

const EFFECT_PACKAGE = "effect";

const EFFECT_SCOPE = "@effect/";

const LEADING_DOC = /^\s*(?:\/\/[^\n]*\n\s*)*\/\*\*([\s\S]*?)\*\//;

const DOC_LINE_PREFIX = /^\s*\*\s?/;

const JS_EXTENSION = ".js";

const bySpecifier: Order.Order<EffectInstalledModule> = Order.mapInput(
  Order.String,
  (module: EffectInstalledModule) => module.specifier
);

type ExportsMap = Readonly<Record<string, string | null>>;

type PatternMatch = {
  readonly key: string;
  readonly base: string;
  readonly middle: string;
};

const byMostSpecific: Order.Order<PatternMatch> = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (match: PatternMatch) => Str.length(match.base)),
  Order.mapInput(Order.flip(Order.Number), (match: PatternMatch) => Str.length(match.key))
);

/**
 * The first sentence of a source file's leading documentation comment.
 *
 * **Details**
 *
 * Only a `/** … *\/` block before the file's first statement counts; `//`
 * lines such as triple-slash directives may precede it. Its description ends
 * at the first block tag, and the summary is {@link jsDocSummary} of that
 * description, so a comment holding only tags has none.
 *
 * **Example** (Summarise a module)
 *
 * ```ts import.meta.vitest name="Summarise a module"
 * import { moduleDocSummary } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 *
 * const text = "/**\n * Describes policies for retrying. More.\n *\n * @since 2.0.0\n *\/\nexport {}\n"
 * O.getOrNull(moduleDocSummary(text)) // => "Describes policies for retrying."
 * ```
 *
 * @param text - The full text of a TypeScript source file.
 * @returns The summary sentence, or none without a prose module comment.
 * @category parsing
 * @since 0.0.0
 */
export const moduleDocSummary = (text: string): O.Option<string> =>
  pipe(
    O.fromNullishOr(LEADING_DOC.exec(text)),
    O.flatMap((match) => A.get(match, 1)),
    O.map(
      flow(
        Str.split("\n"),
        A.map(flow(Str.replace(DOC_LINE_PREFIX, ""), Str.trim)),
        A.takeWhile((line) => !Str.startsWith("@")(line)),
        A.join("\n")
      )
    ),
    O.flatMap(jsDocSummary)
  );

const patternMatchOf =
  (subpath: string) =>
  (key: string): O.Option<PatternMatch> => {
    const parts = Str.split(key, "*");
    return pipe(
      O.all([A.get(parts, 0), A.get(parts, 1)]),
      O.filter(
        ([base, trailer]) =>
          A.length(parts) === 2 &&
          Str.length(subpath) >= Str.length(key) &&
          Str.startsWith(base)(subpath) &&
          Str.endsWith(trailer)(subpath)
      ),
      O.map(([base, trailer]) => ({
        key,
        base,
        middle: Str.slice(Str.length(base), Str.length(subpath) - Str.length(trailer))(subpath),
      }))
    );
  };

const patternTarget = (exportsMap: ExportsMap, subpath: string): O.Option<string | null> =>
  pipe(
    A.getSomes(A.map(R.keys(exportsMap), patternMatchOf(subpath))),
    A.sort(byMostSpecific),
    A.head,
    O.flatMap((match) =>
      O.map(R.get(exportsMap, match.key), (target) =>
        P.isNull(target) ? null : Str.replaceAll("*", match.middle)(target)
      )
    )
  );

/**
 * Resolve a subpath through a package `exports` map the way Node does for
 * string targets: an exact key first, otherwise the `*` pattern with the
 * longest prefix (then the longest key), with `*` in the target replaced.
 *
 * **Example** (Resolve public and private subpaths)
 *
 * ```ts import.meta.vitest name="Resolve public and private subpaths"
 * import { resolvePackageExport } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 *
 * const exportsMap = { "./*": "./dist/*.js", "./internal/*": null }
 * O.getOrNull(resolvePackageExport(exportsMap, "./Schedule")) // => "./dist/Schedule.js"
 * O.isNone(resolvePackageExport(exportsMap, "./internal/core")) // => true
 * ```
 *
 * @param exportsMap - A package `exports` map whose targets are paths or `null`.
 * @param subpath - The subpath to resolve, such as `./Schedule`.
 * @returns The target path, or none when no key matches or the target is `null`.
 * @category parsing
 * @since 0.0.0
 */
export const resolvePackageExport: {
  (subpath: string): (exportsMap: ExportsMap) => O.Option<string>;
  (exportsMap: ExportsMap, subpath: string): O.Option<string>;
} = dual(
  2,
  (exportsMap: ExportsMap, subpath: string): O.Option<string> =>
    pipe(
      R.get(exportsMap, subpath),
      O.orElse(() => patternTarget(exportsMap, subpath)),
      O.flatMap(O.fromNullishOr)
    )
);

const isBarrelOrInternal = (leaf: string): boolean => {
  const segments = Str.split(leaf, "/");
  return A.contains(segments, "internal") || O.contains(A.last(segments), "index");
};

const publicLeaves = (exportsMap: ExportsMap, shipped: ReadonlyArray<string>) =>
  pipe(
    A.filter(shipped, Str.endsWith(JS_EXTENSION)),
    A.map(Str.slice(0, -Str.length(JS_EXTENSION))),
    A.filter(
      (leaf) =>
        !isBarrelOrInternal(leaf) &&
        O.contains(resolvePackageExport(exportsMap, `./${leaf}`), `./dist/${leaf}${JS_EXTENSION}`)
    )
  );

const readSummary = Effect.fn("EffectIdioms.readSummary")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(file).pipe(EffectIdiomsError.mapError(`could not stat ${file}`));
  if (!exists) {
    return O.none<string>();
  }
  const text = yield* fs.readFileString(file).pipe(EffectIdiomsError.mapError(`could not read ${file}`));
  return moduleDocSummary(text);
});

/**
 * Read the public leaf modules of one unpacked or installed `effect` package.
 *
 * **Example** (Build the program that reads the installed effect)
 *
 * ```ts import.meta.vitest name="Build the program that reads the installed effect"
 * import { readEffectLeaves } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(readEffectLeaves("node_modules/effect")) // => true
 * ```
 *
 * @param effectRoot - Absolute directory that holds the package's `package.json` and `dist`.
 * @returns The package version and one entry per public leaf module, in directory order.
 * @category use-cases
 * @since 0.0.0
 */
export const readEffectLeaves = Effect.fn("EffectIdioms.readEffectLeaves")(function* (effectRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = yield* readPackageManifest(
    effectRoot,
    EffectRootManifest,
    EffectIdiomsError.mapError,
    "could not read the effect manifest"
  );
  const shipped = yield* fs
    .readDirectory(path.join(effectRoot, "dist"), { recursive: true })
    .pipe(EffectIdiomsError.mapError("could not list effect/dist"));
  const modules = yield* Effect.forEach(
    publicLeaves(manifest.exports, shipped),
    (leaf) =>
      Effect.map(readSummary(path.join(effectRoot, "src", `${leaf}.ts`)), (summary) =>
        EffectInstalledModule.make({
          specifier: `${EFFECT_PACKAGE}/${leaf}`,
          packageName: EFFECT_PACKAGE,
          version: manifest.version,
          summary,
        })
      ),
    { concurrency: 8 }
  );
  return { version: manifest.version, modules };
});

const catalogPackages = Effect.fn("EffectIdioms.catalogPackages")(function* (repoRoot: string) {
  const manifest = yield* readPackageManifest(
    repoRoot,
    RootCatalogManifest,
    EffectIdiomsError.mapError,
    "could not read the root catalog"
  );
  return A.sort(A.filter(R.keys(manifest.catalog), Str.startsWith(EFFECT_SCOPE)), Order.String);
});

const readPackageEntry = Effect.fn("EffectIdioms.readPackageEntry")(function* (repoRoot: string, name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packageRoot = path.join(repoRoot, "node_modules", name);
  const installed = yield* fs
    .exists(path.join(packageRoot, "package.json"))
    .pipe(EffectIdiomsError.mapError(`could not stat ${name}`));
  if (!installed) {
    return O.none<EffectInstalledModule>();
  }
  const manifest = yield* readPackageManifest(
    packageRoot,
    EffectPackageManifest,
    EffectIdiomsError.mapError,
    `could not read ${name}/package.json`
  );
  const summary = yield* readSummary(path.join(packageRoot, "src", "index.ts"));
  const module = yield* EffectInstalledModule.makeEffect({
    specifier: name,
    packageName: name,
    version: manifest.version,
    summary: O.orElse(summary, () => manifest.description),
  }).pipe(EffectIdiomsError.mapError(`could not describe ${name}`));
  return O.some(module);
});

const withEffectVersion = (version: SemVer, modules: ReadonlyArray<EffectInstalledModule>): EffectInstalledModules =>
  EffectInstalledModules.make({ effectVersion: version, modules: A.sort(modules, bySpecifier) });

/**
 * Extract every installed Effect module from the repository root's
 * `node_modules`.
 *
 * **Details**
 *
 * The `effect` package's public leaves are the `dist/**\/*.js` files its
 * `exports` map resolves to themselves, except `index` barrels and anything
 * under an `internal` directory. Each `@effect/*` package the root catalog
 * names counts once, by its package name, when it is installed. Modules are
 * sorted by specifier and carry no paths, so the result depends only on what
 * is installed.
 *
 * **Example** (Build the module extraction program)
 *
 * ```ts import.meta.vitest name="Build the module extraction program"
 * import { extractEffectModules } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = extractEffectModules(process.cwd()).pipe(Effect.map((installed) => installed.modules.length))
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root whose `node_modules` and `package.json` catalog are read.
 * @returns The installed modules and the effect version.
 * @category use-cases
 * @since 0.0.0
 */
export const extractEffectModules = Effect.fn("EffectIdioms.extractEffectModules")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  const effect = yield* readEffectLeaves(path.join(repoRoot, "node_modules", EFFECT_PACKAGE));
  const names = yield* catalogPackages(repoRoot);
  const packages = yield* Effect.forEach(names, (name) => readPackageEntry(repoRoot, name), { concurrency: 4 });
  return withEffectVersion(effect.version, A.appendAll(effect.modules, A.getSomes(packages)));
});
