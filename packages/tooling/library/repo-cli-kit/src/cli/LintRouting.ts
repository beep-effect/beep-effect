/**
 * Dependency-free lint subcommand routing data shared by the CLI entrypoint and
 * the Quality schema domain.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Keep a list of subcommand names as a literal tuple.
 *
 * @param values - The subcommand names.
 * @returns The same names, typed as a readonly literal tuple.
 */
const subcommands = <const T extends ReadonlyArray<string>>(...values: T): T => values;

/**
 * Lint subcommand names routed through the shared policy domain.
 *
 * **Example** (Recognize a policy subcommand)
 *
 * ```ts
 * import { LINT_POLICY_SUBCOMMANDS } from "@beep/repo-cli-kit/cli/LintRouting"
 *
 * console.log(LINT_POLICY_SUBCOMMANDS.includes("judge-rubric")) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
const LINT_POLICY_SUBCOMMANDS = subcommands(
  "coverage-owners",
  "identity-registry",
  "judge-rubric",
  "package-scripts",
  "package-test-typecheck",
  "policy",
  "policy-fingerprint",
  "reflection-artifacts",
  "roadmap-refs",
  "schema-topology",
  "tsconfig-overlay"
);

export { LINT_POLICY_SUBCOMMANDS };
