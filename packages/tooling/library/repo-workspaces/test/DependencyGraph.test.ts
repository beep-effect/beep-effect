import { assert, describe, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"

import { CyclicDependencyError, DependencyGraph, PackageNotFoundError, WorkspacePackage } from "@beep/repo-workspaces"

const pkg = (
  name: string,
  deps: Record<string, string> = {},
  kind: "dependencies" | "devDependencies" = "dependencies"
) =>
  WorkspacePackage.make({
    name,
    version: "1.0.0",
    path: `/repo/packages/${name}`,
    packageJsonPath: `/repo/packages/${name}/package.json`,
    relativePath: `packages/${name}`,
    workspaceRoot: "/repo",
    [kind]: deps
  })

const aOnBOnCWithDIsolated = DependencyGraph.make({
  packages: [pkg("a", { b: "1.0.0" }), pkg("b", { c: "1.0.0" }), pkg("c"), pkg("d")]
})

describe("DependencyGraph", () => {
  it.effect("retains immutable adjacency and deterministic ordering with unsorted vertices", () =>
    Effect.gen(function* () {
      const packages = [pkg("d"), pkg("b", { c: "1.0.0" }), pkg("a", { b: "1.0.0" }), pkg("c")]
      const graph = DependencyGraph.make({ packages })
      const adjacency = graph.adjacency
      const dependencies = O.getOrThrow(HashMap.get(adjacency, "a"))
      assert.isTrue(HashMap.isHashMap(adjacency))
      assert.isTrue(HashSet.isHashSet(dependencies))
      assert.strictEqual(graph.adjacency, adjacency)
      assert.isTrue(HashSet.has(HashSet.add(dependencies, "d"), "d"))
      assert.isFalse(HashSet.has(dependencies, "d"))
      assert.isTrue(HashMap.has(HashMap.set(adjacency, "extra", HashSet.empty<string>()), "extra"))
      assert.isFalse(HashMap.has(graph.adjacency, "extra"))
      assert.deepStrictEqual(graph.names, ["a", "b", "c", "d"])
      const levels1 = yield* graph.levels()
      assert.deepStrictEqual(levels1, [["c", "d"], ["b"], ["a"]])
      const sort2 = yield* graph.sort()
      assert.deepStrictEqual(sort2, ["c", "d", "b", "a"])
      const sortSubset3 = yield* graph.sortSubset(["a", "d"])
      assert.deepStrictEqual(sortSubset3, ["c", "d", "b", "a"])
      assert.strictEqual(graph.toMermaid(), aOnBOnCWithDIsolated.toMermaid())
    })
  )

  it("only draws edges BETWEEN workspace packages, never to external deps", () => {
    const graph = DependencyGraph.make({
      packages: [pkg("a", { b: "1.0.0", react: "^19.0.0" }), pkg("b")]
    })
    assert.deepStrictEqual([...O.getOrElse(HashMap.get(graph.adjacency, "a"), HashSet.empty<string>)], ["b"])
  })

  it("draws edges from devDependencies too", () => {
    const graph = DependencyGraph.make({
      packages: [pkg("a", { b: "1.0.0" }, "devDependencies"), pkg("b")]
    })
    assert.deepStrictEqual([...O.getOrElse(HashMap.get(graph.adjacency, "a"), HashSet.empty<string>)], ["b"])
  })

  it("drops a self-edge", () => {
    const graph = DependencyGraph.make({ packages: [pkg("a", { a: "1.0.0" })] })
    assert.deepStrictEqual([...O.getOrElse(HashMap.get(graph.adjacency, "a"), HashSet.empty<string>)], [])
    assert.isFalse(graph.hasCycle)
  })

  it("names lists every package sorted", () => {
    assert.deepStrictEqual(aOnBOnCWithDIsolated.names, ["a", "b", "c", "d"])
  })

  it("hasCycle is false for an acyclic graph", () => {
    assert.isFalse(aOnBOnCWithDIsolated.hasCycle)
  })

  it("hasCycle is true for a two-node cycle", () => {
    const graph = DependencyGraph.make({ packages: [pkg("a", { b: "1.0.0" }), pkg("b", { a: "1.0.0" })] })
    assert.isTrue(graph.hasCycle)
  })

  it("hasCycle is true for a three-node cycle reached through a DAG prefix", () => {
    const graph = DependencyGraph.make({
      packages: [
        pkg("root", { a: "1.0.0" }),
        pkg("a", { b: "1.0.0" }),
        pkg("b", { c: "1.0.0" }),
        pkg("c", { a: "1.0.0" })
      ]
    })
    assert.isTrue(
      graph.hasCycle,
      "root is acyclic and visited first: inspecting only the first component, or not clearing the on-stack set, misses this"
    )
  })

  it("hasCycle is false for a diamond — a re-visited node is not a cycle", () => {
    const graph = DependencyGraph.make({
      packages: [pkg("a", { b: "1.0.0", c: "1.0.0" }), pkg("b", { d: "1.0.0" }), pkg("c", { d: "1.0.0" }), pkg("d")]
    })
    assert.isFalse(
      graph.hasCycle,
      "d is reachable from b and c; treating already-visited as on-stack reports a false cycle"
    )
  })

  const coverageHeadroomTimeoutMs = 30_000
  it(
    "cycle detection does not overflow on a long chain",
    () => {
      const twentyThousandLinkChain = Array.from({ length: 20_000 }, (_, i) =>
        i === 19_999 ? pkg(`p${i}`) : pkg(`p${i}`, { [`p${i + 1}`]: "1.0.0" })
      )
      assert.isFalse(
        DependencyGraph.make({ packages: twentyThousandLinkChain }).hasCycle,
        "a recursive DFS throws RangeError on 20,000 links, an unhandled defect that fails at once; the timeout is v8-coverage headroom past the 5s default"
      )
    },
    coverageHeadroomTimeoutMs
  )

  it.effect("levels groups packages into parallel build tiers, leaves first", () =>
    Effect.gen(function* () {
      const levels = yield* aOnBOnCWithDIsolated.levels()
      assert.deepStrictEqual(levels, [["c", "d"], ["b"], ["a"]])
    })
  )

  it.effect("sort flattens the levels into one deterministic order", () =>
    Effect.gen(function* () {
      const sort4 = yield* aOnBOnCWithDIsolated.sort()
      assert.deepStrictEqual(sort4, ["c", "d", "b", "a"])
    })
  )

  it.effect("sort fails typed on a cycle, naming the cycle members", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [pkg("a", { b: "1.0.0" }), pkg("b", { a: "1.0.0" }), pkg("free")]
      })
      const error = yield* Effect.flip(graph.sort())
      assert.instanceOf(error, CyclicDependencyError)
      assert.deepStrictEqual(error.cycle, ["a", "b"])
    })
  )

  it.effect("the cycle payload excludes packages merely DOWNSTREAM of the cycle", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [pkg("a", { b: "1.0.0" }), pkg("b", { a: "1.0.0" }), pkg("c", { a: "1.0.0" })]
      })
      const error = yield* Effect.flip(graph.levels())
      assert.instanceOf(error, CyclicDependencyError)
      assert.deepStrictEqual(
        error.cycle,
        ["a", "b"],
        "Kahn's stalled set is a, b, c, but c only waits behind the cycle and is not a member"
      )
    })
  )

  it.effect("two independent cycles yield the sorted union of both", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [
          pkg("a", { b: "1.0.0" }),
          pkg("b", { a: "1.0.0" }),
          pkg("c", { d: "1.0.0" }),
          pkg("d", { c: "1.0.0" })
        ]
      })
      const error = yield* Effect.flip(graph.sort())
      assert.instanceOf(error, CyclicDependencyError)
      assert.deepStrictEqual(error.cycle, ["a", "b", "c", "d"])
    })
  )

  it.effect("dependenciesOf returns the direct workspace dependencies", () =>
    Effect.gen(function* () {
      const dependenciesOf5 = yield* aOnBOnCWithDIsolated.dependenciesOf("a")
      assert.deepStrictEqual(dependenciesOf5, ["b"])
      const dependenciesOf6 = yield* aOnBOnCWithDIsolated.dependenciesOf("c")
      assert.deepStrictEqual(dependenciesOf6, [])
    })
  )

  it.effect("dependentsOf returns the direct reverse edges", () =>
    Effect.gen(function* () {
      const dependentsOf7 = yield* aOnBOnCWithDIsolated.dependentsOf("b")
      assert.deepStrictEqual(dependentsOf7, ["a"])
      const dependentsOf8 = yield* aOnBOnCWithDIsolated.dependentsOf("a")
      assert.deepStrictEqual(dependentsOf8, [])
    })
  )

  it.effect("dependenciesOf fails typed on an unknown package", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(aOnBOnCWithDIsolated.dependenciesOf("nope"))
      assert.instanceOf(error, PackageNotFoundError)
      assert.deepStrictEqual(error.available, ["a", "b", "c", "d"])
    })
  )

  it.effect("explains direct and indirect Review consumers without reversing edges", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [
          pkg("practice", { "review-host": "workspace:*" }),
          pkg("review-host", { "review-domain": "workspace:*" }),
          pkg("review-domain"),
          pkg("oip-web")
        ]
      })
      const self = yield* graph.dependencyPath("review-domain", "review-domain")
      const direct = yield* graph.dependencyPath("review-host", "review-domain")
      const indirect = yield* graph.dependencyPath("practice", "review-domain")
      const independent = yield* graph.dependencyPath("oip-web", "review-domain")
      const reverse = yield* graph.dependencyPath("review-domain", "practice")
      assert.deepStrictEqual(self, O.some(["review-domain"]))
      assert.deepStrictEqual(direct, O.some(["review-host", "review-domain"]))
      assert.deepStrictEqual(indirect, O.some(["practice", "review-host", "review-domain"]))
      assert.deepStrictEqual(independent, O.none())
      assert.deepStrictEqual(reverse, O.none())
    })
  )

  it.effect("prefers the shortest dependency path through a cycle and a development edge", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [pkg("a", { b: "*", c: "*" }, "devDependencies"), pkg("b", { a: "*", c: "*" }), pkg("c")]
      })
      const route = yield* graph.dependencyPath("a", "c")
      assert.deepStrictEqual(route, O.some(["a", "c"]))
    })
  )

  it.effect("fails for either unknown endpoint instead of reporting independence", () =>
    Effect.gen(function* () {
      const source = yield* Effect.flip(aOnBOnCWithDIsolated.dependencyPath("missing", "a"))
      const target = yield* Effect.flip(aOnBOnCWithDIsolated.dependencyPath("a", "gone"))
      assert.instanceOf(source, PackageNotFoundError)
      assert.strictEqual(source.packageName, "missing")
      assert.strictEqual(target.packageName, "gone")
      assert.deepStrictEqual(target.available, ["a", "b", "c", "d"])
    })
  )

  it.effect("affectedBy walks the reverse edges TRANSITIVELY", () =>
    Effect.gen(function* () {
      const affectedBy9 = yield* aOnBOnCWithDIsolated.affectedBy(["c"])
      assert.deepStrictEqual(
        affectedBy9,
        ["a", "b", "c"],
        "c is at the far end of a→b→c; a one-hop walk returns only b and c"
      )
    })
  )

  it.effect("affectedBy includes the seeds themselves and dedupes", () =>
    Effect.gen(function* () {
      const affectedBy10 = yield* aOnBOnCWithDIsolated.affectedBy(["b", "c"])
      assert.deepStrictEqual(affectedBy10, ["a", "b", "c"])
    })
  )

  it.effect("affectedBy on an isolated package returns just it", () =>
    Effect.gen(function* () {
      const affectedBy11 = yield* aOnBOnCWithDIsolated.affectedBy(["d"])
      assert.deepStrictEqual(affectedBy11, ["d"])
    })
  )

  it.effect("sortSubset pulls in transitive dependencies, not just the named packages", () =>
    Effect.gen(function* () {
      const sortSubset12 = yield* aOnBOnCWithDIsolated.sortSubset(["a"])
      assert.deepStrictEqual(sortSubset12, ["c", "b", "a"])
    })
  )

  it.effect("sortSubset excludes packages outside the closure", () =>
    Effect.gen(function* () {
      const order = yield* aOnBOnCWithDIsolated.sortSubset(["b"])
      assert.deepStrictEqual(order, ["c", "b"])
      assert.notInclude(order, "d")
    })
  )

  it.effect("sortSubset fails typed on an unknown name", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(aOnBOnCWithDIsolated.sortSubset(["nope"]))
      assert.instanceOf(error, PackageNotFoundError)
    })
  )

  it.effect("sortSubset's cycle payload also excludes downstream packages", () =>
    Effect.gen(function* () {
      const graph = DependencyGraph.make({
        packages: [pkg("a", { b: "1.0.0" }), pkg("b", { a: "1.0.0" }), pkg("c", { a: "1.0.0" })]
      })
      const error = yield* Effect.flip(graph.sortSubset(["c"]))
      assert.instanceOf(error, CyclicDependencyError)
      assert.deepStrictEqual(error.cycle, ["a", "b"], "the subset closure of c is a, b, c, but the cycle is only a↔b")
    })
  )

  it("toMermaid renders scoped package names inside quoted labels, deterministically", () => {
    const graph = DependencyGraph.make({
      packages: [pkg("@scope/a", { "@scope/c": "1.0.0", "@scope/b": "1.0.0" }), pkg("@scope/b"), pkg("@scope/c")]
    })
    assert.strictEqual(
      graph.toMermaid(),
      A.join(["flowchart TD", '  0["@scope/a"]', '  1["@scope/b"]', '  2["@scope/c"]', "  0 --> 1", "  0 --> 2"], "\n"),
      "edges sort despite out-of-order declaration, and @ and / survive as label text because node IDs are indexes"
    )
  })

  it("make accepts a ReadonlyArray of packages without a spread copy", () => {
    const packages: ReadonlyArray<WorkspacePackage> = [pkg("a", { b: "1.0.0" }), pkg("b")] as const
    const graph = DependencyGraph.make({ packages })
    assert.deepStrictEqual(
      graph.names,
      ["a", "b"],
      "the type-level half is the test: narrowing Schema.Array's constructor input to a mutable Array stops this compiling"
    )
    assert.deepStrictEqual([...O.getOrElse(HashMap.get(graph.adjacency, "a"), HashSet.empty<string>)], ["b"])
  })
})
