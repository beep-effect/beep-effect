# Registry consumer migration

At `f5b5c814efa`, 578 files imported values from
`@beep/identity/packages`. Seven were tests inside Identity. The remaining
571 files belonged to 50 workspaces, with 35 files in apps and 536 in
packages. The paths from the original inventory match this query exactly.

```sh
git grep -lE '^import .*from "@beep/identity/packages"' f5b5c814efa -- \
  '*.ts' '*.tsx' ':!packages/foundation/modeling/identity/**'
```

At `1ac9e3bf732`, 557 of those files still existed without that import.
Four still used the registry in tests. Ten had moved. The table names
the replacement modules relative to their workspace source roots.

| Former value | Owner | Module |
| --- | --- | --- |
| CalendarDate | Shared Domain | values/CalendarDate.schema.ts |
| KgAttributionSource | Shared Domain | values/KgAttributionSource.schema.ts |
| PracticeKgEpistemicStatus | Shared Domain | values/PracticeKgEpistemicStatus.schema.ts |
| CandidateClaimId | Shared Domain | values/CandidateClaimId.id.ts |
| MatterId | Shared Domain | values/MatterId.id.ts |
| UserId | Shared Domain | values/UserId.id.ts |
| KgEdgePredicate | Matters Domain | Graph/values/EdgePredicate.value.ts |
| KgNodeKind | Matters Domain | Graph/values/NodeKind.value.ts |
| PracticeKgProvenanceKind | Matters Domain | Graph/values/ProvenanceKind.value.ts |
| MatterScope | Matters Domain | Access/values/MatterScope.value.ts |

The last four tests were SchemaIdLeaf, SchemaUtils and the IdentityLeaf
tests in Infra CI Runners and Alchemy GitHub Runners. GithubCommandsIdLeaf
was added after the baseline. All five now check public values against
the standalone root or fixed published identifiers. Identity's Root test
compares the corresponding four registry exports with the standalone
composers, including IRI, CURIE and nested identifiers.

Omitting the revision from the query now gives zero external matches.
That query reproduces the inventory only. Run
`bun run beep lint identity-registry` for runtime imports, re-exports,
dynamic imports and barrel loads in scanned workspace sources and tests.
Tests can still build independent comparison values with the root.
Type-only imports and declaration files remain valid. These checks prove
import placement. They cannot establish wire compatibility by themselves.
