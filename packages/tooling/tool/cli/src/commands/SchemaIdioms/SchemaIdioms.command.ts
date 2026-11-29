/**
 * `beep schema-idioms` command group: `index` regenerates or checks the
 * committed effect/Schema index, `lookup` prints one slice of it, and `hint`
 * prints the advisory name-tell hints of a file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import { idiomIndexFlags, idiomIndexHandler } from "../IdiomIndex/IdiomIndex.command.ts";
import { isSchemaIdiomHintPath } from "./SchemaIdiomHints.ts";
import { SchemaIdiomsLookupTopic } from "./SchemaIdioms.model.ts";
import { SCHEMA_INDEX_DIRECTORY } from "./SchemaIdioms.render.ts";
import {
  diffSchemaIndexFiles,
  generateSchemaIndexFiles,
  hintSchemaIdiomsFile,
  readSchemaIndexSlice,
  writeSchemaIndexFiles,
} from "./SchemaIdioms.ts";

const schemaIdiomsIndexCommand = Command.make(
  "index",
  idiomIndexFlags(SCHEMA_INDEX_DIRECTORY, "index", "installed effect"),
  idiomIndexHandler({
    command: "schema-idioms",
    directory: SCHEMA_INDEX_DIRECTORY,
    entryNoun: "entries",
    committedIndex: "index",
    source: "installed effect",
    generate: generateSchemaIndexFiles,
    diff: diffSchemaIndexFiles,
    write: writeSchemaIndexFiles,
  })
).pipe(
  Command.withDescription(
    "Summarise, regenerate (--write) or check (--check) the generated effect/Schema index under the schema-first skill"
  )
);

const schemaIdiomsLookupCommand = Command.make(
  "lookup",
  {
    topic: Argument.Literals("topic", SchemaIdiomsLookupTopic.literals).pipe(
      Argument.withDescription("Wire type (string, number, bigint, date, other) or collections, constructors, getters")
    ),
  },
  Effect.fn("SchemaIdioms.lookupCommand")(function* ({ topic }) {
    const repoRoot = yield* findRepoRoot();
    const slice = yield* readSchemaIndexSlice(repoRoot, topic);
    yield* Console.log(slice);
  })
).pipe(Command.withDescription("Print the effect/Schema index slice for a wire type or role"));

const schemaIdiomsHintCommand = Command.make(
  "hint",
  {
    file: Argument.String("file").pipe(
      Argument.withDescription("TypeScript source file to read; test, generated and .d.ts files are not scanned")
    ),
  },
  Effect.fn("SchemaIdioms.hintCommand")(function* ({ file }) {
    if (!isSchemaIdiomHintPath(file)) {
      return yield* Console.log("[schema-idiom] Not scanned: test, generated, declaration or non-TypeScript path.");
    }
    const message = yield* hintSchemaIdiomsFile(file);
    yield* Console.log(O.getOrElse(message, () => "[schema-idiom] No hints."));
  })
).pipe(
  Command.withDescription(
    "Print advisory hints for schema fields whose name reads as a richer value; hints never fail the command"
  )
);

/**
 * `beep schema-idioms` command group.
 *
 * **Example** (Confirm the subcommands)
 *
 * ```ts import.meta.vitest name="Confirm the subcommands"
 * import { schemaIdiomsCommand } from "@beep/repo-cli/commands/SchemaIdioms"
 * import * as A from "effect/Array"
 *
 * const names = A.flatMap(schemaIdiomsCommand.subcommands, (group) => A.map(group.commands, (command) => command.name))
 * names // => ["index", "lookup", "hint"]
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const schemaIdiomsCommand = Command.make("schema-idioms", {}, () =>
  printLines([
    "effect/Schema idiom commands:",
    "- bun run beep schema-idioms index [--write | --check]",
    "- bun run beep schema-idioms lookup <string|number|bigint|date|other|collections|constructors|getters>",
    "- bun run beep schema-idioms hint <file>",
  ])
).pipe(
  Command.withDescription("The generated effect/Schema index and advisory schema field hints (index, lookup, hint)"),
  Command.withSubcommands([schemaIdiomsIndexCommand, schemaIdiomsLookupCommand, schemaIdiomsHintCommand])
);
