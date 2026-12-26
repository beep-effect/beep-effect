# @beep/schema

Reusable Effect Schema substrate for the repo.

`@beep/schema` is a `foundation/modeling` package. It owns domain-agnostic
schemas, codecs, schema combinators, typed schema errors, and schema-adjacent
modeling helpers that slices, shared-kernel packages, drivers, and tooling may
reuse without taking product-domain dependencies.

## Upstream First

Upstream Effect comes first. Before adding a schema, codec, or helper here,
check the public API in the installed `effect` declarations, and do not add a
concept upstream already covers. Where upstream covers a `foundation/modeling`
concept's intent, its covered facets retire in the same PR that migrates their
consumers, with no alias; the whole concept retires unless the lines reading
its uncovered members outnumber the lines using its covered facets (ADAPT, per
the facet census). Retirement leaves no shim or compat module. LiteralKit is
ADAPT: it keeps `Enum`, `is`, `match`, `matchOrElse`, `toTaggedUnion` and
`LiteralToKey`. Its `pick` and `omit` return kits, because upstream `pick`
returns a bare `Literals` (2026-10-22 census amendments). Persisted and served
encodings stay byte-identical.

Decision: `standards/architecture/DECISIONS.md`, "Upstream-First
Foundation/Modeling". Operational rules:
`standards/architecture/11-evolution-and-deprecation.md`, "Upstream-first
retirement in `foundation/modeling`".

## Topology

Canonical schema concept imports are namespace-first:

```ts
import * as LocalDate from "@beep/schema/LocalDate"
import * as Port from "@beep/schema/Port"

LocalDate.LocalDateFromString
LocalDate.addDays
Port.Port
```

The package root remains a curated flat facade:

```ts
import { LiteralKit, LocalDateFromString } from "@beep/schema"
```

Root flat exports are convenience and compatibility, not the canonical home for
full concept namespaces.

Leaf concept modules use small role files:

```txt
src/LocalDate/
  LocalDate.calendarDay.ts
  LocalDate.schema.ts
  index.ts
```

Only `@beep/schema/<Concept>` is public for concept modules. Role files are
source topology. Utility namespaces such as `SchemaUtils` may expose helper
leaves when direct helper imports are the intended API.

Public package subpaths are explicit. `SchemaUtils` helper leaves such as
`@beep/schema/SchemaUtils/collectAnnotationsAt` remain intentional public imports, but concept
role files such as `@beep/schema/LocalDate/LocalDate.schema` are private source
topology.

Former topical families are represented by PascalCase leaf concept modules and
canonical public subpaths:

```ts
import * as LocalDate from "@beep/schema/LocalDate"
import * as HttpHeaders from "@beep/schema/HttpHeaders"
```

Do not create broad suite aggregators such as `@beep/schema/Blockchain`,
`@beep/schema/Dom`, `@beep/schema/Http`, `@beep/schema/Location`, or
`@beep/schema/Person`. Lowercase topical source and public paths such as
`src/http/` and `@beep/schema/http/headers` are retired.

Package-local tests may use source-only test seams such as
`@beep/schema/test/Markdown`. Parser internals
under `src/internal/` are not public package subpaths, and the test seam
implementations live under `src/internal/test`.

Topology is enforced by:

```bash
bun run beep lint schema-topology
```

See `standards/ARCHITECTURE.md` for the doctrine.

## Installation

```bash
bun add @beep/schema
```

## Usage

```ts
import { LocalDateFromString } from "@beep/schema/LocalDate"
import * as S from "effect/Schema"

const decodeLocalDate = S.decodeUnknownEffect(LocalDateFromString)
console.log(decodeLocalDate("2026-01-31"))
```

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Lint
bun run lint:fix
```

## License

MIT
