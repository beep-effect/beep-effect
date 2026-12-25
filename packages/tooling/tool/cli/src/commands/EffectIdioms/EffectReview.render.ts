/**
 * What the second look prints: the reader's task, the page, the recent
 * changes and the change, and the outcome of one suggestion.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { recentChangesFor } from "./EffectChanges.extract.ts";
import { EffectOutcome } from "./EffectReview.model.ts";
import type { EffectChange } from "./EffectReview.extract.ts";
import type { EffectAdviceLine, EffectChangeSource } from "./EffectReview.model.ts";

/**
 * The page a review prints word for word, relative to the repository root.
 *
 * **Example** (Locate the page)
 *
 * ```ts import.meta.vitest name="Locate the page"
 * import { EFFECT_READER_PAGE } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_READER_PAGE // => ".claude/skills/effect-first-development/references/effect-reader.md"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_READER_PAGE = ".claude/skills/effect-first-development/references/effect-reader.md";

const MINIMUM_ADDED_LINES = 10;

const CHANGE_LIMIT = 100_000;

const EFFECT_IMPORT = /from "effect\/[\w/-]+"/g;

const TASK = `# Your task

Read the finished change at the end of this output and look for places where Effect does the job better. The page below says what to raise. Do nothing else: edit no file of the repository, stage nothing and commit nothing.

Try each suggestion before you hand it back. Write it with your file tool as JSON to .beep/suggestion.json, which is not tracked:

{
  "file": "packages/demo/src/Demo.ts",
  "edits": [
    { "oldText": "text that stands exactly once in the file", "newText": "its replacement" }
  ],
  "export": "effect/Array.partition",
  "basis": "changes",
  "reason": "One sentence."
}

Then pass it on standard input:

bun run beep effect-idioms try < .beep/suggestion.json

- \`edits\` all go into the one file. Add a second edit for a new import, or for an import that is no longer used.
- \`basis\` is \`changes\` when the list of recent changes led you to it, \`page\` when the page did, and \`knowledge\` otherwise.
- The command applies the edits to a copy, checks its types and the package laws, and prints the outcome with an id.
- \`kept\`: hand it back. \`dropped\`: the problems it prints are new, so correct the suggestion and try again, or let it go. \`not-tried\`: it prints the reason.

Hand back only the kept suggestions. Give each one's id, file and lines, the replacement as code, and the reason. If there are none, answer "Nothing to raise."
`;

const SOURCE_SENTENCE: Readonly<Record<EffectChangeSource, string>> = {
  staged: "This is what is staged.",
  "last-commit": "Nothing is staged, so this is what differs from the last commit.",
  since: "This is what was committed after the named commit.",
};

type References = { readonly page: string; readonly changes: string };

type ReviewText = { readonly text: string; readonly files: number; readonly addedLines: number };

const addedLinesOf = (files: EffectChange["files"]): number =>
  A.length(A.flatMap(files, (changed) => changed.addedCode));

const codeOf = (files: EffectChange["files"]): string =>
  A.join(
    A.flatMap(files, (changed) => [
      ...changed.addedCode,
      ...A.map(A.fromIterable(Str.matchAll(EFFECT_IMPORT)(changed.text)), ([specifier]) => specifier),
    ]),
    "\n"
  );

/**
 * Render a review: the task and answer format, the page word for word, the
 * recent changes of the Effect modules the change uses, then the change.
 *
 * **Details**
 *
 * A change under ten added code lines renders as one sentence and shows no
 * file. Files go in from the largest patch to the smallest while the change
 * stays within 100,000 characters, and every file left out is named.
 *
 * **Example** (Render a change that is too small)
 *
 * ```ts import.meta.vitest name="Render a change that is too small"
 * import { EffectChange, renderEffectReview } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const change = EffectChange.make({ source: "staged", files: [] })
 * renderEffectReview(change, { page: "", changes: "" }).files // => 0
 * ```
 *
 * @param change - The change to read.
 * @param references - The text of the page and of the list of recent changes.
 * @returns The text to print, with the number of files and added code lines it shows.
 * @category formatting
 * @since 0.0.0
 */
export const renderEffectReview: {
  (references: References): (change: EffectChange) => ReviewText;
  (change: EffectChange, references: References): ReviewText;
} = dual(2, (change: EffectChange, references: References): ReviewText => {
  const total = addedLinesOf(change.files);
  const sentence = SOURCE_SENTENCE[change.source];
  if (total < MINIMUM_ADDED_LINES) {
    return {
      text: `There is nothing to read: the change adds ${total} line(s) of TypeScript code, and a second look starts at ${MINIMUM_ADDED_LINES}. ${sentence}`,
      files: 0,
      addedLines: total,
    };
  }
  const [, sized] = A.mapAccum(change.files, 0, (size, changed) => {
    const next = size + Str.length(changed.patch);
    return next > CHANGE_LIMIT ? [size, { changed, fits: false }] : [next, { changed, fits: true }];
  });
  const [shown, tooLarge] = A.partition(sized, ({ changed, fits }) =>
    fits ? Result.succeed(changed) : Result.fail(changed)
  );
  const leftOut = A.map(
    tooLarge,
    ({ file }) => `Left out, because the change is over ${CHANGE_LIMIT} characters: ${file}`
  );
  const recent = recentChangesFor(references.changes, codeOf(change.files));
  return {
    text: A.join(
      [
        TASK,
        references.page,
        "# Recent changes in the Effect modules this change uses",
        "",
        Str.isEmpty(recent) ? "The list has none for these modules." : recent,
        "",
        "# The change",
        "",
        sentence,
        ...leftOut,
        "",
        ...A.map(shown, (changed) => changed.patch),
      ],
      "\n"
    ),
    files: A.length(shown),
    addedLines: addedLinesOf(shown),
  };
});

/**
 * Render what became of one suggestion, with its id.
 *
 * **Example** (Render a kept suggestion)
 *
 * ```ts import.meta.vitest name="Render a kept suggestion"
 * import { renderEffectOutcome } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * renderEffectOutcome({ id: "3f9a1c2e", outcome: { _tag: "kept" } }) // => "kept 3f9a1c2e"
 * ```
 *
 * @param line - The recorded suggestion.
 * @returns The outcome and id, then one line per new problem.
 * @category formatting
 * @since 0.0.0
 */
export const renderEffectOutcome = ({
  id,
  outcome,
}: Pick<typeof EffectAdviceLine.cases.suggestion.Type, "id" | "outcome">): string =>
  EffectOutcome.match(outcome, {
    kept: () => `kept ${id}`,
    dropped: ({ problems }) =>
      A.join(
        [`dropped ${id}`, ...A.map(problems, ({ line, rule, message }) => `  line ${line}: ${rule} ${message}`)],
        "\n"
      ),
    "not-tried": ({ reason }) => `not-tried ${id}: ${reason}`,
  });
