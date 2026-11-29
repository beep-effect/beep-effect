/**
 * `beep effect-idioms` command group: `index` regenerates or checks the
 * committed Effect module index, and `lookup` prints the slice of one need.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import { idiomIndexFlags, idiomIndexHandler } from "../IdiomIndex/IdiomIndex.command.ts";
import { EffectNeed } from "./EffectIdioms.model.ts";
import { EFFECT_MODULE_INDEX_DIRECTORY } from "./EffectIdioms.render.ts";
import {
  diffEffectModuleIndexFiles,
  generateEffectModuleIndexFiles,
  readEffectModuleIndexSlice,
  writeEffectModuleIndexFiles,
} from "./EffectIdioms.ts";

const effectIdiomsIndexCommand = Command.make(
  "index",
  idiomIndexFlags(EFFECT_MODULE_INDEX_DIRECTORY, "module index", "installed Effect packages"),
  idiomIndexHandler({
    command: "effect-idioms",
    directory: EFFECT_MODULE_INDEX_DIRECTORY,
    entryNoun: "modules",
    committedIndex: "module index",
    source: "installed Effect packages",
    generate: generateEffectModuleIndexFiles,
    diff: diffEffectModuleIndexFiles,
    write: writeEffectModuleIndexFiles,
  })
).pipe(
  Command.withDescription(
    "Summarise, regenerate (--write) or check (--check) the generated Effect module index under the effect-first skill"
  )
);

const effectIdiomsLookupCommand = Command.make(
  "lookup",
  {
    need: Argument.Literals("need", EffectNeed.literals).pipe(
      Argument.withDescription(`The need whose modules to print: ${A.join(EffectNeed.literals, ", ")}`)
    ),
  },
  Effect.fn("EffectIdioms.lookupCommand")(function* ({ need }) {
    const repoRoot = yield* findRepoRoot();
    const slice = yield* readEffectModuleIndexSlice(repoRoot, need);
    yield* Console.log(slice);
  })
).pipe(Command.withDescription("Print the Effect module index slice for one need"));

/**
 * `beep effect-idioms` command group.
 *
 * **Example** (Confirm the effect-idioms subcommands)
 *
 * ```ts import.meta.vitest name="Confirm the effect-idioms subcommands"
 * import { effectIdiomsCommand } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as A from "effect/Array"
 *
 * const names = A.flatMap(effectIdiomsCommand.subcommands, (group) => A.map(group.commands, (command) => command.name))
 * names // => ["index", "lookup"]
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const effectIdiomsCommand = Command.make("effect-idioms", {}, () =>
  printLines([
    "Effect module index commands:",
    "- bun run beep effect-idioms index [--write | --check]",
    `- bun run beep effect-idioms lookup <${A.join(EffectNeed.literals, "|")}>`,
  ])
).pipe(
  Command.withDescription("The generated index of installed Effect modules grouped by need (index, lookup)"),
  Command.withSubcommands([effectIdiomsIndexCommand, effectIdiomsLookupCommand])
);
