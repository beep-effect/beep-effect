import * as O from "effect/Option"

import type { ESTree } from "@oxlint/plugins"
import { defineRule } from "@oxlint/plugins"

import { getPropertyName, toRepoPath } from "./utils.ts"

const sliceSource = /(?:^|\/)packages\/[^/]+\/(?:contract|domain|host|web|local)\/src\/.+\.[cm]?tsx?$/u
const modelTest = /(?:^|\/)packages\/[^/]+\/domain\/test\/.+\.[cm]?tsx?$/u
const roleModule = /(?:^|\/)([^/]+)\.(command|event)(?:\.[cm]?[jt]sx?)?$/u

const restrictedName = (command: boolean, name: string, test: boolean) =>
  command ? name === "Command" || (test && name === "decide") : name === "Event" || (test && name === "evolve")

/**
 * Keeps the model name visible when importing Command or Event. Domain tests
 * also qualify decide and evolve so each assertion identifies its subject.
 *
 * **Example** (Find the import rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["model-role-imports"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: { type: "problem", docs: { description: "Import Alchemy commands and events as namespaces" } },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    const test = modelTest.test(file)
    if (/\.d\.[cm]?ts$/u.test(file)) return {}
    if (!test && (!sliceSource.test(file) || /\.(?:test|spec)\.[cm]?tsx?$/u.test(file))) return {}
    const checkImport = (statement: ESTree.ImportDeclaration) => {
      const source = statement.source.value
      const match = roleModule.exec(source)
      if (match === null) return
      const [, stem, kind] = match
      for (const node of statement.specifiers) {
        if (node.type !== "ImportSpecifier") continue
        const name = getPropertyName(node.imported)
        if (O.isSome(name) && restrictedName(kind === "command", name.value, test))
          context.report({
            node,
            message: `Use import * as ${stem} from "${source}" and write ${stem}.${name.value}.`
          })
      }
    }
    return {
      Program(program) {
        for (const statement of program.body) {
          if (statement.type === "ImportDeclaration") checkImport(statement)
        }
      }
    }
  }
})
