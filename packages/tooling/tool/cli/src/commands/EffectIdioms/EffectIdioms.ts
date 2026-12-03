/**
 * `beep effect-idioms` programs: join the installed modules with the curated
 * tables, generate, write and check the committed module index, and print one
 * slice of it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as SemVer from "effect/SemVer";
import { diffIdiomIndexDirectory, writeIdiomIndexDirectory } from "../IdiomIndex/IdiomIndex.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { extractEffectModules } from "./EffectIdioms.extract.ts";
import { EffectModuleEntry, EffectModuleExclusion, EffectModuleIndex } from "./EffectIdioms.model.ts";
import { EFFECT_MODULE_INDEX_DIRECTORY, needSliceFile, renderEffectModuleIndexFiles } from "./EffectIdioms.render.ts";
import { EFFECT_MODULE_TABLES } from "./EffectModuleNeeds.model.ts";
import type { IdiomIndexFile } from "../IdiomIndex/IdiomIndex.model.ts";
import type {
  EffectInstalledModule,
  EffectInstalledModules,
  EffectModuleTables,
  EffectNeed,
} from "./EffectIdioms.model.ts";

const TABLES_FILE = "packages/tooling/tool/cli/src/commands/EffectIdioms/EffectModuleNeeds.model.ts";

/**
 * Every way the curated tables disagree with the installed modules, one line
 * each; empty when the tables place every installed module exactly once.
 *
 * **Details**
 *
 * A module is unplaced when neither the needs nor the exclusion table names
 * it, and doubled when both do. A needs or exclusion key that is not
 * installed is stale, and so is an overlay key the index does not list.
 *
 * **Example** (Find an unplaced module)
 *
 * ```ts import.meta.vitest name="Find an unplaced module"
 * import {
 *   EffectInstalledModule,
 *   EffectInstalledModules,
 *   EffectModuleTables,
 *   effectModuleTableProblems,
 * } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 * import * as SemVer from "effect/SemVer"
 *
 * const version = SemVer.make({ major: 4, minor: 1, patch: 7 })
 * const installed = EffectInstalledModules.make({
 *   effectVersion: version,
 *   modules: [EffectInstalledModule.make({ specifier: "effect/Schedule", packageName: "effect", version, summary: O.none() })],
 * })
 * const tables = EffectModuleTables.make({ needs: {}, exclusions: {}, overlay: {} })
 * effectModuleTableProblems(installed, tables)[0] // => "unplaced: effect/Schedule is in neither the needs nor the exclusion table"
 * ```
 *
 * @param installed - The extracted modules.
 * @param tables - The curated tables to check.
 * @returns One line per problem: unplaced, doubled, then stale entries.
 * @category validation
 * @since 0.0.0
 */
export const effectModuleTableProblems: {
  (tables: EffectModuleTables): (installed: EffectInstalledModules) => ReadonlyArray<string>;
  (installed: EffectInstalledModules, tables: EffectModuleTables): ReadonlyArray<string>;
} = dual(2, (installed: EffectInstalledModules, tables: EffectModuleTables): ReadonlyArray<string> => {
  const specifiers = HashSet.fromIterable(A.map(installed.modules, (module) => module.specifier));
  const isInstalled = (specifier: string): boolean => HashSet.has(specifiers, specifier);
  const listed = (specifier: string): boolean => R.has(tables.needs, specifier) && isInstalled(specifier);
  return [
    ...A.map(
      A.filter(
        installed.modules,
        (module) => !R.has(tables.needs, module.specifier) && !R.has(tables.exclusions, module.specifier)
      ),
      (module) => `unplaced: ${module.specifier} is in neither the needs nor the exclusion table`
    ),
    ...A.map(
      A.filter(R.keys(tables.needs), (specifier) => R.has(tables.exclusions, specifier)),
      (specifier) => `doubled: ${specifier} is in both the needs and the exclusion table`
    ),
    ...A.map(
      A.filter(A.appendAll(R.keys(tables.needs), R.keys(tables.exclusions)), (specifier) => !isInstalled(specifier)),
      (specifier) => `stale: ${specifier} is not installed`
    ),
    ...A.map(
      A.filter(R.keys(tables.overlay), (specifier) => !listed(specifier)),
      (specifier) => `stale overlay: ${specifier} is not a listed module`
    ),
  ];
});

const entryOf =
  (tables: EffectModuleTables) =>
  (module: EffectInstalledModule): O.Option<EffectModuleEntry> =>
    O.map(R.get(tables.needs, module.specifier), (needs) =>
      EffectModuleEntry.make({
        specifier: module.specifier,
        packageName: module.packageName,
        version: module.version,
        summary: module.summary,
        needs,
        overlay: R.get(tables.overlay, module.specifier),
      })
    );

const exclusionOf =
  (tables: EffectModuleTables) =>
  (module: EffectInstalledModule): O.Option<EffectModuleExclusion> =>
    O.map(R.get(tables.exclusions, module.specifier), (reason) =>
      EffectModuleExclusion.make({ specifier: module.specifier, reason })
    );

/**
 * Join the installed modules with the curated tables into the module index,
 * or fail naming every module the tables do not place exactly once.
 *
 * **Example** (Classify against the curated tables)
 *
 * ```ts import.meta.vitest name="Classify against the curated tables"
 * import { classifyEffectModules, EFFECT_MODULE_TABLES, EffectInstalledModules } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 * import * as SemVer from "effect/SemVer"
 *
 * const installed = EffectInstalledModules.make({ effectVersion: SemVer.make({ major: 4, minor: 1, patch: 7 }), modules: [] })
 * Effect.isEffect(classifyEffectModules(installed, EFFECT_MODULE_TABLES)) // => true
 * ```
 *
 * @param installed - The extracted modules, sorted by specifier.
 * @param tables - The curated tables, normally {@link EFFECT_MODULE_TABLES}.
 * @returns The index, keeping the installed order.
 * @category use-cases
 * @since 0.0.0
 */
export const classifyEffectModules: {
  (
    tables: EffectModuleTables
  ): (installed: EffectInstalledModules) => Effect.Effect<EffectModuleIndex, EffectIdiomsError>;
  (installed: EffectInstalledModules, tables: EffectModuleTables): Effect.Effect<EffectModuleIndex, EffectIdiomsError>;
} = dual(
  2,
  (
    installed: EffectInstalledModules,
    tables: EffectModuleTables
  ): Effect.Effect<EffectModuleIndex, EffectIdiomsError> =>
    A.match(effectModuleTableProblems(installed, tables), {
      onEmpty: () =>
        Effect.succeed(
          EffectModuleIndex.make({
            effectVersion: installed.effectVersion,
            modules: A.getSomes(A.map(installed.modules, entryOf(tables))),
            excluded: A.getSomes(A.map(installed.modules, exclusionOf(tables))),
          })
        ),
      onNonEmpty: (problems) =>
        Effect.fail(
          EffectIdiomsError.new(
            A.join(
              [
                `the curated module tables do not match the modules installed with effect ${SemVer.format(installed.effectVersion)}; edit ${TABLES_FILE}:`,
                ...problems,
              ],
              "\n"
            )
          )
        ),
    })
);

/**
 * Extract the installed modules, classify them and render the index files.
 *
 * **Example** (Build the program that counts the generated module index files)
 *
 * ```ts import.meta.vitest name="Build the program that counts the generated module index files"
 * import { generateEffectModuleIndexFiles } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as A from "effect/Array"
 * import * as Effect from "effect/Effect"
 *
 * const program = generateEffectModuleIndexFiles(process.cwd()).pipe(Effect.map(A.length))
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @returns The twenty-three need slices and the README.
 * @category use-cases
 * @since 0.0.0
 */
export const generateEffectModuleIndexFiles = Effect.fn("EffectIdioms.generateEffectModuleIndexFiles")(function* (
  repoRoot: string
) {
  const installed = yield* extractEffectModules(repoRoot);
  const index = yield* classifyEffectModules(installed, EFFECT_MODULE_TABLES);
  return renderEffectModuleIndexFiles(index);
});

const indexDirectory = Effect.fn("EffectIdioms.indexDirectory")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  return path.join(repoRoot, EFFECT_MODULE_INDEX_DIRECTORY);
});

/**
 * Compare the committed module index directory against generated files.
 *
 * **Example** (Build the program that checks the committed module index)
 *
 * ```ts import.meta.vitest name="Build the program that checks the committed module index"
 * import { diffEffectModuleIndexFiles } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = diffEffectModuleIndexFiles(process.cwd(), [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param files - The files the installed packages generate.
 * @returns Every drift, sorted by file name; empty when the directory is current.
 * @category use-cases
 * @since 0.0.0
 */
export const diffEffectModuleIndexFiles = Effect.fn("EffectIdioms.diffEffectModuleIndexFiles")(function* (
  repoRoot: string,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const directory = yield* indexDirectory(repoRoot);
  return yield* diffIdiomIndexDirectory(directory, EFFECT_MODULE_INDEX_DIRECTORY, EffectIdiomsError.mapError, files);
});

/**
 * Write the generated files into the module index directory and delete
 * committed Markdown files nothing generates.
 *
 * **Example** (Build the program that regenerates the module index)
 *
 * ```ts import.meta.vitest name="Build the program that regenerates the module index"
 * import { writeEffectModuleIndexFiles } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = writeEffectModuleIndexFiles(process.cwd(), [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param files - The files to write.
 * @returns The drift that was repaired.
 * @category use-cases
 * @since 0.0.0
 */
export const writeEffectModuleIndexFiles = Effect.fn("EffectIdioms.writeEffectModuleIndexFiles")(function* (
  repoRoot: string,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const directory = yield* indexDirectory(repoRoot);
  return yield* writeIdiomIndexDirectory(directory, EFFECT_MODULE_INDEX_DIRECTORY, EffectIdiomsError.mapError, files);
});

/**
 * Read the committed slice of one need.
 *
 * **Example** (Build the program that reads the resilience slice)
 *
 * ```ts import.meta.vitest name="Build the program that reads the resilience slice"
 * import { readEffectModuleIndexSlice } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = readEffectModuleIndexSlice(process.cwd(), "resilience")
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param need - The need whose slice to read.
 * @returns The slice's Markdown text.
 * @category use-cases
 * @since 0.0.0
 */
export const readEffectModuleIndexSlice = Effect.fn("EffectIdioms.readEffectModuleIndexSlice")(function* (
  repoRoot: string,
  need: EffectNeed
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = needSliceFile(need);
  const directory = yield* indexDirectory(repoRoot);
  return yield* pipe(
    fs.readFileString(path.join(directory, file)),
    EffectIdiomsError.mapError(
      `could not read ${EFFECT_MODULE_INDEX_DIRECTORY}/${file}; run bun run beep effect-idioms index --write`
    )
  );
});
