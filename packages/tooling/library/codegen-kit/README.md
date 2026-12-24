# @beep/codegen-kit

`@beep/codegen-kit` runs deterministic OpenAPI and JSON Schema code generation for workspace packages.

## Pipeline

```text
fetch -> patch -> generate(onEnter) -> postProcess -> format -> write | drift
```

`fetch` reads the committed cache by default. A URL source still requires `cachePath` and `pin`; the network is used only with `--refresh`. Before a refreshed cache is written, `pinPolicy: "url-embedded"` requires the URL to contain the pin and `pinPolicy: "info-version"` requires the downloaded OpenAPI `info.version` to equal it. When `pinPolicy` is omitted, the kit derives `url-embedded` if the URL contains the pin and `info-version` otherwise. Check mode is offline and compares generated outputs, never the cached source bytes.

Refreshes parse the upstream JSON, serialize it with two-space indentation, and run the pinned repository Biome binary. This matches the pre-commit JSON format, so refreshing an unchanged release does not dirty the cache.

The `schemas` format uses `JsonSchemaGenerator.make()`, `addSchema`, and `generate`. The upstream schema generator accepts only `openapi-3.0` and `openapi-3.1` as importer modes, so the kit lowers `json-schema-2020-12` and `swagger-2.0` schema documents through its `openapi-3.1` importer after extracting their native definition containers. The other formats call `OpenApiGenerator.generate` directly.

## Consumer entrypoint

```ts
import { GenerateConfig, runGenerateCli } from "@beep/codegen-kit"

const config = GenerateConfig.make({
  packageName: "@beep/example",
  name: "ExampleApi",
  identity: { composer: "$ExampleId", moduleId: "_generated/schema.gen" },
  source: {
    _tag: "url",
    url: "https://example.com/v1/schema.json",
    pin: "v1",
    pinPolicy: "url-embedded",
    cachePath: `${import.meta.dirname}/../spec/schema.json`
  },
  dialect: "json-schema-2020-12",
  transforms: ["nullableTypeArray"],
  format: "schemas",
  output: { path: `${import.meta.dirname}/../src/_generated/schema.gen.ts` }
})

runGenerateCli(config)
```

Run the consumer package's generate script normally to use the cache. Pass `--refresh` to replace and format URL caches. Pass `--check` to fail when generated output is missing or changed. `--check` and `--refresh` cannot be combined.

`name` is optional and defaults to the package-derived generator name. OpenAPI warnings fail generation by default; set `onWarning: "log"` to print them and continue. `--check` prints a unified diff for each missing or changed output.

Schema output uses `schemaStyle: "struct"` by default. Set `schemaStyle: "class"` to render object schemas as `S.Class` models with `.make(...)` and a static schema-derived `is` guard. Non-object schemas keep the struct-style schema declaration.

Package-specific files use `extraModules` entries with renderer names and output paths. Supply their implementations through `runGenerateCli(config, { extraRenderers })`.

`runGenerateCli` also accepts a non-empty array of configs, for packages that generate several schema modules from one script (for example two protocol versions). Every config runs in order with the same `--check` / `--refresh` flags. In check mode the kit collects the drift reports of every config, printing each diff, before it fails once. The service exposes the same loop as `CodegenKit.runAll(configs, mode, refresh)`.

Generated `**Example**` blocks import from `<packageName>/schema` (struct-style schemas) or `<packageName>` (class-style schemas and every export of an `httpclient`, `httpapi` or `type-only` module). Set `output.exampleImport` when a module is published under another subpath, such as an example package's `/schema-v1`; it applies to every format.

## Registered transforms

Transforms are opt-in, pure, and idempotent. They run in the listed order as the generator's `onEnter` hook over raw definitions; `composeTransforms` is exported for inspection and tests. A transform that meets an unsupported shape throws a `CodegenTransformError`; generation reports it, for every output format, as the `cause` of a `CodegenGenerateError`.

- `nullableTypeArray`: `type: [T, "null"]` becomes `anyOf: [{ type: T }, { type: "null" }]`.
- `flattenAllOfRefVariants`: merges a single `allOf: [{ $ref }]` object target into an object node. A `$ref` that does not name a definition (see `distributeAllOf`) leaves the node unchanged.
- `distributeUnionSiblings`: merges sibling `properties` / `required` into each `oneOf` / `anyOf` member.
- `openObjects`: sets `additionalProperties: true` on closed or unspecified objects.
- `stripExamples`: drops `example` / `examples`.
- `notDiscriminatorPattern`: rewrites a forward-compatible `not: { anyOf: [{ properties: { <d>: { const } } }, ...] }` exclusion into `pattern: ^(?!(?:a|b)$)[\s\S]*$` on property `<d>` (values escaped with `effect/RegExp` `escape`). Any other `not` shape fails with `CodegenTransformError`.
- `unevaluatedPropertiesOpen`: `unevaluatedProperties: true` becomes `additionalProperties: true`; any other value fails.
- `uniqueDiscriminatorOneOfAsAnyOf`: a `oneOf` whose branches all carry distinct string discriminators (a branch `const`, or the `discriminator.propertyName` property `const`) becomes the equivalent `anyOf`, avoiding the exactly-one `Union(..., { mode: "oneOf" })`.
- `intersectSiblingProperties`: on an object whose `anyOf` / `oneOf` branches redeclare one of its `properties` with a different schema, that property moves into every branch, intersected with the branch's own declaration (or copied unchanged), and leaves the base. The intersection lowers nullable type arrays, splits `anyOf` alternatives, drops alternatives with disjoint single types or different `const`s, and lets the branch win on annotations. An empty intersection, other conflicting constraints, `$ref` alternatives, and a `$ref` or boolean branch fail with `CodegenTransformError`. Select it before `distributeAllOf`, which otherwise rejects the overlap.
- `distributeAllOf`: merges `allOf` parts into their node and distributes object intersections over `anyOf` unions (a cross product when both sides are unions). Annotations stay at the level they describe: a node's own annotations win over its members' and land on the resulting `anyOf`, annotations beside a member `$ref` win over the referenced definition's, and every branch keeps its own. A union's own annotations (`default`, `examples` and `discriminator` included) stay on the `anyOf` wherever it sits among the members, and an object intersected with it only adds the keys the union lacks; two unions, like two objects, resolve a conflict right over left. Nested inline members containing only `allOf` are transparent grouping wrappers, so regrouping them preserves that order. A group with sibling annotations or constraints retains its own scope and is reduced first; if it becomes a union, its resulting annotations rank as that union member's own. `$ref` targets are inlined after the other selected transforms and this one have rewritten them, unless the sibling keys are annotation-only, in which case the `$ref` is kept. A `$ref` is resolved by its full JSON pointer: only `#/$defs/<name>` and `#/components/schemas/<name>` name a definition (with `~0` / `~1` unescaped), so nested pointers such as `#/$defs/A/properties/b` and external references fail instead of resolving to an unrelated definition. Constraints and properties are compared structurally, independent of key order. Conflicting constraints, overlapping properties with different schemas, unsupported references, and missing definitions fail with `CodegenTransformError`.

The Agent Client Protocol (ACP) schemas need `["nullableTypeArray", "unevaluatedPropertiesOpen", "notDiscriminatorPattern", "uniqueDiscriminatorOneOfAsAnyOf", "intersectSiblingProperties", "distributeAllOf"]`; the package tests cover that set on excerpts. `intersectSiblingProperties` lowers the narrowed `stopReason` of the ACP `IdleStateUpdate`. The four others after `nullableTypeArray` (`unevaluatedPropertiesOpen`, `notDiscriminatorPattern`, `uniqueDiscriminatorOneOfAsAnyOf`, `distributeAllOf`) adapt the schema normalizations of t3code's `packages/effect-acp/scripts/generate.ts` (MIT); see the T3 Tools Inc. section of the repository `THIRD_PARTY_NOTICES.md`.

## Development

```bash
bun run beep:check
bunx --bun vitest run --pool=threads --maxWorkers=1
bun run beep:lint
bun run docgen
```

Tests import package source through `@beep/codegen-kit`. Relative test imports are reserved for local helpers, fixtures, and snapshots.

## License

MIT
