/**
 * Render the Effect module index as one Markdown slice per need and a README
 * listing the slices and the excluded modules.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as SemVer from "effect/SemVer";
import * as Str from "effect/String";
import { IdiomIndexFile } from "../IdiomIndex/IdiomIndex.model.ts";
import { EFFECT_NEED_TITLES, EffectNeed } from "./EffectIdioms.model.ts";
import { EFFECT_MODULE_NEEDS } from "./EffectModuleNeeds.model.ts";
import type { EffectIdiomHint } from "./EffectIdiomHints.model.ts";
import type { EffectModuleEntry, EffectModuleExclusion, EffectModuleIndex } from "./EffectIdioms.model.ts";

/**
 * Directory, relative to the repository root, that holds the generated
 * module index.
 *
 * **Example** (Locate the module index)
 *
 * ```ts import.meta.vitest name="Locate the module index"
 * import { EFFECT_MODULE_INDEX_DIRECTORY } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_MODULE_INDEX_DIRECTORY // => ".claude/skills/effect-first-development/references/module-index"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_MODULE_INDEX_DIRECTORY = ".claude/skills/effect-first-development/references/module-index";

/**
 * Text a row shows when the module ships no summary sentence.
 *
 * **Example** (Read the summary fallback)
 *
 * ```ts import.meta.vitest name="Read the summary fallback"
 * import { NO_SUMMARY } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * NO_SUMMARY // => "(no summary shipped)"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const NO_SUMMARY = "(no summary shipped)";

/**
 * Escape a value for one Markdown table cell: pipes are backslashed and
 * line breaks become spaces.
 *
 * **Example** (Escape a table cell)
 *
 * ```ts import.meta.vitest name="Escape a table cell"
 * import { tableCell } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * tableCell("A | B\nC") // => "A \\| B C"
 * ```
 *
 * @param text - Free text that may hold pipes or line breaks.
 * @returns Text safe to place between two `|` separators.
 * @category formatting
 * @since 0.0.0
 */
export const tableCell: (text: string) => string = flow(Str.replaceAll("|", "\\|"), Str.replace(/\s*\n\s*/g, " "));

/**
 * The slice file a need renders into.
 *
 * **Example** (Name a slice file)
 *
 * ```ts import.meta.vitest name="Name a slice file"
 * import { needSliceFile } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * needSliceFile("mutable-state") // => "mutable-state.md"
 * ```
 *
 * @param need - The need whose slice file to name.
 * @returns The file name inside {@link EFFECT_MODULE_INDEX_DIRECTORY}.
 * @category formatting
 * @since 0.0.0
 */
export const needSliceFile = (need: EffectNeed): string => `${need}.md`;

const generatedNotice = (index: EffectModuleIndex): string =>
  `Generated from effect ${SemVer.format(index.effectVersion)} by \`bun run beep effect-idioms index --write\`. Do not edit by hand.`;

const moduleRow = (entry: EffectModuleEntry): string => {
  const summary = tableCell(O.getOrElse(entry.summary, () => NO_SUMMARY));
  const overlay = O.match(entry.overlay, { onNone: () => "", onSome: (name) => `\`${name}\`` });
  return `| \`${entry.specifier}\` | ${summary} | ${overlay} |`;
};

const sliceLines = (rows: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.match(rows, {
    onEmpty: () => ["No installed module answers this need."],
    onNonEmpty: (nonEmpty) => ["| Module | Summary | Repo home |", "| --- | --- | --- |", ...nonEmpty],
  });

const sliceFile = (index: EffectModuleIndex, need: EffectNeed): IdiomIndexFile => {
  const rows = A.map(
    A.filter(index.modules, (entry) => A.contains(entry.needs, need)),
    moduleRow
  );
  return IdiomIndexFile.make({
    file: needSliceFile(need),
    entries: A.length(rows),
    content: A.join(
      [`# Effect module index: ${EFFECT_NEED_TITLES[need]}`, "", generatedNotice(index), "", ...sliceLines(rows), ""],
      "\n"
    ),
  });
};

const exclusionRow = (excluded: EffectModuleExclusion): string =>
  `| \`${excluded.specifier}\` | ${tableCell(excluded.reason)} |`;

const exclusionLines = (index: EffectModuleIndex): ReadonlyArray<string> =>
  A.match(index.excluded, {
    onEmpty: () => ["No installed module is excluded."],
    onNonEmpty: (excluded) => ["| Module | Reason |", "| --- | --- |", ...A.map(excluded, exclusionRow)],
  });

const sliceRow = ([need, file]: readonly [EffectNeed, IdiomIndexFile]): string =>
  `| ${tableCell(EFFECT_NEED_TITLES[need])} | [${file.file}](${file.file}) | ${file.entries} |`;

const readmeFile = (index: EffectModuleIndex, slices: ReadonlyArray<IdiomIndexFile>): IdiomIndexFile =>
  IdiomIndexFile.make({
    file: "README.md",
    entries: 0,
    content: A.join(
      [
        "# Effect module index",
        "",
        generatedNotice(index),
        "",
        "Every public module of the installed `effect` package and every installed `@effect/*` catalog package, grouped by the need it answers, so finding the module for a need is one lookup: `bun run beep effect-idioms lookup resilience`. A module that answers several needs is listed in each of their slices.",
        "",
        "To regenerate after an Effect bump, run `bun run beep effect-idioms index --write` and commit the result. The needs of each module, the excluded modules and the repo homes come from the curated tables in `packages/tooling/tool/cli/src/commands/EffectIdioms/EffectModuleNeeds.model.ts`; the generator fails while an installed module is in neither the needs nor the exclusion table, or a table names a module that is not installed. `bun run beep effect-idioms index --check` fails when these files differ from what the installed packages would generate, and the repo-cli test `effect-idioms-index.test.ts` makes the same comparison.",
        "",
        `A summary is the first sentence of the module's leading documentation comment in its installed \`src\` file. An \`@effect/*\` package whose \`src/index.ts\` has no prose falls back to its \`package.json\` description; a module with neither shows ${NO_SUMMARY}. The Repo home column names the \`@beep/*\` workspace package the repo uses for that need instead of, or on top of, the Effect module.`,
        "",
        "| Need | Slice | Modules |",
        "| --- | --- | --- |",
        ...A.map(A.zip(EffectNeed.literals, slices), sliceRow),
        "",
        "## Excluded modules",
        "",
        ...exclusionLines(index),
        "",
      ],
      "\n"
    ),
  });

/**
 * Render the module index into one slice per need, in need order, then the
 * README, with no timestamps or paths.
 *
 * **Example** (Render an empty module index)
 *
 * ```ts import.meta.vitest name="Render an empty module index"
 * import { EffectModuleIndex, renderEffectModuleIndexFiles } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as A from "effect/Array"
 * import * as SemVer from "effect/SemVer"
 *
 * const effectVersion = SemVer.make({ major: 4, minor: 1, patch: 7 })
 * const files = renderEffectModuleIndexFiles(EffectModuleIndex.make({ effectVersion, modules: [], excluded: [] }))
 * A.length(files) // => 24
 * ```
 *
 * @param index - The classified module index.
 * @returns The twenty-three need slices, then `README.md`.
 * @category formatting
 * @since 0.0.0
 */
export const renderEffectModuleIndexFiles = (index: EffectModuleIndex): ReadonlyArray<IdiomIndexFile> => {
  const slices = A.map(EffectNeed.literals, (need) => sliceFile(index, need));
  return A.append(slices, readmeFile(index, slices));
};

/**
 * The most effect idiom hints one advisory message lists before it folds the
 * rest into an `and N more` line.
 *
 * **Example** (Read the limit)
 *
 * ```ts import.meta.vitest name="Read the effect idiom hint limit"
 * import { EFFECT_IDIOM_HINT_LIMIT } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_IDIOM_HINT_LIMIT // => 8
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_IDIOM_HINT_LIMIT = 8;

const effectHintLine = (hint: EffectIdiomHint): string =>
  `L${hint.line} ${hint.name}: ${hint.module} ships ${A.join(hint.exports, " · ")}`;

/**
 * Render effect idiom hints as one advisory message: a header, one line per
 * hint up to {@link EFFECT_IDIOM_HINT_LIMIT}, and the `effect-idioms lookup`
 * command for every need the hinted modules serve.
 *
 * **Example** (Render one hint)
 *
 * ```ts import.meta.vitest name="Render one effect idiom hint"
 * import { EffectIdiomHint, renderEffectIdiomHintMessage } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Str from "effect/String"
 *
 * const hint = EffectIdiomHint.make({
 *   line: 4,
 *   name: "escapeRegExp",
 *   tell: "escape-regexp",
 *   module: "effect/RegExp",
 *   exports: ["escape"],
 * })
 * Str.split(renderEffectIdiomHintMessage([hint]), "\n")[1] // => "L4 escapeRegExp: effect/RegExp ships escape"
 * ```
 *
 * @param hints - The hints new to this session, in line order.
 * @returns The advisory message.
 * @category formatting
 * @since 0.0.0
 */
export const renderEffectIdiomHintMessage = (hints: A.NonEmptyReadonlyArray<EffectIdiomHint>): string => {
  const shown = A.take(hints, EFFECT_IDIOM_HINT_LIMIT);
  const hidden = A.length(hints) - A.length(shown);
  const needs = A.dedupe(
    A.flatMap(hints, (hint) => O.getOrElse(O.fromUndefinedOr(EFFECT_MODULE_NEEDS[hint.module]), A.empty<EffectNeed>))
  );
  return A.join(
    [
      "[effect-idiom] Advisory: the installed effect package may already ship these. Skip any line that does not fit the domain.",
      ...A.map(shown, effectHintLine),
      ...(hidden > 0 ? [`and ${hidden} more`] : []),
      ...A.match(needs, {
        onEmpty: A.empty<string>,
        onNonEmpty: (named) => [
          `More by need: ${A.join(
            A.map(named, (need) => `bun run beep effect-idioms lookup ${need}`),
            " · "
          )}`,
        ],
      }),
    ],
    "\n"
  );
};
