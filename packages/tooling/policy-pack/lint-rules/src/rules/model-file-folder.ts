import * as A from "effect/Array"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"

import { toRepoPath } from "./utils.ts"

const folders: Readonly<Record<string, string>> = {
  command: "commands",
  event: "events",
  id: "values",
  value: "values"
}

/**
 * Keep model files in their kind's folder even when a module declares only one.
 *
 * **Example** (Find the model layout rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["model-file-folder"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: { description: "Group domain and contract commands, events, values and identifiers by file kind" }
  },
  create(context) {
    const file = toRepoPath(context.filename, context.cwd)
    if (!/(?:^|\/)packages\/[^/]+\/(?:domain|contract)\/src\//u.test(file)) return {}
    const parts = Str.split(file, "/")
    const base = A.lastNonEmpty(parts)
    const segments = Str.split(base, ".")
    if (segments.length < 3 || !/^(?:[cm]?ts|tsx)$/u.test(A.lastNonEmpty(segments))) return {}
    const folder = O.flatMap(A.get(segments, segments.length - 2), (kind) => R.get(folders, kind))
    if (O.isNone(folder) || O.contains(A.get(parts, parts.length - 2), folder.value)) return {}
    const destination = `${folder.value}/${base}`
    return {
      Program(node) {
        context.report({ node, message: `Move ${base} to ${destination} in its module.` })
      }
    }
  }
})
