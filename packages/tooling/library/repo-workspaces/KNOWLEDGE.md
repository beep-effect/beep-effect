# repo-workspaces: design notes

Adapted from the upstream `@effected/workspaces` knowledge files `okf/modules/workspaces.md`,
`okf/interfaces/workspaces-discovery.md` and `okf/interfaces/workspaces-graph.md` at commit
`af7566a9da2eff169cb74955efcc5ede1e5de9f8` (MIT, see [LICENSE](./LICENSE)). Only the parts about
modules in this package are here. The differences from upstream are in
[README.md](./README.md#differences-from-upstream).

# Discovery

Discovery answers where the workspace is and what is in it. The services live in
`WorkspaceRoot` and `WorkspaceDiscovery`, each with its layer in the same module. The
located-member model is `WorkspacePackage`.

## The packages: enumerator

`internal/enumerate.ts` compiles the `packages:` list once, with no options
surface to diverge on, and enumerates the workspace. Literal
entries fast-path to an exact manifest existence check. Wildcards read from
the compiled enumeration prefix: a single-level read when the pattern cannot
cross segments, and a bounded iterative descent from that prefix when it
can, testing each visited directory's root-relative POSIX path against the
pattern. Excludes drop candidates after positive matching, and a directory
counts as a workspace package only if it holds a manifest.

The descent is a worklist, not a recursion, so it cannot overflow the stack.
It is bounded three ways: an integer-guarded depth cap (so `NaN` and
fractional caps fail as a defect rather than silently enumerating nothing),
a visited-directory budget, and unconditional pruning of `node_modules` and
`.git`. A wildcard whose prefix names a nonexistent directory fails typed.
This exists to fix a real degradation: a trailing globstar could silently
collapse to a single-level wildcard, leaving a nested package undiscovered
with no diagnostic.

### The traversal

`internal/traverse.ts` owns the worklist, the dequeue discipline (a head
index, never `Array.shift()`, since `shift()` re-indexes the array on every
dequeue and makes draining a near-budget worklist quadratic), the depth
rule, the visit budget, and the prune list. The depth cap bounds
what is enumerated, not merely what is descended into. At a bound the
enumerator fails typed.

## WorkspacePackage

A `Schema.Class` carrying a located workspace member.
It keeps a tolerant manifest projection rather than embedding
`@beep/package-json`'s strict `Package` model, because that model
requires a valid name and a parseable semver version: one member with a
non-semver version would otherwise fail discovery for the whole repository.
The as-read manifest record is captured at discovery, so a consumer needing
a field outside the typed slice reads it without a second file read or a
strict decode that can fail on odd manifests.

`version` is optional, carried exactly as the manifest has it. A private
monorepo root without a `version` field is the ordinary pnpm shape, and pnpm
itself accepts a version-less private member anywhere in the tree. Absence
stays absence (no `"0.0.0"` placeholder, no present-but-`undefined` key) and a
string rides through verbatim. A `version` that is present but not a string,
or present but empty, is `invalidShape`, because an empty string was never a
legitimate pnpm shape. A root-only exemption was rejected because the class
type cannot narrow per member.

`workspaceRoot` is a required carried field, not a derived getter.
Discovery resolved the root before enumerating, so dropping it would be pure
information loss that consumers repair by counting `relativePath` segments and
re-ascending. The asymmetry with `manifestRecord`, which defaults to `{}`, is
deliberate: `{}` is an honest "no record", but there is no honest default root,
and a placeholder would hand back a wrong absolute path that a consumer then
resolves configuration against.

## Root finding

Root finding runs over `@beep/walker`'s upward ascent, inheriting
per-probe error absorption. Markers are checked in priority order: the pnpm
workspace file, then a manifest with a `workspaces` field.

The ascent is bounded on request: `find(cwd, { stopAt, maxDepth })` passes
both straight through to `Walker.ascend`. `stopAt` is inclusive (the ceiling
itself is probed) and is resolved to an absolute path before the walk, because
the walker compares it to each ancestor by string equality and an unresolved
ceiling would never match, silently degrading to the unbounded ascent the
option exists to prevent. An unmarked ceiling fails typed with `stopAt` recorded
on `WorkspaceRootNotFoundError`, which is what distinguishes "no root anywhere
above me" from "none below my ceiling".

`WorkspaceDiscovery` takes the same ceiling as a layer option and resolves it in
`internal/layerRoot.ts`. Pass `stopAt: cwd` and a checkout nested under someone
else's workspace fails `WorkspaceRootNotFoundError` instead of adopting that
workspace, while a checkout that is itself a root still resolves. The per-call
`infoIn` / `listPackagesIn` / `refreshIn` stay unbounded, because one layer-level
ceiling does not fit an arbitrary caller-named directory. The default is no
ceiling.

The not-found message words the manifest marker as `package.json with a
"workspaces" field`, since a bare `package.json` reads as missing a file a
single-package repository plainly has. The `markers` field and
`WORKSPACE_MARKERS` keep the raw filenames.

## Per-root reads

Discovery is bound to one root, and `listPackagesIn` / `infoIn` are the
escape from that binding, not a convenience — a long-lived host such as an
MCP server or a language server resolves its root once at startup and then
serves calls scoped to a git worktree of the same repository, a nested
repository, or another project entirely. These two take a directory,
resolve its root by the same upward walk, and re-read everything beneath
it. The re-read is the point: re-rooting the layer's existing package list
by rewriting each `path` onto the caller's directory would produce
correct-looking paths over the original root's manifests, so a worktree
whose branch adds, removes, or renames a package would silently report the
other branch's membership.

Memoization is per resolved root, kept in a map deliberately separate from
the layer-bound memo, so many directories inside one workspace can share one
discovery without every layer-bound call re-running the root ascent.
`refresh()` clears every per-root memo plus the layer-bound one;
`refreshIn(directory)` drops exactly one, invalidating the cell before
dropping the map reference so a fiber already holding that memo keeps its
own reference rather than replaying a discarded discovery. There is no
eviction policy, because the consuming host's roots are unbounded in
principle but single-digit in practice.

Root resolution takes an optional cwd, read lazily at first use inside a
suspend, so a directory change between provide and first call is honoured;
no service method reaches for the ambient cwd on its own.

## Lazy init

Layer construction is O(1). The heavy first-call IO is memoized, with init
errors surfacing from each method's own error channel, so a caller that builds
the layer per call site pays nothing. The memo is not bare `Effect.cached`,
because `cached` memoizes the first `Exit` including an interrupt: an init
interrupted by an unrelated timeout or a racing sibling would permanently
poison the layer with a cause outside its declared error channel. The init
memo is success-only, via an infinite-TTL cache with an exit hook that
invalidates on any non-success.

## Hardening

A filesystem is an untrusted, potentially cyclic input:

- The enumerator is a worklist, not a recursion, bounded by an
  integer-guarded depth cap, a visited-directory budget, and the prune
  list. A symlink cycle terminates at the depth cap.
- Cycle detection in the graph is iterative and stack-safe.
- Malformed YAML and JSON fail typed, never as a defect.
- Developer wiring errors (an uncompilable pattern literal, a fractional
  depth cap) stay defects.

## Test doubles

Both services ship `makeTest` / `layerTest` doubles, so the whole discovery path
stands up with no filesystem at all. The `WorkspaceRoot` double honours
`stopAt`: a hand-rolled `find` that ignores the ceiling makes a bounded call
pass under test and fail live, the very failure the option exists to catch. It
does not model `maxDepth`, because it never walks, so there is no depth to cap.

The per-root methods die unstubbed on the discovery double, because deriving
`listPackagesIn` from `listPackages` would model a world in which every root
holds the same members, precisely the confusion the method exists to remove.
`info` also dies rather than returning a fabricated root.

# Dependency graph

`DependencyGraph` is a pure value class over the discovered package list: the edge index, cycle detection, topological levels, and Mermaid rendering.
It is not a service — sorting is methods on this class rather than a
separate service, and there is no request-resolver cache, because there is
no batching win on a single-key resolver and nothing the memoized discovery
init has not already deduplicated.

It has lazily-built private edge indexes exposed through total sync
accessors, and fallible boundaries only for the queries that can fail.
Cycle detection is iterative, using an explicit stack rather than a
recursive DFS, so there is no stack-overflow surface on a deep chain.
Kahn's algorithm gives deterministic, lexicographically-sorted level output,
made linear by the reverse-edge index the class already builds.

## Core's Graph is adopted at two call sites, not as the substrate

Core (`effect`) ships a root-level `Graph` module, and this class uses it —
for two derived answers only, over transient graphs built on demand: the
strongly-connected-components computation behind cycle detection, and
`toMermaid`. The edge index, `hasCycle`, Kahn's algorithm, the `levels` /
`sort` / `sortSubset` machinery, the public name-keyed API, and the Schema
contract are all unchanged and hand-rolled. There is no new dependency —
`Graph` comes from `effect` itself, which this package already depends on.

Replacing the substrate entirely was evaluated and rejected: it would
replace the trivially-correct part (building two maps out of manifests)
while keeping every part that is actually hard, add a permanent
name-to-`NodeIndex` translation layer beneath an API that consumers address
by package name, and widen this package's dependence on an exact-pinned
prerelease surface for no stability gain. Transient construction at the two
call sites confines that exposure to code that is already failing or
already rendering.

`levels` stays hand-rolled: core's `topo` traversal cannot produce the
parallel-wave boundaries `levels` exists to give, because its walker exposes
no level data and `TopoConfig.initials` only prioritizes zero-in-degree
nodes rather than fencing a wave. Two further gaps rule out wider adoption:
core's traversals throw a `GraphError` rather than failing typed, so a
cycle would arrive as a defect carrying a message instead of the
`CyclicDependencyError` payload this class's callers expect, and
`affectedBy`'s reverse reachability has no core equivalent at all, so the
reverse-edge index stays regardless. The throw is precisely why the two
adopted call sites are the ones they are — `stronglyConnectedComponents`
and `toMermaid` do not throw on any graph this class can hold.

Both transient graphs materialize through one shared helper that adds nodes
in sorted-name order and each node's edges in sorted-target order, so
`NodeIndex` *i* is always the *i*th sorted name and everything derived is
deterministic regardless of manifest key order.

## The cycle payload names the cycle, not the stall

`CyclicDependencyError.cycle` is the sorted union of every strongly
connected component with more than one member, taken from core's
`Graph.stronglyConnectedComponents` — never Kahn's stalled set, which is a
different thing. The stall holds every node that never cleared, including
packages merely downstream of a cycle, so a payload built from it would name
blameless packages and point a consumer reading it as "break one of these
edges" at edges that break nothing. A non-empty stall still signals that a
cycle exists; it is just not the answer to which one. Both failure paths,
`levels` and `sortSubset`, carry the same payload, and self-edges are
dropped at index time, so a one-member component is never cyclic here.

## toMermaid

A total method rendering the graph as a Mermaid `flowchart TD` through
core's `Graph.toMermaid`. Node IDs are the numeric indexes, and package
names appear only inside quoted labels, so a scoped package name never
breaks Mermaid syntax.
