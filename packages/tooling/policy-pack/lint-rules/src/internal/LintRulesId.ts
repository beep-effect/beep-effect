/**
 * Private identity for @beep/lint-rules.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $BeepId } from "@beep/identity/Root"

/**
 * Derives lint-rules identifiers without loading the package registry.
 *
 * **Example** (Identify DocsRuleId)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $LintRulesId } from "./LintRulesId.ts"
 *
 * const id = $LintRulesId.create("rules/docs")
 * strictEqual(id.make("DocsRuleId"), "@beep/lint-rules/rules/docs/DocsRuleId")
 * ```
 *
 * @category configuration
 */
export const $LintRulesId = /*#__PURE__*/ $BeepId.create("lint-rules")
