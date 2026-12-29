/**
 * The checks that the check `Gate` judges.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as Str from "effect/String";

/**
 * The name of the check that judges the checks in {@link BEHIND_GATE}.
 *
 * **Example** (Read the name)
 *
 * ```ts
 * import { GATE_CHECK } from "@beep/repo-cli/commands/Pr/internal/BehindGate"
 *
 * console.log(GATE_CHECK) // "Gate"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const GATE_CHECK = "Gate";

/**
 * The names of the checks behind `Gate`.
 *
 * **Details**
 *
 * `Gate` is red on every draft, so a command that makes a draft ready reads
 * these checks one by one, also when the ruleset requires only `Gate`.
 *
 * **Example** (Ask whether Gate judges a check)
 *
 * ```ts
 * import { BEHIND_GATE } from "@beep/repo-cli/commands/Pr/internal/BehindGate"
 *
 * console.log(BEHIND_GATE.includes("Lint")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const BEHIND_GATE: ReadonlyArray<string> = [
  "Lint",
  "Heavy / Check",
  "Test Unit",
  "Heavy / Test Integration",
  "Codegen Drift",
  "Repo Sanity",
  "Commitlint",
  "SAST",
  "Heavy / Doctest",
  "Heavy / Lint Policy",
  "Heavy / Build",
  "Heavy / Coverage Regression",
  "Property Laws",
  "Fallow Advisory Envelopes",
  "Docs Policy",
];

/**
 * Add the checks behind `Gate` to the names a ruleset requires.
 *
 * **Details**
 *
 * One red `Gate` does not tell which check failed. A reader that needs each
 * check by name uses this list. Without `Gate` the names stay as they are.
 *
 * **Example** (List every check a merge needs)
 *
 * ```ts
 * import { withChecksBehindGate } from "@beep/repo-cli/commands/Pr/internal/BehindGate"
 *
 * console.log(withChecksBehindGate(["Gate", "Security"], []).includes("Lint")) // true
 * console.log(withChecksBehindGate(["Security"], [])) // ["Security"]
 * ```
 *
 * @param contexts - The names the ruleset requires.
 * @param reported - Check names on the head, including individual matrix shards.
 * @returns The same names, followed by the checks behind `Gate` when it is one of them.
 * @category utilities
 * @since 0.0.0
 */
export const withChecksBehindGate: {
  (contexts: ReadonlyArray<string>, reported: ReadonlyArray<string>): ReadonlyArray<string>;
  (reported: ReadonlyArray<string>): (contexts: ReadonlyArray<string>) => ReadonlyArray<string>;
} = dual(
  2,
  (contexts: ReadonlyArray<string>, reported: ReadonlyArray<string>): ReadonlyArray<string> =>
    A.contains(contexts, GATE_CHECK)
      ? A.dedupe([
          ...contexts,
          ...BEHIND_GATE,
          ...A.filter(reported, (name) =>
            A.some(["Lint (", "Property Laws (", "Test Unit (", "Test Integration ("], (prefix) =>
              Str.startsWith(prefix)(name)
            )
          ),
        ])
      : contexts
);
