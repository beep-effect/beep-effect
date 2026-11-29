/**
 * `beep schema-idioms` programs: generate, write and check the committed
 * schema index, print one slice, and print the name-tell hints of a file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import { diffIdiomIndexDirectory, writeIdiomIndexDirectory } from "../IdiomIndex/IdiomIndex.ts";
import { SchemaIdiomHintInput } from "./SchemaIdiomHints.model.ts";
import { schemaIdiomHints } from "./SchemaIdiomHints.ts";
import { SchemaIdiomsError } from "./SchemaIdioms.errors.ts";
import { extractSchemaIndex } from "./SchemaIdioms.extract.ts";
import {
  lookupSliceFile,
  renderSchemaIdiomHints,
  renderSchemaIndexFiles,
  SCHEMA_INDEX_DIRECTORY,
} from "./SchemaIdioms.render.ts";
import type { IdiomIndexFile } from "../IdiomIndex/IdiomIndex.model.ts";
import type { SchemaIdiomsLookupTopic } from "./SchemaIdioms.model.ts";

/**
 * Extract the index from the installed effect and render its files.
 *
 * **Example** (Build the program that counts the generated files)
 *
 * ```ts import.meta.vitest name="Build the program that counts the generated files"
 * import { generateSchemaIndexFiles } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as A from "effect/Array"
 * import * as Effect from "effect/Effect"
 *
 * const program = generateSchemaIndexFiles(process.cwd()).pipe(Effect.map(A.length))
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @returns The eight slices and the README.
 * @category use-cases
 * @since 0.0.0
 */
export const generateSchemaIndexFiles = Effect.fn("SchemaIdioms.generateSchemaIndexFiles")(function* (
  repoRoot: string
) {
  const index = yield* extractSchemaIndex(repoRoot);
  return renderSchemaIndexFiles(index);
});

const indexDirectory = Effect.fn("SchemaIdioms.indexDirectory")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  return path.join(repoRoot, SCHEMA_INDEX_DIRECTORY);
});

/**
 * Compare the committed index directory against generated files.
 *
 * **Example** (Build the program that checks the committed index)
 *
 * ```ts import.meta.vitest name="Build the program that checks the committed index"
 * import { diffSchemaIndexFiles } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = diffSchemaIndexFiles(process.cwd(), [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param files - The files the installed effect generates.
 * @returns Every drift, sorted by file name; empty when the directory is current.
 * @category use-cases
 * @since 0.0.0
 */
export const diffSchemaIndexFiles = Effect.fn("SchemaIdioms.diffSchemaIndexFiles")(function* (
  repoRoot: string,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const directory = yield* indexDirectory(repoRoot);
  return yield* diffIdiomIndexDirectory(directory, SCHEMA_INDEX_DIRECTORY, SchemaIdiomsError.mapError, files);
});

/**
 * Write the generated files into the index directory and delete committed
 * Markdown files nothing generates.
 *
 * **Example** (Build the program that regenerates the index)
 *
 * ```ts import.meta.vitest name="Build the program that regenerates the index"
 * import { writeSchemaIndexFiles } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = writeSchemaIndexFiles(process.cwd(), [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param files - The files to write.
 * @returns The drift that was repaired.
 * @category use-cases
 * @since 0.0.0
 */
export const writeSchemaIndexFiles = Effect.fn("SchemaIdioms.writeSchemaIndexFiles")(function* (
  repoRoot: string,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const directory = yield* indexDirectory(repoRoot);
  return yield* writeIdiomIndexDirectory(directory, SCHEMA_INDEX_DIRECTORY, SchemaIdiomsError.mapError, files);
});

/**
 * Read the committed slice a lookup topic names.
 *
 * **Example** (Build the program that reads the number slice)
 *
 * ```ts import.meta.vitest name="Build the program that reads the number slice"
 * import { readSchemaIndexSlice } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = readSchemaIndexSlice(process.cwd(), "number")
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param topic - The wire type or role topic.
 * @returns The slice's Markdown text.
 * @category use-cases
 * @since 0.0.0
 */
export const readSchemaIndexSlice = Effect.fn("SchemaIdioms.readSchemaIndexSlice")(function* (
  repoRoot: string,
  topic: SchemaIdiomsLookupTopic
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = lookupSliceFile(topic);
  const directory = yield* indexDirectory(repoRoot);
  return yield* fs
    .readFileString(path.join(directory, file))
    .pipe(
      SchemaIdiomsError.mapError(
        `could not read ${SCHEMA_INDEX_DIRECTORY}/${file}; run bun run beep schema-idioms index --write`
      )
    );
});

/**
 * Read one file and render its name-tell hints as the advisory message.
 *
 * **Example** (Build the program that hints a file)
 *
 * ```ts import.meta.vitest name="Build the program that hints a file"
 * import { hintSchemaIdiomsFile } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = hintSchemaIdiomsFile("packages/demo/src/Fleet.ts")
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param file - Path of the TypeScript file, absolute or relative to the working directory.
 * @returns The message, or none when the file has no hints.
 * @category use-cases
 * @since 0.0.0
 */
export const hintSchemaIdiomsFile = Effect.fn("SchemaIdioms.hintSchemaIdiomsFile")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(file).pipe(SchemaIdiomsError.mapError(`could not read ${file}`));
  return pipe(SchemaIdiomHintInput.make({ file, text, written: O.none() }), schemaIdiomHints, renderSchemaIdiomHints);
});
