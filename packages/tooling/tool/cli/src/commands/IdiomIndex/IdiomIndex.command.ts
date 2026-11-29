/**
 * The `index [--write | --check]` subcommand shared by the generated idiom
 * indexes: its flags and its handler, which summarises, rewrites or checks one
 * committed index directory and prints the same report lines for every index.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithPrintedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import type { IdiomIndexDrift, IdiomIndexFile } from "./IdiomIndex.model.ts";

/**
 * What one generated idiom index gives the shared `index` handler.
 *
 * **Details**
 *
 * The text fields only fill the handler's fixed sentences: `command` names the
 * `beep` group (`effect-idioms`), `directory` the repo-relative index directory,
 * `entryNoun` what a summary line counts (`modules`), `committedIndex` the
 * index as the `--check` failure names it (`module index`) and `source` what it
 * is generated from (`installed Effect packages`).
 *
 * @typeParam E - The error of the generate, diff and write programs.
 * @typeParam R - The services those programs need.
 * @category models
 * @since 0.0.0
 */
export interface IdiomIndexCommandOptions<E, R> {
  readonly command: string;
  readonly committedIndex: string;
  readonly diff: (
    repoRoot: string,
    files: ReadonlyArray<IdiomIndexFile>
  ) => Effect.Effect<ReadonlyArray<IdiomIndexDrift>, E, R>;
  readonly directory: string;
  readonly entryNoun: string;
  readonly generate: (repoRoot: string) => Effect.Effect<ReadonlyArray<IdiomIndexFile>, E, R>;
  readonly source: string;
  readonly write: (
    repoRoot: string,
    files: ReadonlyArray<IdiomIndexFile>
  ) => Effect.Effect<ReadonlyArray<IdiomIndexDrift>, E, R>;
}

/**
 * The `--write` and `--check` flags of one generated idiom index's `index`
 * subcommand.
 *
 * **Details**
 *
 * Callers pass the result straight to `Command.make("index", ...)` so the
 * static command-surface scan sees the command name and both flag names.
 *
 * **Example** (Build the index flags of an index)
 *
 * ```ts import.meta.vitest name="Build the index flags of an index"
 * import { idiomIndexFlags } from "@beep/repo-cli/commands/IdiomIndex"
 *
 * const flags = idiomIndexFlags("docs/demo-index", "index", "installed effect")
 * Object.keys(flags) // => ["write", "check"]
 * ```
 *
 * @param directory - The repo-relative index directory `--write` regenerates.
 * @param committedIndex - The index as the `--check` description names it.
 * @param source - What the index is generated from.
 * @returns The `write` and `check` flag config.
 * @category cli-commands
 * @since 0.0.0
 */
export const idiomIndexFlags = (directory: string, committedIndex: string, source: string) => ({
  write: Flag.Boolean("write").pipe(Flag.withDefault(false), Flag.withDescription(`Regenerate ${directory}`)),
  check: Flag.Boolean("check").pipe(
    Flag.withDefault(false),
    Flag.withDescription(`Exit non-zero when the committed ${committedIndex} differs from the ${source}`)
  ),
});

/**
 * The handler of one generated idiom index's `index [--write | --check]`
 * subcommand.
 *
 * **Details**
 *
 * Without a flag it prints one `<file>: <n> <entryNoun>` line per generated
 * file other than `README.md`. `--write` rewrites the committed directory and
 * prints each repaired file, and `--check` prints each drifted file and exits
 * non-zero when the directory differs from the generated files. Passing both
 * flags exits non-zero before anything is generated.
 *
 * **Example** (Build the index subcommand of an index)
 *
 * ```ts import.meta.vitest name="Build the index subcommand of an index"
 * import { idiomIndexFlags, idiomIndexHandler } from "@beep/repo-cli/commands/IdiomIndex"
 * import * as Command from "effect/cli/Command"
 * import * as Effect from "effect/Effect"
 *
 * const command = Command.make(
 *   "index",
 *   idiomIndexFlags("docs/demo-index", "index", "installed effect"),
 *   idiomIndexHandler({
 *     command: "demo-idioms",
 *     directory: "docs/demo-index",
 *     entryNoun: "entries",
 *     committedIndex: "index",
 *     source: "installed effect",
 *     generate: () => Effect.succeed([]),
 *     diff: () => Effect.succeed([]),
 *     write: () => Effect.succeed([]),
 *   })
 * )
 * command.name // => "index"
 * ```
 *
 * @param options - The index's names and its generate, diff and write programs.
 * @returns The handler for `Command.make("index", idiomIndexFlags(...), ...)`.
 * @category cli-commands
 * @since 0.0.0
 */
export const idiomIndexHandler = <E, R>(options: IdiomIndexCommandOptions<E, R>) => {
  const driftLine = (drift: IdiomIndexDrift): string => `${drift.change}: ${options.directory}/${drift.file}`;
  const summaryLines = (files: ReadonlyArray<IdiomIndexFile>): ReadonlyArray<string> =>
    A.map(
      A.filter(files, (file) => file.file !== "README.md"),
      (file) => `${file.file}: ${file.entries} ${options.entryNoun}`
    );
  const writeLines = (repaired: ReadonlyArray<IdiomIndexDrift>): ReadonlyArray<string> =>
    A.match(repaired, {
      onEmpty: () => [`${options.command} index: already current.`],
      onNonEmpty: (drift) => [
        ...A.map(drift, driftLine),
        `${options.command} index: wrote ${A.length(drift)} file(s).`,
      ],
    });
  const checkIndex = Effect.fn("IdiomIndex.checkIndex")(function* (
    repoRoot: string,
    files: ReadonlyArray<IdiomIndexFile>
  ) {
    const drift = yield* options.diff(repoRoot, files);
    if (A.isReadonlyArrayNonEmpty(drift)) {
      yield* printLines(A.map(drift, driftLine));
      return yield* failWithPrintedExit(
        `beep ${options.command} index --check: the committed ${options.committedIndex} differs from the ${options.source}; run bun run beep ${options.command} index --write`
      );
    }
    return yield* printLines([`${options.command} index: current.`]);
  });
  return Effect.fn("IdiomIndex.indexCommand")(function* ({
    write,
    check,
  }: {
    readonly write: boolean;
    readonly check: boolean;
  }) {
    if (write && check) {
      return yield* failWithPrintedExit(`beep ${options.command} index: pass --write or --check, not both.`);
    }
    const repoRoot = yield* findRepoRoot();
    const files = yield* options.generate(repoRoot);
    if (write) {
      const repaired = yield* options.write(repoRoot, files);
      return yield* printLines(writeLines(repaired));
    }
    if (check) {
      return yield* checkIndex(repoRoot, files);
    }
    return yield* printLines(summaryLines(files));
  });
};
