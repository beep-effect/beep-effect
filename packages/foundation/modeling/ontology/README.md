# @beep/ontology

Ontology modeling package for repo-internal foundation models.

## Boundary

`@beep/ontology` is the foundation modeling package under
`packages/foundation/modeling/ontology`. It owns the ontology fold, gUFO typing
and SKOS mapping sets used by repo-internal knowledge surfaces.

Do not route product state, file IO, or UI concerns through this foundation
package.

## Installation

```bash
bun add @beep/ontology
```

## Usage

```ts
import { fold, toMarkdown } from "@beep/ontology"
```

`fold(prefix, input)` walks identity-annotated schemas and `[subject, predicate,
object]` triples into an `AssembledOntology`. `toMarkdown` renders it as
Markdown and `toDataset` projects it to an RDF dataset.

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Integration test
bun run test:integration

# Lint
bun run lint:fix
```

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/ontology` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT

## gUFO typing and mapping sets

`Gufo.ts` types a term with its gUFO class type, the category of its instances
and, for a relator, the role terms it mediates with their cardinalities.
`supertypes(hierarchy)(term)` lists a term and every term it specializes.

`Mapping.ts` holds SSSOM mapping sets: one row per `(subject, predicate,
object)` triple, each with a semapv justification and a confidence that may be
absent with a reason. `checkMappingCoherence(hierarchy)(set)` reports
predicates that contradict over the set's SKOS closure and exact or close
matches that join terms with disjoint upper types. `Mapping.annotation.ts`
ships the repository's mapping set from the annotation structure kinds to
DoCO and NIF.
