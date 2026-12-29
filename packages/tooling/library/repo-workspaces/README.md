# @beep/repo-workspaces

Effect workspace root lookup, package discovery and dependency graph for repo tooling.

Use it when a tool needs to know where the workspace root is, which packages are in it, and in what order they depend on each other.

`effect` v4 is a dependency. You provide `FileSystem` and `Path` at the edge, for example with `@effect/platform-node`. The package is ESM-only.

## Quick start

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { DependencyGraph, WorkspaceDiscovery, WorkspaceRoot } from "@beep/repo-workspaces";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// Bind the layer to a const: layers memoize by reference.
const DiscoveryLayer = WorkspaceDiscovery.layer().pipe(
  Layer.provide(WorkspaceRoot.layer),
  Layer.provide(NodeServices.layer),
);

const program = Effect.gen(function* () {
  const discovery = yield* WorkspaceDiscovery;
  const packages = yield* discovery.listPackages;

  // Level 0 depends on nothing in the workspace.
  // Level n depends only on the levels below it.
  return yield* DependencyGraph.make({ packages }).levels();
});

Effect.runPromise(program.pipe(Effect.provide(DiscoveryLayer))).then(console.log);
```

`WorkspaceDiscovery.layer` takes `cwd`, `stopAt`, `maxDepth` and `containWithinRoot`. Without a `cwd` it starts at the ambient directory, read at first use. Pass `stopAt` to keep the root search from adopting an enclosing workspace.

## What it exports

- `WorkspaceRoot` finds the root from a directory. A root holds a `pnpm-workspace.yaml` file or a `package.json` with a `workspaces` field.
- `WorkspaceDiscovery` lists the packages, looks one up by name, and maps a file to the package that owns it. `listPackagesIn` and `infoIn` do the same for another directory.
- `WorkspacePatterns` reads the workspace pattern list. It takes a non-empty `packages:` list from `pnpm-workspace.yaml` first, else the `workspaces` field of the root `package.json`.
- `WorkspacePackage` is one located package. It is tolerant on purpose, so one odd manifest cannot fail discovery for the whole repository. `version` is absent when the manifest has none. `manifestRecord` keeps the `package.json` as it was read.
- `DependencyGraph` is a value over discovered packages: levels, sorted order, dependents and a Mermaid rendering. `CyclicDependencyError` names only the packages that are in the cycle.

## Error handling

Every failure is a tagged schema error with fields you can branch on:

```ts
import { WorkspaceDiscovery, type WorkspacePatternError } from "@beep/repo-workspaces";
import * as Effect from "effect/Effect";

const program = Effect.gen(function* () {
  const discovery = yield* WorkspaceDiscovery;
  return yield* discovery.listPackages;
}).pipe(
  Effect.catchTag("WorkspacePatternError", (error: WorkspacePatternError) =>
    // kind: "missingBaseDir" | "uncompilable" | "depthExceeded" | "budgetExceeded"
    Effect.logError(`pattern ${error.pattern} failed: ${error.kind}`).pipe(Effect.as([])),
  ),
);
```

The others are `WorkspaceRootNotFoundError`, `WorkspaceDiscoveryError`, `WorkspacePatternReadError`, `PackageNotFoundError` and `CyclicDependencyError`.

## Test doubles

`WorkspaceDiscovery.layerTest(overrides)` is an in-memory double. Its defaults model an empty workspace, and the lookups run over the `listPackages` you give it:

```ts
import { WorkspaceDiscovery, WorkspacePackage } from "@beep/repo-workspaces";
import * as Effect from "effect/Effect";

const TestDiscovery = WorkspaceDiscovery.layerTest({
  listPackages: Effect.succeed([
    WorkspacePackage.make({
      name: "@my-org/utils",
      version: "1.0.0",
      path: "/repo/packages/utils",
      packageJsonPath: "/repo/packages/utils/package.json",
      relativePath: "packages/utils",
      workspaceRoot: "/repo",
    }),
  ]),
});
// program.pipe(Effect.provide(TestDiscovery))
```

`info()`, `infoIn` and `listPackagesIn` have no honest default, so they die unless you stub them. The file lookups assume POSIX paths. `WorkspaceDiscovery.makeTest` returns the service without a layer, and `WorkspaceRoot` ships the same pair.

## Development

```sh
# from the repository root
bun run beep quality package-verify @beep/repo-workspaces

# from packages/tooling/library/repo-workspaces
bun run test
bun run test:integration
bun run check
```

The unit suites run on `@beep/test-runner/MemoryFileSystem` volumes and do not touch the disk. `test/integration/` reads this repository through the real file system.

[KNOWLEDGE.md](./KNOWLEDGE.md) explains why discovery and the graph work the way they do.

## Provenance

Ported from upstream `@effected/workspaces` (MIT, C. Spencer Beggs). Only the root lookup, discovery, pattern and graph modules are kept.

### Attribution

- Upstream package: `@effected/workspaces` 0.32.0
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8`
- License: [LICENSE](./LICENSE) (MIT; beep-effect and upstream notices)
- Vendored-engine notices: none found in source headers.

### Differences from upstream

- `WorkspacePatterns` is a public module with its own tagged `WorkspacePatternReadError`.
- A `**` pattern that reaches the depth limit fails typed, in `internal/enumerate`.
- `containWithinRoot` (default `false`) skips a member whose real path leaves the root (`test/WorkspaceDiscoveryContainment.test.ts`).
- A nearer `null` manifest is passed over and a valid ancestor is still found (`test/WorkspaceRoot.test.ts`).
- Only a regular `pnpm-workspace.yaml` file marks a root, not a directory of that name (`test/WorkspaceRoot.test.ts`).
- A runtime without an ambient directory fails as a defect. The search never starts at `/` (`test/internal/layerRoot.coverage.test.ts`).
- `PackageNotFoundError` names its field `packageName`.
- Records and option bags are branded `S.Opaque` structs. Compare them by structure, not with `===`.
- Maps and sets are Effect collections, JSON is decoded through schema codecs, and errors encode the stack of their cause.

## License

[MIT](LICENSE)
