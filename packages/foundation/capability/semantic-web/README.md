# @beep/semantic-web

RDF capability service contracts plus the exact identity-registry RDF binding.
This package is the ports layer between the RDF value models in `@beep/rdf` and
the driver packages that implement the contracts.

Canonical RDF value models, URI schemas, vocabularies, PROV-O models,
evidence anchors, and Web Annotation DTOs live in `@beep/rdf`. The RFC 3987
IRI schemas live in `@beep/identity` (`@beep/identity/Iri`). The
`shacl-engine`-backed validator lives in `@beep/shacl`.

## Surface

- `@beep/semantic-web` (root: service contracts plus identity RDF binding and
  dataset registry layer)
- `@beep/semantic-web/services/shacl-validation`
- `@beep/semantic-web/services/sparql-query`

## Canonical Imports

```ts
import { SparqlQueryService } from "@beep/semantic-web/services/sparql-query"
import { ShaclValidationService } from "@beep/semantic-web/services/shacl-validation"
import { entriesToDataset } from "@beep/semantic-web"
import { IRI } from "@beep/identity/Iri"
import { ProvBundle, makeQuad } from "@beep/rdf"
```

## Consumers

Named importers (the `foundation/capability` gate requires this list):

- `@beep/repo-cli` — `beep research library` runs its SPARQL and SHACL checks over the contracts.
- `@beep/shacl` — driver implementing `ShaclValidationService` over `shacl-engine`.
- `@beep/oxigraph` — driver implementing `SparqlQueryService` over Oxigraph.

## Development

```bash
bun run check
bun run test
bun run lint:fix
```

## License

Apache-2.0
