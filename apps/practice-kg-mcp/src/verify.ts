#!/usr/bin/env bun

/**
 * Bundle acceptance sweep entrypoint: proves every graph row resolves, and
 * diffs the matter tables against the bundle being replaced.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DuckDb, DuckDbConnectionOptions } from "@beep/duckdb";
import {
  diffPracticeKgMatterTables,
  PracticeKgMatterTablesComparison,
  PracticeKgProjectionError,
  readPracticeKgMatterTables,
  verifyPracticeKgBundle,
} from "@beep/law-practice-server";
import { makePracticeKgPgliteLayer } from "@beep/law-practice-server/PracticeKgHost";
import { runMcpbEntrypoint } from "@beep/mcpb-kit";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import type { PracticeKgMatterTables } from "@beep/law-practice-server";

const bundleDir = Flag.Directory("bundle-dir", { mustExist: true });
const compareTo = Flag.optional(Flag.Directory("compare-to", { mustExist: true }));
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const printJson = (value: unknown) => encodeJson(value).pipe(Effect.flatMap(Console.log));

const duckStore = (path: Path.Path, dir: string) =>
  DuckDb.makeNodeLayer(
    DuckDbConnectionOptions.make({
      databaseOptions: { access_mode: "READ_ONLY" },
      databasePath: path.join(dir, "practice.duckdb"),
    })
  );

// The old bundle's DuckDB is read-only and multi-process, so it opens beside the new one.
// Its failures name the old bundle: the new bundle's own read shares the same message otherwise.
const comparisonAgainst = (path: Path.Path, dir: string) => (next: PracticeKgMatterTables) =>
  duckStore(path, dir).pipe(
    Layer.build,
    Effect.flatMap((context) => readPracticeKgMatterTables.pipe(Effect.provide(context))),
    Effect.scoped,
    PracticeKgProjectionError.mapError(
      `Practice KG matter tables of the --compare-to bundle "${dir}" could not be read.`
    ),
    Effect.map((base) => ({
      compareTo: dir,
      diff: diffPracticeKgMatterTables(PracticeKgMatterTablesComparison.make({ base, next })),
    }))
  );

/**
 * Parse the practice KG verify flags and run the command against the supplied services.
 *
 * **Example** (Run with explicit arguments)
 *
 * ```ts
 * import { verifyCommand } from "./verify.ts"
 * import * as Command from "effect/cli/Command"
 * const run = Command.runWith(verifyCommand, { version: "0.0.0" })
 * console.log(typeof run) // "function"
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const verifyCommand = Command.make(
  "verify",
  { bundleDir, compareTo },
  Effect.fnUntraced(function* (flags) {
    const path = yield* Path.Path;
    const stores = Layer.mergeAll(
      makePracticeKgPgliteLayer(path.join(flags.bundleDir, "kg.pglite")),
      duckStore(path, flags.bundleDir)
    );
    const { diff, summary } = yield* stores.pipe(
      Layer.build,
      Effect.flatMap((context) =>
        Effect.gen(function* () {
          const summary = yield* verifyPracticeKgBundle;
          yield* printJson(summary);
          const diff = yield* O.match(flags.compareTo, {
            onNone: () => Effect.succeedNone,
            onSome: (dir) => Effect.asSome(Effect.flatMap(readPracticeKgMatterTables, comparisonAgainst(path, dir))),
          });
          return { diff, summary };
        }).pipe(Effect.provide(context))
      ),
      Effect.scoped
    );
    yield* O.match(diff, { onNone: () => Effect.void, onSome: printJson });
    yield* Effect.succeed(summary).pipe(
      Effect.filterOrFail(
        (result) => result.ok,
        () =>
          PracticeKgProjectionError.make({
            message: "Practice KG bundle verification found rows that do not resolve; see the printed summary.",
          })
      )
    );
    yield* Effect.succeed(diff).pipe(
      Effect.filterOrFail(
        (comparison) => !O.exists(comparison, (result) => result.diff.lost),
        () =>
          PracticeKgProjectionError.make({
            message:
              "Practice KG bundle lost a matter, a docket, or a number against the bundle it replaces; see the printed diff.",
          })
      )
    );
  })
);

const program = Command.run(verifyCommand, { version: "0.0.0" });
runMcpbEntrypoint({ isMain: import.meta.main, program });
