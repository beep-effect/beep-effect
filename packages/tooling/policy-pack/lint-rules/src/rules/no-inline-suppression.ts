import * as A from "effect/Array"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"

import { toRepoPath } from "./utils.ts"

const inherited: Readonly<Record<string, ReadonlyArray<string>>> = {
  "apps/oip-web/src/app/layout.tsx": ["react/no-danger dangerouslySetInnerHTML={{ __html: oipThemeToggleScript }}"],
  "apps/oip-web/src/app/page.tsx": [
    "react/no-danger dangerouslySetInnerHTML={{ __html: safeJsonScript(makeJsonLdGraph(content)) }}"
  ],
  "apps/oip-web/test/oip-web.test.tsx": [
    "typescript/no-deprecated addListener: vi.fn(),",
    "typescript/no-deprecated removeListener: vi.fn()"
  ],
  "apps/oip-web/test/setup.dom.ts": [
    "typescript/no-deprecated addListener: () => {},",
    "typescript/no-deprecated removeListener: () => {},"
  ],
  "packages/foundation/capability/chalk/src/internal/ChalkRuntime.ts": [
    "no-restricted-globals const builderMetaMap = new WeakMap<ChalkFunction, BuilderMeta>()",
    "no-restricted-globals const sharedLevelCellByBuilder = new WeakMap<ChalkFunction, MutableRef.MutableRef<ColorSupportLevelType>>()"
  ],
  "packages/foundation/capability/observability/src/server/DevTools.ts": [
    "no-restricted-globals attributes: new Map(attributes),",
    "no-restricted-globals attributes: new Map(span.attributes),"
  ],
  "packages/foundation/capability/observability/test/fixtures/browser/optional-node.d.ts": [
    "typescript/no-explicit-any type UntypedNodeValue = any;"
  ],
  "packages/foundation/modeling/text/src/VerifiedTextAnchor.ts": [
    "no-restricted-globals const verifiedSourceTextSnapshots = new WeakMap<object, VerifiedSourceTextSnapshot>()",
    "no-restricted-globals const verifiedTextAnchorSnapshots = new WeakMap<object, VerifiedTextAnchorSnapshot>()"
  ],
  "packages/foundation/ui-system/ui/src/components/dialog.tsx": [
    "no-restricted-properties const DialogWithParts = Object.assign(Dialog, {"
  ],
  "packages/tooling/test-kit/test-runner/src/internal/VitestInstrumentation.ts": [
    "no-restricted-globals const testExecutions = new WeakMap<TestContext, TestExecutionState>()",
    "no-restricted-globals const instrumentedSuites = new WeakSet<object>()"
  ],
  "packages/tooling/test-kit/test-runner/src/internal/VitestRuntime.ts": [
    "no-restricted-properties const target = Object.assign(callable, methods)"
  ],
  "packages/tooling/tool/cli/src/commands/Quality/FallowQuality.command.ts": [
    "no-restricted-properties const envelopeGeneratedAtMillis = Date.parse(envelope.generatedAt)"
  ]
}

const silences = /^\s*(?:[*/]+\s*)?(?:(?:oxlint|eslint)-disable\b|@ts-(?:ignore|nocheck)\b)/mu
const singleRule = /^ oxlint-disable-next-line (\S+) -- \S/u
const inheritedKey = (type: string, value: string, nextLine: string | undefined) => {
  const rule = type === "Line" ? singleRule.exec(value)?.[1] : undefined
  return rule === undefined ? undefined : `${rule} ${Str.trim(nextLine ?? "")}`
}

/**
 * Refuse inline lint and TypeScript suppressions while preserving negative type tests.
 *
 * **Example** (Locate the suppression rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["no-inline-suppression"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Fix lint and TypeScript violations at their source." } },
  create(context) {
    const path = toRepoPath(context.filename, context.cwd)
    const { sourceCode } = context
    return {
      Program() {
        let remaining = R.get(inherited, path).pipe(O.getOrElse((): ReadonlyArray<string> => []))
        const comments = sourceCode.getAllComments()
        // hazard: A first-line disable-line can cover offset zero, while a blanket disable can cover later lines.
        const firstLineDisable = A.findLast(
          comments,
          (comment) =>
            /^\s*(?:oxlint|eslint)-disable-line\b/u.test(comment.value) &&
            sourceCode.getLocFromIndex(comment.start).line === 1
        )
        const start = sourceCode.getLocFromIndex(
          O.match(firstLineDisable, {
            onNone: () => 0,
            onSome: (comment) => comment.end
          })
        )
        const coverageComment =
          /^\s*\*?\s*(?:(?:istanbul|[cv]8|node:coverage)\s+ignore\s+(?:file|if|else|next(?![^\S\r\n]+\d+\b))|node:coverage\s+disable)\b/u
        const coverageRange = /(?:istanbul|[cv]8|node:coverage)[^\S\r\n]+ignore[^\S\r\n]+(?:start|next[^\S\r\n]+\d+)\b/u
        // hazard: The coverage provider reads range markers from raw source lines, including string literals.
        if (coverageRange.test(sourceCode.text)) {
          A.forEach(sourceCode.lines, (text, index) => {
            if (!coverageRange.test(text)) return
            context.report({
              loc: { start, end: start },
              message: `Remove the coverage range on line ${index + 1}. Even quoted markers can hide executable lines.`
            })
          })
        }
        for (const comment of comments) {
          if (!silences.test(comment.value) && !coverageComment.test(comment.value)) continue
          const line = sourceCode.getLocFromIndex(comment.start).line
          const key = inheritedKey(comment.type, comment.value, sourceCode.lines[line])
          if (key !== undefined && A.contains(remaining, key)) {
            remaining = A.filter(remaining, (item) => item !== key)
            continue
          }
          context.report({
            loc: { start, end: start },
            message: `Remove the suppression on line ${line}. Fix the finding or test a narrow exception in the rule.`
          })
        }
      }
    }
  }
})
