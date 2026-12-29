/**
 * The append-only JSON Lines store every workstation state file shares: one
 * file per partition key, rows appended with private modes, corrupt lines
 * skipped and counted on read, a missing file read as empty history.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Line } from "@beep/jsonl/Line";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { emptyWhenNotFound } from "./WorkstationState.ts";
import type * as O from "effect/Option";
import type * as PlatformError from "effect/PlatformError";

/**
 * Rows that decoded from a JSON Lines file, and how many non-empty lines did not.
 *
 * **Example** (A read with one corrupt line)
 *
 * ```ts
 * import { type JsonLinesRead } from "@beep/repo-cli/test/SharedInternals"
 *
 * const read: JsonLinesRead<string> = { rows: ["ok"], corruptLineCount: 1 }
 * console.log(read.corruptLineCount) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export interface JsonLinesRead<Row> {
  readonly corruptLineCount: number;
  readonly rows: ReadonlyArray<Row>;
}

/**
 * Split JSON Lines content into the rows that decode and a count of the
 * non-empty lines that do not, so one bad line never hides the history.
 *
 * **Example** (Count a corrupt line)
 *
 * ```ts
 * import { partitionJsonLines } from "@beep/repo-cli/test/SharedInternals"
 * import * as O from "effect/Option"
 *
 * const read = partitionJsonLines((line: string) => (line === "ok" ? O.some(line) : O.none()))("ok\nbad\n")
 * console.log(read.rows.length, read.corruptLineCount) // 1 1
 * ```
 *
 * @param decodeOption - Decodes one line, or none when the line is corrupt.
 * @returns A reader from file content to rows and the corrupt-line count.
 * @category parsing
 * @since 0.0.0
 */
export const partitionJsonLines =
  <Row>(decodeOption: (line: string) => O.Option<Row>) =>
  (content: string): JsonLinesRead<Row> => {
    const lines = A.filter(A.map(Line.records(content), Str.trim), Str.isNonEmpty);
    const rows = A.getSomes(A.map(lines, decodeOption));
    return { rows, corruptLineCount: A.length(lines) - A.length(rows) };
  };

/**
 * What a JSON Lines store needs to know about its rows and its files.
 *
 * **Example** (Name the label)
 *
 * ```ts
 * import { type JsonLinesStoreOptions } from "@beep/repo-cli/test/SharedInternals"
 *
 * const label: JsonLinesStoreOptions<string, string, never>["label"] = { scope: "effect-idioms", noun: "advice" }
 * console.log(label.noun) // "advice"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export interface JsonLinesStoreOptions<Row, Partition, E> {
  /** Decodes one stored line, or none when it is corrupt. */
  readonly decodeOption: (line: string) => O.Option<Row>;
  /** The directory the partition files live in. */
  readonly directory: string;
  /** Encodes one row as a single JSON line. */
  readonly encode: (row: Row) => Effect.Effect<string, E>;
  /** The file name for a partition. */
  readonly fileName: (partition: Partition) => string;
  /** The store's label in the corrupt-line warning, e.g. `[effect-idioms] ... advice line(s)`. */
  readonly label: { readonly scope: string; readonly noun: string };
  /** Maps a filesystem failure other than a missing file to the store's error. */
  readonly onPlatformError: (error: PlatformError.PlatformError) => E;
  /** The partition a row belongs to. */
  readonly partitionOf: (row: Row) => Partition;
}

/**
 * The two operations of an append-only store.
 *
 * **Example** (Name the operations)
 *
 * ```ts
 * import { type JsonLinesStore } from "@beep/repo-cli/test/SharedInternals"
 *
 * const operations: ReadonlyArray<keyof JsonLinesStore<string, string, never>> = ["append", "list"]
 * console.log(operations.length) // 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export interface JsonLinesStore<Row, Partition, E> {
  readonly append: (row: Row) => Effect.Effect<void, E>;
  readonly list: (partition: Partition) => Effect.Effect<ReadonlyArray<Row>, E>;
}

/**
 * Build a filesystem-backed append-only JSON Lines store.
 *
 * **Details**
 *
 * The directory is created `0700` and files `0600` on first append: these
 * files name sessions, checkouts and people, and belong to one user. A
 * missing file lists as empty; a corrupt line is skipped with one warning.
 *
 * **Example** (Describe a store)
 *
 * ```ts
 * import { makeJsonLinesStore } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(typeof makeJsonLinesStore) // "function"
 * ```
 *
 * @param options - Row codec, partitioning, directory and error mapping.
 * @returns The store's `append` and `list`.
 * @category services
 * @since 0.0.0
 */
export const makeJsonLinesStore = Effect.fn("JsonLinesStore.make")(function* <Row, Partition, E>(
  options: JsonLinesStoreOptions<Row, Partition, E>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fileFor = (partition: Partition): string => path.join(options.directory, options.fileName(partition));
  const read = partitionJsonLines(options.decodeOption);
  const store: JsonLinesStore<Row, Partition, E> = {
    append: (row) =>
      options.encode(row).pipe(
        Effect.flatMap((encoded) =>
          fs.makeDirectory(options.directory, { recursive: true, mode: 0o700 }).pipe(
            Effect.andThen(
              fs.writeFileString(fileFor(options.partitionOf(row)), Line.frame([encoded]), {
                flag: "a",
                mode: 0o600,
              })
            ),
            Effect.mapError(options.onPlatformError)
          )
        )
      ),
    list: (partition) =>
      fs.readFileString(fileFor(partition)).pipe(
        Effect.map(read),
        Effect.tap((result) =>
          result.corruptLineCount > 0
            ? Console.warn(
                `[${options.label.scope}] skipped ${result.corruptLineCount} corrupt ${options.label.noun} line(s)`
              )
            : Effect.void
        ),
        Effect.map((result) => result.rows),
        emptyWhenNotFound(options.onPlatformError)
      ),
  };
  return store;
});
