/**
 * `beep effect-idioms` command group: `index` regenerates or checks the
 * committed Effect module index, `lookup` prints the slice of one need,
 * `review`, `try` and `answer` are the second look at a finished change, and
 * `changes` writes or checks the list of recent Effect changes it prints.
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
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import { idiomIndexFlags, idiomIndexHandler } from "../IdiomIndex/IdiomIndex.command.ts";
import { EFFECT_CHANGES_FILE, effectChangesProblems, renderEffectChanges } from "./EffectChanges.extract.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { EffectNeed } from "./EffectIdioms.model.ts";
import { EFFECT_MODULE_INDEX_DIRECTORY } from "./EffectIdioms.render.ts";
import {
  diffEffectModuleIndexFiles,
  generateEffectModuleIndexFiles,
  readEffectModuleIndexSlice,
  writeEffectModuleIndexFiles,
} from "./EffectIdioms.ts";
import { EffectAnswer, EffectSuggestionJson } from "./EffectReview.model.ts";
import { renderEffectOutcome } from "./EffectReview.render.ts";
import { EffectReview } from "./EffectReview.service.ts";

const effectModuleIndexOptions = {
  command: "effect-idioms",
  directory: EFFECT_MODULE_INDEX_DIRECTORY,
  entryNoun: "modules",
  committedIndex: "module index",
  source: "installed Effect packages",
  generate: generateEffectModuleIndexFiles,
  diff: diffEffectModuleIndexFiles,
  write: writeEffectModuleIndexFiles,
};

const effectIdiomsIndexCommand = Command.make(
  "index",
  idiomIndexFlags(effectModuleIndexOptions),
  idiomIndexHandler(effectModuleIndexOptions)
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

const printFailure =
  (name: string) =>
  <Value, Services>(effect: Effect.Effect<Value, EffectIdiomsError, Services>) =>
    Effect.catchTag(effect, "EffectIdiomsError", (error) =>
      failWithPrintedExit(`beep effect-idioms ${name}: ${error.message}`)
    );

const effectIdiomsReviewCommand = Command.make(
  "review",
  {
    since: Flag.String("since").pipe(
      Flag.optional,
      Flag.withDescription("Read what was committed after this commit instead of what is staged")
    ),
  },
  Effect.fn("EffectIdioms.reviewCommand")(function* ({ since }) {
    const repoRoot = yield* findRepoRoot();
    const service = yield* EffectReview;
    const text = yield* service.review(repoRoot, since).pipe(printFailure("review"));
    yield* Console.log(text);
  })
).pipe(
  Command.withDescription("Print the task, the page, the recent Effect changes and the change for one fresh reader"),
  Command.provide(EffectReview.layer)
);

const effectIdiomsTryCommand = Command.make(
  "try",
  {},
  Effect.fn("EffectIdioms.tryCommand")(function* () {
    const repoRoot = yield* findRepoRoot();
    const service = yield* EffectReview;
    const stdio = yield* Stdio.Stdio;
    const line = yield* stdio.stdin.pipe(
      Stream.decodeText(),
      Stream.mkString,
      Effect.flatMap(EffectSuggestionJson.decode),
      EffectIdiomsError.mapError("standard input is not one suggestion"),
      Effect.flatMap((suggestion) => service.tryOut(repoRoot, suggestion)),
      printFailure("try")
    );
    yield* Console.log(renderEffectOutcome(line));
  })
).pipe(
  Command.withDescription("Try one suggestion, read as JSON from standard input, on a copy of its file"),
  Command.provide(EffectReview.layer)
);

const effectIdiomsAnswerCommand = Command.make(
  "answer",
  {
    id: Argument.String("id").pipe(Argument.withDescription("The id `effect-idioms try` printed")),
    answer: Argument.Literals("answer", EffectAnswer.literals).pipe(
      Argument.withDescription("Whether the author followed the suggestion or left it")
    ),
  },
  Effect.fn("EffectIdioms.answerCommand")(function* ({ id, answer }) {
    const repoRoot = yield* findRepoRoot();
    const service = yield* EffectReview;
    yield* service.answer(repoRoot, id, answer).pipe(printFailure("answer"));
    yield* Console.log(`${answer} ${id}`);
  })
).pipe(Command.withDescription("Record what the author did with a suggestion"), Command.provide(EffectReview.layer));

const effectIdiomsChangesCommand = Command.make(
  "changes",
  {
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription(`Regenerate ${EFFECT_CHANGES_FILE}; needs --from`)
    ),
    from: Flag.String("from").pipe(
      Flag.optional,
      Flag.withDescription("Directory of the unpacked earlier effect package")
    ),
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Exit non-zero when the list does not fit the installed effect")
    ),
  },
  Effect.fn("EffectIdioms.changesCommand")(function* ({ write, from, check }) {
    if (write === check || write !== O.isSome(from)) {
      return yield* failWithPrintedExit(
        "beep effect-idioms changes: pass --write --from <unpacked earlier effect package>, or --check."
      );
    }
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const repoRoot = yield* findRepoRoot();
    const file = path.join(repoRoot, EFFECT_CHANGES_FILE);
    if (O.isSome(from)) {
      const written = yield* renderEffectChanges(repoRoot, path.resolve(from.value)).pipe(printFailure("changes"));
      yield* fs.writeFileString(file, written);
      return yield* Console.log(`effect-idioms changes: wrote ${EFFECT_CHANGES_FILE}.`);
    }
    const list = yield* fs.readFileString(file);
    const problems = yield* effectChangesProblems(repoRoot, list).pipe(printFailure("changes"));
    if (A.isReadonlyArrayNonEmpty(problems)) {
      yield* printLines(problems);
      return yield* failWithPrintedExit(
        `beep effect-idioms changes --check: ${EFFECT_CHANGES_FILE} does not fit the installed effect; run bun run beep effect-idioms changes --write --from <unpacked earlier effect package>`
      );
    }
    return yield* Console.log("effect-idioms changes: current.");
  })
).pipe(Command.withDescription("Write (--write --from) or check (--check) the list of recent Effect changes"));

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
 * names // => ["index", "lookup", "review", "try", "answer", "changes"]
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
    "Second look at a finished change:",
    "- bun run beep effect-idioms review [--since <commit>]",
    "- bun run beep effect-idioms try < suggestion.json",
    `- bun run beep effect-idioms answer <id> <${A.join(EffectAnswer.literals, "|")}>`,
    "- bun run beep effect-idioms changes <--write --from <unpacked earlier effect package> | --check>",
  ])
).pipe(
  Command.withDescription(
    "The generated index of installed Effect modules grouped by need, and a second look at a finished change (index, lookup, review, try, answer, changes)"
  ),
  Command.withSubcommands([
    effectIdiomsIndexCommand,
    effectIdiomsLookupCommand,
    effectIdiomsReviewCommand,
    effectIdiomsTryCommand,
    effectIdiomsAnswerCommand,
    effectIdiomsChangesCommand,
  ])
);
