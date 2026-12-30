import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { Git } from "@beep/git/Git"
import { DependencyGraph, WorkspacePackage } from "@beep/repo-workspaces"

import { PrError } from "../Pr.errors.ts"

const pinned = S.is(S.String.check(S.isPattern(/^[0-9a-f]{40}$/u)))
const member = S.String.check(S.isPattern(/^[\w@-]+(?:\/[\w@-]+)*(?:\/\*)?$/u))
const decodeRoot = S.decodeEffect(S.fromJsonString(S.Struct({ workspaces: S.NonEmptyArray(member) })))
const { dependencies, devDependencies, optionalDependencies, peerDependencies } = WorkspacePackage.fields
const decodeMember = S.decodeEffect(
  S.fromJsonString(
    S.Struct({
      name: S.NonEmptyString,
      dependencies,
      devDependencies,
      optionalDependencies,
      peerDependencies
    })
  )
)

const readManifest = Effect.fn("Pr.readManifest")(function* (root: string, base: string, file: string) {
  const git = yield* Git
  const contents = yield* git.show(root, base, file)
  if (O.isNone(contents)) return yield* PrError.make({ message: `Missing ${file} at ${base}.` })
  return contents.value
})

const expand = Effect.fn("Pr.expand")(function* (pattern: string, paths: ReadonlyArray<string>) {
  if (!Str.endsWith(pattern, "/*")) return [pattern]
  const prefix = Str.slice(pattern, 0, -1)
  const matches = A.dedupe(
    A.getSomes(
      A.map(paths, (file) => {
        if (!Str.startsWith(file, prefix)) return O.none()
        return O.map(Str.indexOf(file, "/", prefix.length), (end) => Str.slice(file, 0, end))
      })
    )
  )
  if (A.isReadonlyArrayEmpty(matches)) return yield* PrError.make({ message: `No workspace matches ${pattern}.` })
  return matches
})

/**
 * Read model dependencies from the pinned base even when local manifests differ.
 *
 * **Details**
 *
 * Accept explicit directories and single-level workspace globs. Unsupported patterns
 * and missing manifests fail the query so callers cannot infer independence.
 *
 * **Example** (Require an immutable revision)
 *
 * ```ts
 * import { modelGraph } from "@beep/repo-cli/commands/Pr/internal/ModelGraph"
 * import * as Effect from "effect/Effect"
 *
 * const graph = modelGraph("/repo", "main")
 * console.log(Effect.isEffect(graph)) // true
 * ```
 *
 * @category queries
 */
export const modelGraph = Effect.fn("Pr.modelGraph")(function* (root: string, base: string) {
  if (!pinned(base)) return yield* PrError.make({ message: "Model dependencies require a full base commit ID." })
  const git = yield* Git
  const commit = yield* git.revParse(root, base, { peel: "commit" })
  if (commit !== base)
    return yield* PrError.make({ message: "Resolve the tag object to a commit ID before building the model graph." })
  const entries = yield* git.lsTree(root, base, { fullTree: true })
  const files = A.map(
    A.filter(entries, (entry) => entry.mode === "100644" || entry.mode === "100755"),
    (entry) => entry.path
  )
  const paths = A.map(entries, (entry) => entry.path)
  if (!A.contains(files, "package.json") || A.contains(paths, "pnpm-workspace.yaml")) {
    return yield* PrError.make({ message: "Expected a regular root package.json as the only workspace source." })
  }
  const manifest = yield* readManifest(root, base, "package.json").pipe(Effect.flatMap(decodeRoot))
  const candidates = A.map(entries, (entry) =>
    entry.mode === "160000" || entry.mode === "120000" ? `${entry.path}/` : entry.path
  )
  const groups = yield* Effect.forEach(manifest.workspaces, (pattern) => expand(pattern, candidates), {
    concurrency: 1
  })
  const packages = yield* Effect.forEach(
    A.dedupe(A.flatten(groups)),
    Effect.fnUntraced(function* (relativePath) {
      const file = `${relativePath}/package.json`
      if (!A.contains(files, file))
        return yield* PrError.make({ message: `Missing regular workspace manifest ${file}.` })
      const data = yield* readManifest(root, base, file).pipe(Effect.flatMap(decodeMember))
      return WorkspacePackage.make({
        ...data,
        relativePath,
        workspaceRoot: root,
        path: `${root}/${relativePath}`,
        packageJsonPath: `${root}/${file}`
      })
    }),
    { concurrency: 4 }
  )
  return DependencyGraph.make({ packages })
})
