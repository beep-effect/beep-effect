/**
 * The checks that the check `Gate` judges.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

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
  "Heavy / Docgen",
  "Codegen Drift",
  "Repo Sanity",
  "Commitlint",
  "SAST",
  "Heavy / Doctest",
  "JSDoc Ratchet",
];
