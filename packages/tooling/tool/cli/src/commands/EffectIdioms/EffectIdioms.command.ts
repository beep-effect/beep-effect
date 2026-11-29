/**
 * `beep effect-idioms` command group: `index` regenerates or checks the
 * committed Effect module index, and `lookup` prints the slice of one need.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithPrintedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { EffectNeed } from "./EffectIdioms.model.ts";
import { EFFECT_MODULE_INDEX_DIRECTORY } from "./EffectIdioms.render.ts";
import {
  diffEffectModuleIndexFiles,
  generateEffectModuleIndexFiles,
  readEffectModuleIndexSlice,
  writeEffectModuleIndexFiles,
} from "./EffectIdioms.ts";
import type { IdiomIndexDrift, IdiomIndexFile } from "../IdiomIndex/IdiomIndex.model.ts";

const driftLine = (drift: IdiomIndexDrift): string => `${drift.change}: ${EFFECT_MODULE_INDEX_DIRECTORY}/${drift.file}`;

const summaryLines = (files: ReadonlyArray<IdiomIndexFile>): ReadonlyArray<string> =>
  A.map(
    A.filter(files, (file) => file.file !== "README.md"),
    (file) => `${file.file}: ${file.entries} modules`
  );

const writeLines = (repaired: ReadonlyArray<IdiomIndexDrift>): ReadonlyArray<string> =>
  A.match(repaired, {
    onEmpty: () => ["effect-idioms index: already current."],
    onNonEmpty: (drift) => [...A.map(drift, driftLine), `effect-idioms index: wrote ${A.length(drift)} file(s).`],
  });

const checkIndex = Effect.fn("EffectIdioms.checkIndex")(function* (
  repoRoot: string,
  files: ReadonlyArray<IdiomIndexFile>
) {
  const drift = yield* diffEffectModuleIndexFiles(repoRoot, files);
  if (A.isReadonlyArrayNonEmpty(drift)) {
    yield* printLines(A.map(drift, driftLine));
    return yield* failWithPrintedExit(
      "beep effect-idioms index --check: the committed module index differs from the installed Effect packages; run bun run beep effect-idioms index --write"
    );
  }
  return yield* printLines(["effect-idioms index: current."]);
});

const effectIdiomsIndexCommand = Command.make(
  "index",
  {
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription(`Regenerate ${EFFECT_MODULE_INDEX_DIRECTORY}`)
    ),
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Exit non-zero when the committed module index differs from the installed Effect packages")
    ),
  },
  Effect.fn("EffectIdioms.indexCommand")(function* ({ write, check }) {
    if (write && check) {
      return yield* failWithPrintedExit("beep effect-idioms index: pass --write or --check, not both.");
    }
    const repoRoot = yield* findRepoRoot();
    const files = yield* generateEffectModuleIndexFiles(repoRoot);
    if (write) {
      const repaired = yield* writeEffectModuleIndexFiles(repoRoot, files);
      return yield* printLines(writeLines(repaired));
    }
    if (check) {
      return yield* checkIndex(repoRoot, files);
    }
    return yield* printLines(summaryLines(files));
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
