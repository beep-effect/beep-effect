/**
 * Reads the two files that say how far a goal is: `SPEC.md` with its status line and acceptance boxes, and the
 * step tables of `PLAN.md`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Yaml from "effect/encoding/Yaml";
import { pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { flattenNodes, markdownBlocks } from "../../internal/markdown/MarkdownNodes.ts";
import type { MarkdownNode } from "../../internal/markdown/MarkdownNodes.ts";

const $I = $RepoCliId.create("commands/Goals/GoalFile");

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const ACCEPTANCE = /^acceptance\b/i;
const STATUS_COLUMN = /^status$/i;
const SETTLED = /^(?:complete|done|dropped)(?=$|\s*[(,;:.])/i;
const STATUS_RULE = "SPEC.md must start with a `---` block that holds `status: active`, `done` or `dropped`";

/**
 * The goals that no pull request may change until the merged deadlines goal replaces them.
 *
 * **Example** (Name a held goal)
 *
 * ```ts import.meta.vitest name="Name a held goal"
 * import { HELD_GOALS } from "@beep/repo-cli/commands/Goals"
 *
 * HELD_GOALS.includes("law-docketing-reliability") // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const HELD_GOALS: ReadonlyArray<string> = ["law-docketing-patent-spine", "law-docketing-reliability"];

/**
 * **Example** (Read the three states)
 *
 * ```ts import.meta.vitest name="Read the three states"
 * import { GoalStatus } from "@beep/repo-cli/commands/Goals"
 *
 * GoalStatus.literals // => ["active", "done", "dropped"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GoalStatus = LiteralKit(["active", "done", "dropped"]).pipe(
  $I.annoteSchema("GoalStatus", { description: "The state of a goal, as the first lines of its SPEC.md give it." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type GoalStatus = typeof GoalStatus.Type;

const decodeHeader = S.decodeUnknownResult(S.Struct({ status: GoalStatus }));

/**
 * Reads the status line of a `SPEC.md`.
 *
 * **Example** (Read a finished goal)
 *
 * ```ts import.meta.vitest name="Read a finished goal"
 * import { goalStatusOf } from "@beep/repo-cli/commands/Goals"
 * import * as Result from "effect/Result"
 *
 * goalStatusOf("---\nstatus: done\n---\n# A goal") // => Result.succeed("done")
 * Result.isFailure(goalStatusOf("# A goal")) // => true
 * ```
 *
 * @param spec - The text of the goal's `SPEC.md`.
 * @returns The status, or the rule that the file breaks.
 * @category utilities
 * @since 0.0.0
 */
export const goalStatusOf = (spec: string): Result.Result<GoalStatus, string> =>
  pipe(
    Str.match(FRONT_MATTER)(spec),
    O.flatMap((match) => A.get(match, 1)),
    Result.fromOption(() => STATUS_RULE),
    Result.flatMap(Yaml.parse),
    Result.flatMap(decodeHeader),
    Result.mapBoth({ onFailure: () => STATUS_RULE, onSuccess: ({ status }) => status })
  );

const textOf = (node: MarkdownNode): string =>
  Str.trim(
    A.join(
      A.map(flattenNodes([node]), (part) => ("value" in part ? part.value : "")),
      ""
    )
  );

const lineOf = (node: MarkdownNode): number => Number(node.position?.start.line);

const isSection = (node: MarkdownNode): boolean => node.type === "heading" && node.depth <= 2;

const openBoxes = (spec: string): ReadonlyArray<string> => {
  const blocks = markdownBlocks(spec);
  return O.match(
    A.findFirstIndex(blocks, (node) => isSection(node) && ACCEPTANCE.test(textOf(node))),
    {
      onNone: () => ["SPEC.md has no Acceptance section"],
      onSome: (start) => {
        const boxes = pipe(
          flattenNodes(A.takeWhile(A.drop(blocks, start + 1), (node) => !isSection(node))),
          A.filter((node) => node.type === "listItem" && P.isBoolean(node.checked))
        );
        if (A.isReadonlyArrayEmpty(boxes)) return ["SPEC.md has no checkbox under Acceptance"];
        return pipe(
          A.filter(boxes, (node) => node.type === "listItem" && node.checked === false),
          A.map((node) => `SPEC.md:${lineOf(node)} an acceptance box is not ticked`)
        );
      },
    }
  );
};

const stepTables = (plan: string) =>
  A.flatMap(flattenNodes(markdownBlocks(plan)), (table) => {
    if (table.type !== "table") return [];
    const rows = A.map(table.children, (row) => ({ line: lineOf(row), cells: A.map(row.children, textOf) }));
    const header = A.flatMap(A.take(rows, 1), ({ cells }) => cells);
    return A.map(O.toArray(A.findFirstIndex(header, (cell) => STATUS_COLUMN.test(cell))), (column) =>
      A.map(A.drop(rows, 1), ({ cells, line }) => ({
        line,
        step: cells[0],
        status: A.join(A.take(A.drop(cells, column), 1), ""),
      }))
    );
  });

const openSteps = (plan: string): ReadonlyArray<string> => {
  const steps = A.flatten(stepTables(plan));
  if (A.isReadonlyArrayEmpty(steps)) return ["PLAN.md has no step in a table with a Status column"];
  return pipe(
    A.filter(steps, ({ status }) => !SETTLED.test(status)),
    A.map(({ line, status, step }) => `PLAN.md:${line} step "${step}" is ${status || "without a status"}`)
  );
};

/**
 * Lists what the files of a goal still leave open.
 *
 * **Details**
 *
 * The status must be `done` or `dropped`. A goal that is not dropped also needs at least one box under the Acceptance
 * heading of `SPEC.md`, all of them ticked, and a step table in `PLAN.md` with `complete`, `done` or `dropped` in each
 * Status cell. A note may follow that word after a bracket or a punctuation mark.
 *
 * **Example** (Find an open step)
 *
 * ```ts import.meta.vitest name="Find an open step"
 * import { goalFilesLeft } from "@beep/repo-cli/commands/Goals"
 * import * as O from "effect/Option"
 *
 * const spec = "---\nstatus: done\n---\n\n## Acceptance\n\n- [x] It works"
 * const plan = "| Step | Status |\n| --- | --- |\n| Ship | pending |"
 *
 * goalFilesLeft({ spec, plan: O.some(plan) }) // => ['PLAN.md:3 step "Ship" is pending']
 * ```
 *
 * @param files - The text of the goal's `SPEC.md`, and of its `PLAN.md` if it has one.
 * @returns One line for each thing left, none when the files are finished.
 * @category utilities
 * @since 0.0.0
 */
export const goalFilesLeft = (files: {
  readonly spec: string;
  readonly plan: O.Option<string>;
}): ReadonlyArray<string> => {
  const { plan, spec } = files;
  const open = () => [
    ...openBoxes(spec),
    ...O.match(plan, { onNone: () => ["PLAN.md is missing"], onSome: openSteps }),
  ];
  return Result.match(goalStatusOf(spec), {
    onFailure: (message) => [message, ...open()],
    onSuccess: Match.type<GoalStatus>().pipe(
      Match.when("active", () => ["SPEC.md says `status: active`", ...open()]),
      Match.when("done", open),
      Match.when("dropped", () => []),
      Match.exhaustive
    ),
  });
};
