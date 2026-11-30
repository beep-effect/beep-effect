/**
 * Append-only IO for `harness-ledger/rows/YYYY-MM.jsonl`.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { Line } from "@beep/jsonl/Line";
import { HarnessLedgerRow } from "@beep/repo-ai-metrics";
import { A, pipe, Str } from "@beep/utils";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { HarnessLedgerBusyError, HarnessLedgerIoError } from "../HarnessLedger.errors.ts";
import { listDirectorySorted } from "./Fs.ts";
import type { O } from "@beep/utils";

const encodeRowJsonValue = S.encodeUnknownEffect(S.toCodecJson(HarnessLedgerRow));

/**
 * Month key `YYYY-MM` of a row's creation instant (UTC).
 *
 * @internal
 * @param createdAt - Row creation instant; the month is taken in UTC, not local time.
 * @returns The `YYYY-MM` key that names the month file (`<key>.jsonl`) the row is appended to.
 * @category formatting
 * @since 0.0.0
 */
export const ledgerMonthOf = (createdAt: DateTime.Utc): string =>
  pipe(DateTime.formatIsoDateUtc(createdAt), Str.slice(0, 7));

/**
 * Absolute path of the ledger rows directory under a repo root.
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
const ledgerRowsDir = Effect.fn("HarnessLedger.ledgerRowsDir")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  return path.join(repoRoot, "harness-ledger", "rows");
});

/**
 * Encode a row as its JSON-safe value (for `--json` output).
 *
 * @internal
 * @param row - Decoded ledger row to render.
 * @returns An effect yielding the row's JSON-codec encoding (plain objects, ISO date strings), failing with `HarnessLedgerIoError` when encoding fails.
 * @category formatting
 * @since 0.0.0
 */
export const encodeLedgerRowValue = (row: HarnessLedgerRow) =>
  encodeRowJsonValue(row).pipe(Effect.mapError(HarnessLedgerIoError.wrap(`Failed to encode ledger row ${row.rowId}.`)));

const isRowsFile = (name: string): boolean => /^\d{4}-\d{2}\.jsonl$/.test(name);

/**
 * Read and decode every row of every month file, oldest file first and in
 * file order.
 *
 * **Details**
 *
 * A missing rows directory is an empty ledger. An undecodable line fails the
 * read: the ledger is single-writer, so a bad line is corruption, not noise.
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const readLedgerRows = Effect.fn("HarnessLedger.readLedgerRows")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* ledgerRowsDir(repoRoot);
  const listDirectorySorted1 = yield* listDirectorySorted(dir);
  const files = pipe(listDirectorySorted1, A.filter(isRowsFile));
  const perFile = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (name: string) {
      const file = path.join(dir, name);
      const text = yield* fs
        .readFileString(file)
        .pipe(Effect.mapError(HarnessLedgerIoError.wrap(`Failed to read ${file}.`)));
      const lines = pipe(Line.records(text), A.map(Str.trim), A.filter(Str.isNonEmpty));
      return yield* Effect.forEach(
        lines,
        (line, index) =>
          HarnessLedgerRow.decodeJsonEffect(line).pipe(
            Effect.mapError(
              HarnessLedgerIoError.wrap(`harness-ledger/rows/${name}:${index + 1} is not a HarnessLedgerRow.`)
            )
          ),
        { concurrency: 1 }
      );
    }),
    { concurrency: 1 }
  );
  return A.flatten(perFile);
});

/**
 * Append rows to their month files, creating a month file on first write.
 *
 * **Details**
 *
 * Opens each file with the append flag; existing lines are never rewritten.
 * Yields the repo-relative paths of the month files written.
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const appendLedgerRows = Effect.fn("HarnessLedger.appendLedgerRows")(function* (
  repoRoot: string,
  rows: ReadonlyArray<HarnessLedgerRow>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* ledgerRowsDir(repoRoot);
  yield* fs
    .makeDirectory(dir, { recursive: true })
    .pipe(Effect.mapError(HarnessLedgerIoError.wrap(`Failed to create ${dir}.`)));
  const encoded = yield* Effect.forEach(
    rows,
    (row) =>
      HarnessLedgerRow.encodeJsonEffect(row).pipe(
        Effect.mapBoth({
          onFailure: HarnessLedgerIoError.wrap(`Failed to encode ledger row ${row.rowId}.`),
          onSuccess: (line) => [ledgerMonthOf(row.createdAt), line] as const,
        })
      ),
    { concurrency: 1 }
  );
  const months = pipe(
    encoded,
    A.map(([month]) => month),
    A.dedupe
  );
  const written = yield* Effect.forEach(
    months,
    (month) => {
      const file = path.join(dir, `${month}.jsonl`);
      const text = pipe(
        encoded,
        A.filter(([rowMonth]) => rowMonth === month),
        A.map(([, line]) => line),
        Line.frame
      );
      return fs
        .writeFileString(file, text, { flag: "a" })
        .pipe(
          Effect.as(`harness-ledger/rows/${month}.jsonl`),
          Effect.mapError(HarnessLedgerIoError.wrap(`Failed to append ${file}.`))
        );
    },
    { concurrency: 1 }
  );
  return written;
});

/**
 * Run `effect` under the exclusive ledger write fence
 * `harness-ledger/.write.lock`, next to the rows directory.
 *
 * **Details**
 *
 * The fence is created with the `wx` open flag, so exactly one writer holds
 * it; it wraps the whole read-check-append of a writer so two concurrent
 * dispositions of one chain head cannot both append. An existing lock fails
 * with `HarnessLedgerBusyError` and is left in place. The fence is removed
 * after `effect` completes, fails, or is interrupted; a lock left by a killed
 * process must be removed by hand once no writer is running.
 *
 * @internal
 * @param repoRoot - Repository root holding `harness-ledger/`.
 * @param effect - The read-check-append to run while holding the fence.
 * @returns `effect`, run only after the fence is acquired.
 * @category utilities
 * @since 0.0.0
 */
export const withLedgerWriteFence = Effect.fn("HarnessLedger.withLedgerWriteFence")(function* <A, E, R>(
  repoRoot: string,
  effect: Effect.Effect<A, E, R>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const ledgerDir = path.join(repoRoot, "harness-ledger");
  const lockFile = path.join(ledgerDir, ".write.lock");
  yield* fs
    .makeDirectory(ledgerDir, { recursive: true })
    .pipe(Effect.mapError(HarnessLedgerIoError.wrap(`Failed to create ${ledgerDir}.`)));
  const acquire = fs
    .writeFileString(lockFile, "harness-ledger write fence\n", { flag: "wx" })
    .pipe(
      Effect.catchTag("PlatformError", (error) =>
        Effect.fail(
          error.reason._tag === "AlreadyExists"
            ? HarnessLedgerBusyError.new(lockFile)
            : HarnessLedgerIoError.new(`Failed to acquire ${lockFile}.`, error)
        )
      )
    );
  return yield* Effect.acquireUseRelease(
    acquire,
    () => effect,
    () => fs.remove(lockFile, { force: true }).pipe(Effect.ignore)
  );
});

/**
 * Find a row by id.
 *
 * @internal
 * @category queries
 * @since 0.0.0
 */
export const findLedgerRow: {
  (rowId: string): (rows: ReadonlyArray<HarnessLedgerRow>) => O.Option<HarnessLedgerRow>;
  (rows: ReadonlyArray<HarnessLedgerRow>, rowId: string): O.Option<HarnessLedgerRow>;
} = dual(
  2,
  (rows: ReadonlyArray<HarnessLedgerRow>, rowId: string): O.Option<HarnessLedgerRow> =>
    A.findFirst(rows, (row) => row.rowId === rowId)
);
