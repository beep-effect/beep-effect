/**
 * Compare a committed Markdown index directory with the files its generator
 * produces, rewrite it to match them, and read the installed effect manifest
 * both generators start from. The generated idiom indexes
 * (`beep schema-idioms index`, `beep effect-idioms index`) share these
 * programs and keep their own error types through an error mapper.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { IdiomIndexDrift } from "./IdiomIndex.model.ts";
import type { ErrorMapper } from "@beep/utils/Errors";
import type { IdiomIndexFile } from "./IdiomIndex.model.ts";

const byFile: Order.Order<IdiomIndexDrift> = Order.mapInput(Order.String, (drift: IdiomIndexDrift) => drift.file);

const committedMarkdown = Effect.fnUntraced(function* <E>(
  directory: string,
  label: string,
  mapError: ErrorMapper<E, [message: string]>
) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(directory).pipe(mapError(`could not stat ${label}`));
  if (!exists) {
    return A.empty<string>();
  }
  const names = yield* fs.readDirectory(directory).pipe(mapError(`could not list ${label}`));
  return A.filter(names, Str.endsWith(".md"));
});

/**
 * Compare a committed index directory against generated files.
 *
 * **Details**
 *
 * Only `.md` files of the directory take part: a generated file that is not
 * committed is `missing`, one whose text differs is `changed`, and a committed
 * Markdown file nothing generates is `extra`. A directory that does not exist
 * reports every generated file as missing.
 *
 * **Example** (Build the program that checks a directory)
 *
 * ```ts import.meta.vitest name="Build the program that checks a directory"
 * import { diffIdiomIndexDirectory } from "@beep/repo-cli/commands/IdiomIndex"
 * import { SchemaIdiomsError } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = diffIdiomIndexDirectory("/repo/index", "index", SchemaIdiomsError.mapError, [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param directory - Absolute path of the committed directory.
 * @param label - The directory as named in error messages.
 * @param mapError - Maps a file system failure and its message to the caller's error.
 * @param files - The files the generator produces.
 * @returns Every drift, sorted by file name; empty when the directory is current.
 * @category use-cases
 * @since 0.0.0
 */
export const diffIdiomIndexDirectory = Effect.fn("IdiomIndex.diffIdiomIndexDirectory")(function* <E>(
  directory: string,
  label: string,
  mapError: ErrorMapper<E, [message: string]>,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const committed = yield* committedMarkdown(directory, label, mapError);
  const generatedNames = HashSet.fromIterable(A.map(files, (file) => file.file));
  const generatedDrift = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file) {
      if (!A.contains(committed, file.file)) {
        return IdiomIndexDrift.makeOption({ file: file.file, change: "missing" });
      }
      const text = yield* fs
        .readFileString(path.join(directory, file.file))
        .pipe(mapError(`could not read ${file.file}`));
      return text === file.content
        ? O.none<IdiomIndexDrift>()
        : IdiomIndexDrift.makeOption({ file: file.file, change: "changed" });
    }),
    { concurrency: 1 }
  );
  const extra = A.map(
    A.filter(committed, (name) => !HashSet.has(generatedNames, name)),
    (name) => IdiomIndexDrift.make({ file: name, change: "extra" })
  );
  return A.sort(A.appendAll(A.getSomes(generatedDrift), extra), byFile);
});

/**
 * Write the generated files into the index directory and delete committed
 * Markdown files nothing generates.
 *
 * **Details**
 *
 * Only missing and changed files are written; the directory is created first
 * when it does not exist. Files other than `.md` are left alone.
 *
 * **Example** (Build the program that rewrites a directory)
 *
 * ```ts import.meta.vitest name="Build the program that rewrites a directory"
 * import { writeIdiomIndexDirectory } from "@beep/repo-cli/commands/IdiomIndex"
 * import { SchemaIdiomsError } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 *
 * const program = writeIdiomIndexDirectory("/repo/index", "index", SchemaIdiomsError.mapError, [])
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param directory - Absolute path of the committed directory.
 * @param label - The directory as named in error messages.
 * @param mapError - Maps a file system failure and its message to the caller's error.
 * @param files - The files to write.
 * @returns The drift that was repaired.
 * @category use-cases
 * @since 0.0.0
 */
export const writeIdiomIndexDirectory = Effect.fn("IdiomIndex.writeIdiomIndexDirectory")(function* <E>(
  directory: string,
  label: string,
  mapError: ErrorMapper<E, [message: string]>,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const drift = yield* diffIdiomIndexDirectory(directory, label, mapError, files);
  yield* fs.makeDirectory(directory, { recursive: true }).pipe(mapError(`could not create ${label}`));
  const extra = A.filter(drift, (entry) => entry.change === "extra");
  const staleNames = HashSet.fromIterable(
    A.map(
      A.filter(drift, (entry) => entry.change !== "extra"),
      (entry) => entry.file
    )
  );
  yield* Effect.forEach(
    A.filter(files, (file) => HashSet.has(staleNames, file.file)),
    (file) =>
      fs.writeFileString(path.join(directory, file.file), file.content).pipe(mapError(`could not write ${file.file}`)),
    { concurrency: 1, discard: true }
  );
  yield* Effect.forEach(
    extra,
    (entry) => fs.remove(path.join(directory, entry.file)).pipe(mapError(`could not remove ${entry.file}`)),
    { concurrency: 1, discard: true }
  );
  return drift;
});

/**
 * Read the `package.json` of an installed package and decode the fields a
 * generator needs.
 *
 * **Details**
 *
 * A missing file, unreadable JSON and a schema mismatch all fail through
 * `mapError` with the same message, so each caller names what it was reading.
 *
 * **Example** (Read the installed effect version)
 *
 * ```ts import.meta.vitest name="Read the installed effect version"
 * import { readPackageManifest } from "@beep/repo-cli/commands/IdiomIndex"
 * import { SchemaIdiomsError } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as Effect from "effect/Effect"
 * import * as S from "effect/Schema"
 *
 * const manifest = S.Struct({ version: S.String })
 * const program = readPackageManifest("/repo/node_modules/effect", manifest, SchemaIdiomsError.mapError, "could not read the effect version")
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param packageRoot - Absolute path of the installed package directory.
 * @param schema - The manifest fields to decode.
 * @param mapError - Maps a read or decode failure and its message to the caller's error.
 * @param message - The failure message.
 * @returns The decoded manifest fields.
 * @category use-cases
 * @since 0.0.0
 */
export const readPackageManifest = Effect.fn("IdiomIndex.readPackageManifest")(function* <A, E>(
  packageRoot: string,
  schema: S.Decoder<A>,
  mapError: ErrorMapper<E, [message: string]>,
  message: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs
    .readFileString(path.join(packageRoot, "package.json"))
    .pipe(Effect.flatMap(S.decodeUnknownEffect(S.fromJsonString(schema))), mapError(message));
});
