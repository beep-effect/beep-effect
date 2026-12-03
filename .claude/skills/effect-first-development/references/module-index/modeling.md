# Effect module index: modeling (Schema, Brand, Match, Option, Result)

Generated from effect 4.2.0 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/Arbitrary` | Derives, samples, and checks generated values from Effect Schema. |  |
| `effect/Boolean` | Works with TypeScript `boolean` values. |  |
| `effect/Brand` | The `Brand` module adds compile-time names to ordinary TypeScript values so structurally identical values cannot be mixed accidentally. |  |
| `effect/Cause` | Records the full reason an `Effect` failed. |  |
| `effect/ChannelSchema` | Schema adapters for `Channel` boundaries. |  |
| `effect/Combiner` | Defines reusable rules for merging two values of the same type. |  |
| `effect/Data` | Defines helpers for small immutable data models. |  |
| `effect/Exit` | Represents the result of an Effect computation as a plain value. |  |
| `effect/Filter` | Defines composable checks that can also transform values. |  |
| `effect/Function` | Provides small helpers for defining and reusing TypeScript functions. |  |
| `effect/JsonSchema` | Helpers for normalizing and converting JSON Schema and OpenAPI schema documents. |  |
| `effect/Match` | Builds pattern matchers for TypeScript values. |  |
| `effect/Newtype` | Creates compile-time-only wrappers around existing value types. |  |
| `effect/Optic` | Reads and updates focused parts of values without mutating the original value. |  |
| `effect/Option` | Models a value that may be present or absent. |  |
| `effect/Predicate` | Defines runtime checks for values. |  |
| `effect/Reducer` | Reusable strategies for reducing many values into one value. |  |
| `effect/Result` | Models a value that has already succeeded or failed. |  |
| `effect/Schema` | Describes data shapes and how unknown input becomes trusted values. | `@beep/schema` |
| `effect/SchemaAST` | Represents Effect schemas as runtime trees. |  |
| `effect/SchemaGetter` | Builds one-way conversions used by schemas. |  |
| `effect/SchemaIssue` | Describes problems found while decoding, encoding, or checking data with schemas. |  |
| `effect/SchemaParser` | Runs schemas against real values. |  |
| `effect/SchemaRepresentation` | Open, compiler-extensible representation of Effect schemas. |  |
| `effect/SchemaTransformation` | Builds two-way conversions used by schemas. |  |
| `effect/StandardSchema` | Type definitions from the Standard Schema specification. |  |
| `effect/Symbol` | The `Symbol` module contains the runtime predicate for JavaScript primitive `symbol` values. |  |
| `effect/UndefinedOr` | Works with values that may be `undefined`. |  |
| `effect/encoding/SchemaBinary` | A compact binary codec derived from the encoded side of a Schema. |  |
| `effect/http-api/HttpApiSchema` | Attaches HTTP API metadata to Effect Schema values. |  |
| `effect/reactivity/AsyncResult` | Represents observable state for asynchronous values. |  |
| `effect/schema/Model` | Defines schema-backed domain models with separate database and JSON shapes. |  |
| `effect/schema/SchemaAOTCompiler` | Generates static JavaScript modules that install Schema decoders in the shared registry. |  |
| `effect/schema/SchemaAOTCompiler/Build` | Builds self-installing modules from ahead-of-time compiled Schema decoders. |  |
| `effect/schema/SchemaCompiler` | Provides the shared registry used by Schema decoder implementations. |  |
| `effect/schema/SchemaJITCompiler` | Installs runtime-generated schema decoders without changing SchemaParser's public interface. |  |
| `effect/schema/SchemaJITCompiler/enable` | Enables lazy JIT compilation globally through a side-effect import. |  |
| `effect/schema/VariantSchema` | Builds related schemas for named variants from shared field definitions. |  |
| `effect/testing/TestSchema` | Provides helpers for testing Schema behavior. |  |
| `effect/ui/UiSchema` | Schemas for UI values that are built often and must stay cheap to build. |  |
| `effect/ui/Validation` | Field validation for forms: Foldkit's rules, with each field's state derived from what the user did instead of stored. |  |
