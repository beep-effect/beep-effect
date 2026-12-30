/**
 * Dependency-free lint subcommand routing data shared by the CLI entrypoint and
 * the Quality schema domain.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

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
const LINT_POLICY_SUBCOMMANDS = [
  "coverage-owners",
  "identity-registry",
  "judge-rubric",
  "package-scripts",
  "package-test-typecheck",
  "policy",
  "schema-topology",
  "tsconfig-overlay"
] as const

export { LINT_POLICY_SUBCOMMANDS }
