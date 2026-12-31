# Checking workspace entry points

## Combined migration rehearsal

The local integration on base `2ca43b3d156` included the pending identity,
explicit export, test alias, scaffold and CLI patches. Recheck the counts on
the integrated branch before closing the campaign. This run used the
checkout's existing declaration outputs except for the separate Turbo cache
builds. It cannot establish freshness of every generated file.

| Check | Observed |
| --- | ---: |
| Registered workspaces | 74 |
| Source and publish maps | 135 |
| Positive entries across both maps | 1,697 |
| Positive wildcard entries | 0 |
| Explicit null entries | 144 |
| Existing source targets | 908 |
| Publish maps | 66 |
| JavaScript paths with matching declarations and source maps | 721 |
| Other publish targets, including manifests, CSS and PostCSS | 68 |
| Distinct declarations reached through relative imports | 923 |
| Workspace references checked against target publish maps | 8,218 |

## Reproduction

1. Regenerate aliases with `bun run beep tsconfig-sync`. Repeat with
   `--check`, then run `bun run beep lint identity-registry`. The rehearsal
   produced 835 Vitest aliases. The second pass had no drift.
2. For each map, place it in a separate temporary package as `exports`.
   Materialize each declared target. Resolve each key with Node from an
   external consumer. For null patterns, substitute an undeclared leaf.
   Also probe an undeclared root child, internal child and test child in
   every map. All 549 negative probes returned
   `ERR_PACKAGE_PATH_NOT_EXPORTED`. This step checks the map only.
3. For each workspace with a publish map, run
   `bun pm pack --dry-run --ignore-scripts` in its directory. Compare the
   file list with the actual targets. Check source entries separately from
   publish entries. The 18 CLI test kits and the Corpus Restore test kit
   are source-only and their source files are excluded from packing.
4. For a JavaScript target, check the explicit types path or adjacent
   declaration against TypeScript's `getOutputFileNames` for the corresponding
   source in the workspace configuration. Resolve each declaration map's
   source relative to the map. Check that it names the same input.
   For other targets check the file directly. The UI PostCSS module is an
   existing JavaScript module. Its default export loaded in Node.
5. Starting at the declared entry points, follow relative imports,
   re-exports and import types with TypeScript's bundler resolution. Check
   that each reached declaration stays in the workspace output and appears
   in the pack file list. Check literal workspace references against the
   referenced package's publish map. Count references per occurrence, with
   each declaration visited once per workspace.
6. For Turbo cache, emit declarations to separate empty directories using
   `tsrs -p tsconfig.json --emitDeclarationOnly` with separate build info
   files, repeating with `--stripInternal`. Compare the seven public
   declaration files byte for byte. Use the publish map in an external
   TypeScript consumer. Both runs accepted 69 imports and rejected the
   private composer, state reader and a composer imported from a public leaf.

The [toolchain contract](../../../docs/runbooks/typescript-toolchain.md)
uses declaration-only builds for private packages by default. The checks
above do not establish a runnable JavaScript release or perform a publish.

## Alias resolution after the package test path migration

On `7d7ad92` with the explicit scaffold and planner changes applied, generation
added the catalog and server entries of observability and the CommandNeutralizer
and WorkflowCommand entries of github-commands. A second run in check mode
reported no drift. All 53 scaffold and synchronization tests passed.

Resolve each generated name with Vite's alias-only resolver and the shared
Vitest aliases. Require the exact absolute target to exist, then append
`/Unlisted` to the name and require no alias match. All 839 names passed both
checks. TypeScript module resolution from a root probe agreed on 838 targets.
The remaining target is the UI globals stylesheet, verified through Vite.

## Repeat the resolver checks

Run this from the repository root after `bun run beep tsconfig-sync --check`.
It compares both generated maps and checks the complete set of aliases,
including packages with no root export. Vite runs in alias-only mode so a
fallback through the package manager cannot mask a missing mapping. The
TypeScript probe uses the compiler API bundled with ts-morph. For CSS it
checks only Vite resolution and file existence.

```sh
bun -e '
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { ts } from "ts-morph"
import { createIdResolver, resolveConfig } from "vite"
import shared from "./vitest.shared.ts"
import aliases from "./vitest.aliases.generated.json"

const project = ts.getParsedCommandLineOfConfigFile(resolve("tsconfig.json"), {}, ts.sys)
assert.deepEqual(aliases, project.options.paths)
assert(Object.keys(aliases).length > 0)
const cache = ts.createModuleResolutionCache(process.cwd(), x => x, project.options)
const from = resolve("alias-probe.ts")
const lookup = id => ts.resolveModuleName(id, from, project.options, ts.sys, cache).resolvedModule
const config = await resolveConfig({
  configFile: false, resolve: { alias: shared.resolve.alias }, logLevel: "silent"
}, "build")
const env = { name: "client", config, getTopLevelConfig: () => config }
const resolver = createIdResolver(config)
const alias = id => resolver(env, id, undefined, true)

for (const [name, paths] of Object.entries(aliases)) {
  assert.equal(paths.length, 1, name)
  const target = resolve(paths[0])
  assert(existsSync(target), name)
  assert.equal(await alias(name), target, name)
  if (!target.endsWith(".css")) assert.equal(lookup(name)?.resolvedFileName, target, name)
  for (const suffix of ["/Unlisted", "/internal/Unlisted"]) {
    assert.equal(await alias(name + suffix), undefined, name + suffix)
    assert.equal(lookup(name + suffix), undefined, name + suffix)
  }
}
console.log(Object.keys(aliases).length)
'
```

On base `98ee537` with the planner changes, the probe found 839 exact Vite targets, including one
stylesheet. TypeScript resolved the remaining 838 to their expected files.
Both resolvers rejected all 1,678 synthetic children. This exercises the
repository configuration. The separate fixture in the synchronization
suite checks that a nested null condition removes a subpath from both
maps while an array with a later permitted target still produces an alias.
