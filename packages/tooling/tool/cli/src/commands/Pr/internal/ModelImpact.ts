import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Str from "effect/String"

import type { DependencyGraph } from "@beep/repo-workspaces"

const incompleteEdge = (graph: DependencyGraph) => {
  const names = graph.names
  return A.findFirst(graph.packages, (pkg) =>
    A.some(
      R.toEntries(pkg.allDependencies),
      ([name, range]) => Str.startsWith(range, "workspace:") && !A.contains(names, name)
    )
  )
}

const workspaceOwner = (graph: DependencyGraph, file: string) => {
  if (Str.endsWith(file, "/package.json") || A.contains(Str.split(file, "/"), "..")) return O.none()
  const owners = A.filter(graph.packages, (pkg) => !pkg.isRootWorkspace && Str.startsWith(file, `${pkg.relativePath}/`))
  return owners.length === 1 ? A.head(owners) : O.none()
}

const uncertainScope = (graph: DependencyGraph, files: ReadonlyArray<string>) => {
  if (A.isReadonlyArrayEmpty(files)) return O.some("No changed paths supplied")
  if (A.dedupe(graph.names).length !== graph.packages.length) return O.some("Duplicate workspace names")
  const incomplete = incompleteEdge(graph)
  if (O.isSome(incomplete)) return O.some(`Incomplete workspace dependencies in ${incomplete.value.name}`)
  return O.none<string>()
}

const impactPath = Effect.fn("Pr.impactPath")(function* (
  graph: DependencyGraph,
  roots: A.NonEmptyReadonlyArray<string>,
  owner: string
) {
  for (const root of roots) {
    const consumer = yield* graph.dependencyPath(owner, root)
    if (O.isSome(consumer)) return O.some(A.join(consumer.value, " -> "))
    const input = yield* graph.dependencyPath(root, owner)
    if (O.isSome(input)) return O.some(A.join(input.value, " -> "))
  }
  return O.none<string>()
})

/**
 * Explain the first change that prevents ruling out a nightly violation.
 *
 * **Details**
 *
 * Supply the trusted base graph, the affected domain and hosts, and both sides
 * of renames. An unknown owner or changed manifest makes scope uncertain.
 * An unknown model fails the query. Only a complete independent change set
 * returns None.
 *
 * **Example** (Refuse an empty change set)
 *
 * ```ts
 * import { modelImpact } from "@beep/repo-cli/commands/Pr/internal/ModelImpact"
 * import { DependencyGraph } from "@beep/repo-workspaces"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const graph = DependencyGraph.make({ packages: [] })
 * const result = Effect.runSync(modelImpact(graph, ["review"], []))
 * console.log(O.isSome(result)) // true
 * ```
 *
 * @category queries
 */
export const modelImpact = Effect.fn("Pr.modelImpact")(function* (
  graph: DependencyGraph,
  roots: A.NonEmptyReadonlyArray<string>,
  files: ReadonlyArray<string>
) {
  const uncertainty = uncertainScope(graph, files)
  if (O.isSome(uncertainty)) return uncertainty
  for (const file of files) {
    const owner = workspaceOwner(graph, file)
    if (O.isNone(owner)) return O.some(`Uncertain model impact: ${file}`)
    const path = yield* impactPath(graph, roots, owner.value.name)
    if (O.isSome(path)) return O.some(`${file}: ${path.value}`)
  }
  return O.none<string>()
})
