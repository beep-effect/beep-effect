/**
 * Schemas of the second look at finished Effect code: one suggestion, what
 * became of it on a copy, and the three kinds of record line.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as S from "effect/Schema";
import { PrProvenanceHarness } from "../../internal/state/WorkstationState.ts";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectReview.model");

const EffectEdit = S.Struct({ oldText: S.NonEmptyString, newText: S.String }).pipe(
  $I.annoteSchema("EffectEdit", {
    description: "One replacement in a file: text that stands there exactly once, and the text to put in its place.",
  })
);

const EffectSuggestionBasis = LiteralKit(["changes", "page", "knowledge"]).pipe(
  $I.annoteSchema("EffectSuggestionBasis", {
    description: "What led to a suggestion: the list of recent changes, the page, or the reader's own knowledge.",
  })
);

const suggestionFields = {
  file: S.NonEmptyString,
  edits: S.NonEmptyArray(EffectEdit),
  export: S.NonEmptyString,
  basis: EffectSuggestionBasis,
  reason: S.NonEmptyString,
};

/**
 * **Example** (Describe a suggestion)
 *
 * ```ts import.meta.vitest name="Describe a suggestion"
 * import { EffectSuggestion } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const suggestion = EffectSuggestion.make({
 *   file: "packages/demo/src/Demo.ts",
 *   edits: [{ oldText: "xs.length === 0", newText: "A.isReadonlyArrayEmpty(xs)" }],
 *   export: "effect/Array.isReadonlyArrayEmpty",
 *   basis: "knowledge",
 *   reason: "The guard also narrows the type.",
 * })
 * suggestion.edits.length // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectSuggestion extends S.Opaque<EffectSuggestion, { readonly brand: unique symbol }>()(
  S.Struct(suggestionFields).pipe(
    $I.annoteSchema("EffectSuggestion", {
      description:
        "One place where an Effect export does the job better: the file, the edits that apply it, the export, what led to it and one sentence of reason.",
    })
  )
) {}

/**
 * JSON-string codec of the suggestion `effect-idioms try` reads.
 *
 * **Example** (Refuse input that is not a suggestion)
 *
 * ```ts import.meta.vitest name="Refuse input that is not a suggestion"
 * import { EffectSuggestionJson } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 *
 * O.isNone(EffectSuggestionJson.decodeOption("{}")) // => true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const EffectSuggestionJson = JsonStringCodec(EffectSuggestion);

/**
 * **Example** (Describe a problem)
 *
 * ```ts import.meta.vitest name="Describe a problem"
 * import { EffectProblem } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EffectProblem.make({ rule: "TS2304", line: 3, message: "Cannot find name 'S'." }).rule // => "TS2304"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectProblem extends S.Opaque<EffectProblem, { readonly brand: unique symbol }>()(
  S.Struct({ rule: S.NonEmptyString, line: S.Int, message: S.String }).pipe(
    $I.annoteSchema("EffectProblem", {
      description: "One finding of the type check or of a package law: its rule, its line and its message.",
    })
  )
) {}

/**
 * **Example** (Drop a suggestion)
 *
 * ```ts import.meta.vitest name="Drop a suggestion"
 * import { EffectOutcome } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const outcome = EffectOutcome.cases.dropped.make({
 *   problems: [{ rule: "TS2304", line: 3, message: "Cannot find name 'S'." }],
 * })
 * outcome.problems.length // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EffectOutcome = S.TaggedUnion({
  kept: {},
  dropped: { problems: S.NonEmptyArray(EffectProblem) },
  "not-tried": { reason: S.NonEmptyString },
}).pipe(
  $I.annoteSchema("EffectOutcome", {
    description:
      "What became of a suggestion on a copy of its file: kept, dropped with the problems the unchanged file does not have, or not tried with the reason.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EffectOutcome = typeof EffectOutcome.Type;

/**
 * **Example** (List the sources of a change)
 *
 * ```ts import.meta.vitest name="List the sources of a change"
 * import { EffectChangeSource } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EffectChangeSource.literals // => ["staged", "last-commit", "since"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EffectChangeSource = LiteralKit(["staged", "last-commit", "since"]).pipe(
  $I.annoteSchema("EffectChangeSource", {
    description:
      "Which change a review reads: what is staged, what differs from the last commit, or what was committed since a named commit.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EffectChangeSource = typeof EffectChangeSource.Type;

/**
 * **Example** (List what an author can answer)
 *
 * ```ts import.meta.vitest name="List what an author can answer"
 * import { EffectAnswer } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EffectAnswer.literals // => ["followed", "left"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EffectAnswer = LiteralKit(["followed", "left"]).pipe(
  $I.annoteSchema("EffectAnswer", { description: "What the author did with a suggestion: followed it or left it." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EffectAnswer = typeof EffectAnswer.Type;

/**
 * **Details**
 *
 * A line holds no prompt, message, session id, home path or user name. The
 * path inside the repository and the old and new text are kept on purpose.
 *
 * **Example** (Record an answer)
 *
 * ```ts import.meta.vitest name="Record an answer"
 * import { EffectAdviceLine } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as DateTime from "effect/DateTime"
 *
 * const line = EffectAdviceLine.cases.answer.make({ id: "3f9a1c2e", at: DateTime.makeUnsafe(0), answer: "left" })
 * line._tag // => "answer"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const EffectAdviceLine = S.TaggedUnion({
  run: {
    at: S.DateTimeUtcFromString,
    harness: PrProvenanceHarness,
    source: EffectChangeSource,
    files: S.Natural,
    addedLines: S.Natural,
  },
  suggestion: { id: S.NonEmptyString, at: S.DateTimeUtcFromString, ...suggestionFields, outcome: EffectOutcome },
  answer: { id: S.NonEmptyString, at: S.DateTimeUtcFromString, answer: EffectAnswer },
}).pipe(
  $I.annoteSchema("EffectAdviceLine", {
    description:
      "One line of the append-only advice record: a review run, a suggestion with its outcome, or the author's answer to one.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type EffectAdviceLine = typeof EffectAdviceLine.Type;

/**
 * JSON-string codec of one record line.
 *
 * **Example** (Skip a corrupt line)
 *
 * ```ts import.meta.vitest name="Skip a corrupt line"
 * import { EffectAdviceLineJson } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as O from "effect/Option"
 *
 * O.isNone(EffectAdviceLineJson.decodeOption("not json")) // => true
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const EffectAdviceLineJson = JsonStringCodec(EffectAdviceLine);
