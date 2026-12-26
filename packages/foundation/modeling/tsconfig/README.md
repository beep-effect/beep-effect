# @beep/tsconfig

The tsconfig.json document model as Effect schemas: document and compiler-option schemas, and tsc's own `extends` merge semantics as pure transforms. Every parse is JSONC (comments and trailing commas are legal everywhere, exactly as tsc treats them), and options the schemas do not know pass through decode and encode untouched instead of being dropped. No IO.

## Why this package

Reading a tsconfig.json correctly means reproducing what tsc does, and what tsc does is more than `JSON.parse` plus `Object.assign`. Merging an `extends` chain is per-field, path options absolutize against the config that declared them rather than the one you loaded, and `${configDir}` substitutes once at the end against the top config's directory. These rules were extracted from the TypeScript compiler's source and encoded here as data-driven tests, so the merge you get is the merge tsc computes.

The package does this without importing `typescript`, not even as a type. It works at the string level (`"target": "es2023"` stays a string through schema and merge). Malformed input fails through a typed error channel.

Reading configs from disk (resolving `extends` targets through `node_modules` and `exports` maps) is the filesystem half of the same upstream package; see [Provenance](#provenance).

## Usage

Decode a tsconfig.json document from JSONC text:

```ts
import { TsconfigJsonFromString } from "@beep/tsconfig/TsconfigJson";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const doc = Effect.runSync(
  S.decodeEffect(TsconfigJsonFromString)(`{
    // comments are legal
    "compilerOptions": { "target": "ES2022", "strict": true, },
  }`)
);

console.log(doc.compilerOptions?.target); // "es2022": enum values decode case-insensitively
```

Fold a chain of configs with tsc's merge semantics. `ResolvedTsconfig.merge` is the pure engine a loader runs base-most first, own config last:

```ts
import { ResolvedTsconfig } from "@beep/tsconfig/ResolvedTsconfig";

const base = ResolvedTsconfig.make({
  configPath: "/project/base.json",
  extendedPaths: ["/project/base.json"],
  compilerOptions: { strict: true, outDir: "${configDir}/dist" },
});

const merged = ResolvedTsconfig.merge(base, { compilerOptions: { strict: false } }, "/project/app/tsconfig.json");
const resolved = ResolvedTsconfig.substituteConfigDir(merged, "/project/app");

console.log(resolved.compilerOptions.strict); // false: the derived config wins per field
console.log(resolved.compilerOptions.outDir); // "/project/app/dist"
```

## Features

- `TsconfigJson` / `TsconfigJsonFromString`: the document schema and its JSONC string codec. A malformed document fails as `TsconfigParseError`.
- `CompilerOptions`: string-level schemas for `compilerOptions`. Enum values decode case-insensitively and encode to canonical lowercase; unknown or removed options survive a round trip as passthrough.
- `ClosedCompilerOptions` and `ClosedTsconfigJson`: the same typed fields with no passthrough record at any level, so an unknown key is an excess property (rejected under `onExcessProperty: "error"`, dropped by default). `@beep/repo-tsconfig`'s `TsconfigValidator` builds the strict model on these views, so the strict and the passthrough key universe is one.
- `ResolvedTsconfig`: the pure merge engine. `absolutize` resolves path options against the declaring config's directory, `merge` applies tsc's per-field rules (paths replaced wholesale, `files`/`include`/`exclude` re-rooted, `references` and `typeAcquisition` never inherited, `pathsBase` provenance), and `substituteConfigDir` runs the final `${configDir}` phase.

## Development

```bash
# from the repository root
bun run beep quality package-verify @beep/tsconfig

# from packages/foundation/modeling/tsconfig
bun run check
bun run lint
bun run test
bun run docgen
```

Tests live in `test/` (`*.test.ts`, `*.property.test.ts`, `*.coverage.test.ts`) and import package source through `@beep/tsconfig/*`; the shared `deliberatelyInvalid` helper lives in `test/support/`. `KNOWLEDGE.md` carries the upstream design notes verbatim.

## Provenance

Ported from upstream `@effected/tsconfig-json` (MIT, C. Spencer Beggs) through the effected port, then split-promoted from the scratchpad into this workspace package. Schema identities moved from `@beep/scratchpad/effected/tsconfig-json/*` to `@beep/tsconfig/*`. The package [LICENSE](LICENSE) carries both the beep-effect and the upstream copyright notices.

From the pure half this package carries `CompilerOptions`, `ResolvedTsconfig` and `TsconfigJson`, with their tests.

The filesystem half, `TsconfigLoader` and `internal/extendsTarget`, reads configs through `FileSystem` and `Path`. It is `@beep/repo-tsconfig` in the tooling library family, which imports this package's modules by subpath.

## Port notes

### Attribution

- Upstream package: `@effected/tsconfig-json` 0.13.0
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` (`$HOME/YeeBois/references/effect/effected`)
- License: [LICENSE](./LICENSE) (upstream MIT notice alongside the beep-effect notice)
- Vendored-engine notices: none found in source headers.

### Added exports

None.

### Deviations

One entry per class of change (law- or ruling-forced) and one per behavioural divergence. Deviations of the filesystem half are listed in the `@beep/repo-tsconfig` README.

- **native-runtime**: Lab replaces upstream Map/Set and Object helper sites with MutableHashMap, HashSet and Record helpers while preserving lookup and filtering contracts (`packages/foundation/modeling/tsconfig/test/ResolvedTsconfig.test.ts`).
- **tagged-errors**: Lab preserves diagnostic stacks in parse-error cause encoding that upstream omitted (`packages/foundation/modeling/tsconfig/test/TsconfigJson.test.ts`).
- **schema-first**: Lab replaces upstream handwritten models and literal domains with schemas and LiteralKit, and retains facade statics through a branded `S.Opaque` (`ResolvedTsconfig`; `packages/foundation/modeling/tsconfig/test/ResolvedTsconfig.test.ts`).
- **schema-first**: A `ResolvedTsconfig` value is constructed with `ResolvedTsconfig.make`, and `ResolvedTsconfig.merge` builds its result the same way, so a merged result is validated and its nested data is copied (an inherited `watchOptions` is equal to the base's, no longer the same object). `substituteConfigDir` still copies its input field by field and keeps upstream's preservation of invalid entries (`packages/foundation/modeling/tsconfig/test/ResolvedTsconfig.coverage.test.ts`; `packages/foundation/modeling/tsconfig/test/ResolvedTsconfig.test.ts`).
- **numeric-domains**: Lab narrows upstream maxNodeModuleJsDepth from Number to Finite (`packages/foundation/modeling/tsconfig/test/CompilerOptions.test.ts`; no dedicated non-finite rejection test).
- **effect-first**: Lab uses Effect functions and helpers and adds pipeable static combinators while retaining existing data-first results (`packages/foundation/modeling/tsconfig/test/ResolvedTsconfig.test.ts`).
- **effect-imports**: Lab uses individual effect/* imports throughout source, tests and examples where upstream used the root Effect barrel (module suite `packages/foundation/modeling/tsconfig/test/**`).
- **identity-annotations**: Lab attaches canonical `$TsconfigId` identity annotations and field metadata to upstream unannotated schema and codec surfaces (module suite `packages/foundation/modeling/tsconfig/test/**`).

### Dependency backlog

None.

## License

[MIT](LICENSE)
