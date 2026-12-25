# Local Primitives

This repo uses both upstream `effect/Schema` and local helpers from
`@beep/schema`.

Reach for existing local building blocks before inventing new schemas or custom
filters. Upstream comes first: check upstream `effect/Schema` before a
`@beep/schema` concept, and do not add a local concept upstream already covers.
Where upstream covers a `foundation/modeling` concept's intent, its covered
facets retire in the same PR that migrates their consumers, with no alias; the
whole concept retires unless the lines reading its uncovered members outnumber
the lines using its covered facets (ADAPT, per the facet census in
`standards/architecture/DECISIONS.md` "Upstream-First Foundation/Modeling").

## Import Baseline

Use this baseline unless the file already follows a stronger local pattern.

```ts
import { $SchemaId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema"
import * as S from "effect/Schema"
```

## Use `@beep/identity` for Annotations

Create a file-local composer and use it for schema identifiers and annotations.

```ts
import { $SchemaId } from "@beep/identity/packages";
const $I = $SchemaId.create("relative/path/to/file/from/package/src")
```

Inside `@beep/schema`, `@beep/alchemy-github-runners` and
`@beep/infra-ci-runners`, take the composer from the package's
`src/internal/<Composer>.ts` leaf instead (for `@beep/schema`,
`import { $SchemaId } from "../internal/SchemaId.ts"` at the right depth):
deployed Lambda bundles load those modules and must not load the registry.
`bun run beep lint identity-registry` reports a registry import in any module
of those packages and any use of `$BeepId` outside a leaf.

Use `$I\`Name\`` for class or service identifiers. Annotation metadata comes
from `.pipe($I.annoteSchema(...))` on non-class schemas and from `$I.annote(...)`
as a class's trailing argument.

## Prefer `LiteralKit` for Internal Literal Domains

Use `LiteralKit` for a named literal domain. An anonymous inline union never
referenced by name uses `S.Literals`. Do not add `as const` to inline array
literals passed directly to `LiteralKit(...)`; its const type parameters
preserve the literal tuple.

What it gives you:

- schema value
- `.Enum`
- `.is`
- `.match` and `.matchOrElse`
- `.toTaggedUnion(...)` for direct literal-to-member tagged unions
- `.pick(...)` and `.omit(...)`, which return a kit over the subset
- the inherited `S.Literals` members `.literals` and `.mapMembers(...)` for
  tagged-union assembly

Good fits:

- status fields
- mode fields
- error kinds
- reusable small internal domains

## Prefer `MappedLiteralKit` for Lookup-Driven Literal Domains

Use `MappedLiteralKit` when the literal set comes from a structured map or
dictionary and you need the schema to stay derived from that source. It keeps
directional helpers on both sides of the mapping through `.From`, `.To`, and
`.Pairs`.

Good fits:

- error-code tables
- database enum maps
- protocol lookup tables

## Preserve Static Helpers After Rebuilds

`LiteralKit` preserves its helpers across `annotate`, `annotateKey`, and
`check` through its `Rebuild` member. Derivations that create a different
schema, such as `S.brand`, need the repo helper to reattach the original
kit statics instead of hand-copying properties:

```ts
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { withLiteralKitStatics } from "@beep/schema/SchemaUtils/withLiteralKitStatics"

const StatusBase = LiteralKit(["draft", "published"])
const Status = StatusBase.pipe(S.brand("Status"), withLiteralKitStatics(StatusBase))
```

## Prefer Shared Schemas Before New Brands

Check `packages/foundation/modeling/schema/src/` before writing a custom primitive.

Examples worth reusing:

- `FilePath`
- `PosixPath`
- `Email`
- numeric helpers such as `UnitInterval.ts`, `Percentage.ts`, and `Port.ts`
  (integers come from upstream `S.Int` and `S.isInt`)

If the domain already exists there, reuse it or extend it instead of cloning the
logic locally.

Common text shapes come from upstream compositions, not `@beep/schema`:

- trimmed non-empty text:
  `S.String.pipe(S.decodeTo(S.NonEmptyString, SchemaTransformation.trim()))`, or
  `S.Trim.check(S.isNonEmpty())` when the decoded side must also be trimmed
- delimited lists: `SchemaGetter.split({ separator: "," })` inside `S.decodeTo`
  (an empty string decodes to `[]`)
- configuration flags: `Config.Boolean("FLAG")` from `effect/Config`
- log levels: `S.Literals(LogLevel.values)` from `effect/LogLevel`

## Prefer Shared Transform Helpers Before Manual Wrappers

Look for transformation helpers before writing custom decode glue.

Example:

- `S.decodeTo(Output, { decode: SchemaGetter.transform(f), encode: ... })` from
  `effect/Schema`, with an honest `Output` schema for one-way transforms

Use local transform helpers when they already encode the repo's expected
behavior or failure handling.

## Prefer `S.TaggedError` for Typed Error Schemas

When an error is part of a module boundary, extend `S.TaggedError` from
`effect/Schema` directly.

This keeps the error itself schema-backed and consistent with the repo's error
modeling style.

Prefer:

```ts
import * as S from "effect/Schema";
import { $SchemaId } from "@beep/identity/packages";
const $I = $SchemaId.create("examples");
export class InputError extends S.TaggedError<InputError, { readonly brand: unique symbol }>($I`InputError`)(
  "InputError",
  { message: S.String },
  $I.annote("InputError", {
    description: "Invalid input payload.",
  })
) {}
```

Use the package `$I` composer when a distinct namespaced schema identifier is
wanted. If no distinct identifier is needed, use
`S.TaggedError<InputError, { readonly brand: unique symbol }>()("InputError", fields)`.
Never pass a bare identifier equal to the tag. Cause-carrying errors declare
`cause: S.Defect({ includeStack: true })` explicitly.

## Decide Between Raw `effect/Schema` and Local Helpers

Use raw `effect/Schema` when:

- composing a plain-data object model with a branded `S.Opaque` over `S.Struct`
- building a one-off local codec
- using standard helpers such as `OptionFrom*`, `decodeTo`, or JSON codecs

Use `@beep/schema` when:

- the repo already has a shared primitive for the concept
- the domain is a reusable literal set
- transformation or validation logic already exists locally

## Common Pitfalls

- Do not rebuild boolean, path, or email normalization from scratch if
  `@beep/schema` already provides it.
- Do not use `S.Literals(...)` for a literal domain referenced by name; keep
  it for anonymous inline unions.
- Do not define schema helpers without annotation metadata when they are shared
  across files or modules.
- Do not create plain TS types beside a reusable schema primitive unless the
  type alias is derived from the schema value.
