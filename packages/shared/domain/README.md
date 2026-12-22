# @beep/shared-domain

Shared-kernel domain language for cross-slice product concepts, values, schemas,
and pure behavior.

This package contains the shared entity kernel, shared identity vocabulary,
canonical organization, user, membership, actor provenance language, and shared
value-object modules. Future exports should be added only when multiple slices
deliberately agree on the same driver-neutral product meaning.

## Belongs Here

- Shared value objects and schema-first models tied to product language.
- Shared domain events, pure policies, guards, and lifecycle behavior.
- Shared access, identity, provenance, and persisted-entity invariants that
  multiple slices reuse.

## Does Not Belong Here

- Slice-private entities or partially promoted domain models.
- Runtime configuration, `ConfigProvider`, environment access, or secrets.
- Persistence, client, server, UI, drivers, workflow orchestration, or adapters.
- Generic schema helpers that belong in foundation modeling packages.

## Exports

- `@beep/shared-domain`
- `@beep/shared-domain/*`
- `Aggregates`
- `Authority`
- `Identity.Authority`
- `Entities.Membership`
- `Entities.Organization`
- `Entities.User`
- `Values.LocalDate`
- `Identity.Shared`
- `ProductEntity`
- `EntityId`
- `EntityRef`
- `Principal`
- `SourceKind`
- `@beep/shared-domain/entity`
- `@beep/shared-domain/entity/primitives`

Persisted entities call `ProductEntity.make(EntityId)` from
`@beep/shared-domain/entity/ProductEntity`. The kit composes shared product
audit and identity fields with effect-drizzle schema and SQL metadata. Concrete
identity definitions live under `@beep/shared-domain/identity`; table packages
project entity models with `toPgTable`.

## Source Map

| Path                                         | Intended role                                          |
|----------------------------------------------|--------------------------------------------------------|
| `src/aggregates/index.ts`                    | Shared aggregate roots and aggregate-level vocabulary. |
| `src/entities/index.ts`                      | Shared identity-bearing concepts.                          |
| `src/entities/Membership/`                   | Organization membership model and value vocabulary.         |
| `src/entities/Organization/`                 | Organization model, value vocabulary, and pure behavior. |
| `src/entities/User/`                         | Human account model.                                       |
| `src/entity/index.ts`                        | Product-entity kit and shared entity primitives. |
| `src/entity/primitives.ts`                   | Shared driver-neutral entity primitive schemas.        |
| `src/authority/`                           | Invocation, provenance and pure grant-check language. |
| `src/identity/Authority/`                  | Canonical authority grant and delegation ids. |
| `src/identity/index.ts`                      | Shared entity-id modules and identity vocabulary.      |
| `src/values/index.ts`                        | Shared value objects.                                  |
| `src/values/ClaimLifecycle/`                 | Shared claim admission lifecycle vocabulary and transition value object. |
| `src/values/LocalDate/index.ts`              | Shared `LocalDate` value-object barrel.                |
| `src/values/LocalDate/LocalDate.model.ts`    | Shared `LocalDate` schema/model.                       |
| `src/values/LocalDate/LocalDate.behavior.ts` | Pure `LocalDate` behavior.                             |

## Promotion Records

### Promotion record: ProductEntity and consolidated identity modules

- **Date promoted:** 2026-08-13
- **Shared product semantics:** Every persisted product row shares organization scope, actor provenance, Principal-typed nullable soft-delete, source, schema version, row version, public identity, and one canonical entity-type identity.
- **Current consumers:** `@beep/epistemic-domain`, `@beep/law-practice-domain`, `@beep/workspace-domain`, `@beep/agents-domain`, `@beep/documents-domain`, and `@beep/shared-domain` define persisted entities with this contract.
- **Rejected homes:**
  - Owning slice - the audit and identity meaning is deliberately identical across all product slices, so no one slice can own it.
  - Foundation - organization scope, principals, source facets, public ids, and entity-type identity are Beep product language rather than domain-agnostic schema substrate.
- **Surface:** `ProductEntity.Entity`, `ProductEntity.fields` (including `deletedAt` and `deletedByPrincipal`), and `ProductEntity.kit` from `@beep/shared-domain/entity/ProductEntity`; consolidated ids from `@beep/shared-domain/identity/*`. Every `EntityId.factory` id carries the entity metadata statics, with the factory's plain `equivalence` as the canonical equivalence static; decode ids through the `effect/Schema` free functions (`S.decodeUnknownEffect(OrganizationId)`).
- **Runtime limits:** no live Layers; effect-drizzle use is limited to executable schema, column, index, and table metadata.
- **Coupling acceptors:** Entity-stack migration accepted the shared contract across all current slice consumers; PR review sign-off pending.
- **Removal trigger:** retire when persisted product entities no longer share a common audit/identity contract or a replacement promotion record moves that contract to a different shared owner.

### Promotion record: User

- **Date promoted:** 2026-05-02
- **Shared product semantics:** A human account identity that multiple product slices may reference without depending on a tenancy slice.
- **Current consumers:** `@beep/shared-domain/entity/Principal` uses shared user identity for actor provenance; workspace, agents, law-practice, and shared table packages depend on the shared entity contract.
- **Rejected homes:**
  - Owning slice - `tenancy` owns future lifecycle authority, but user identity is cross-slice product language used by workspace, epistemic, agents, law, and wealth contexts.
  - Foundation - user identity is product semantics, not domain-agnostic modeling substrate.
- **Surface:** `@beep/shared-domain/entities`, `@beep/shared-domain/entities/User`, `Entities.User.Model`, `Identity.Shared.UserId`.
- **Runtime limits:** no live Layers.
- **Coupling acceptors:** Architecture grilling session accepted shared-kernel ownership; PR review sign-off pending.
- **Removal trigger:** retire if a future IAM or tenancy slice becomes the explicit shared-kernel owner and all consumers migrate through a replacement promotion record.

### Promotion record: Membership

- **Date promoted:** 2026-05-02
- **Shared product semantics:** The organization-scoped relationship between a shared user and the organization they belong to.
- **Current consumers:** all ProductEntity-backed product slices share `Identity.Shared.OrganizationId` tenant scoping; workspace, agents, law-practice, and shared table packages consume the shared entity contract.
- **Rejected homes:**
  - Owning slice - `tenancy` owns future lifecycle workflows such as invites and role changes, but the membership noun is cross-slice product language.
  - Foundation - membership is product policy language, not reusable domain-agnostic substrate.
- **Surface:** `@beep/shared-domain/entities`, `@beep/shared-domain/entities/Membership`, `Entities.Membership.Model`, `Entities.Membership.Role`, `Entities.Membership.Status`, `Identity.Shared.MembershipId`.
- **Runtime limits:** no live Layers.
- **Coupling acceptors:** Architecture grilling session accepted shared-kernel ownership; PR review sign-off pending.
- **Removal trigger:** retire if membership authority moves behind a different promoted shared contract and direct entity references are migrated away.

### Promotion record: OnePasswordReference

- **Date promoted:** 2026-05-14
- **Shared product semantics:** A credential input in installer flows is a reference to a 1Password item field, never a plaintext secret.
- **Current consumers:** no active product-slice package consumers in this checkout; driver-side probe contracts still share the no-plaintext-secret vocabulary.
- **Rejected homes:**
  - Owning slice - removed installer packages owned validation and resolution behavior; the reference remains shared with driver-side contracts without importing slice internals directly.
  - Foundation - this is product security language for the Stack Installer, not a domain-agnostic string primitive.
- **Surface:** `@beep/shared-domain/values`, `@beep/shared-domain/values/OnePasswordReference`, `Values.OnePasswordReference.OnePasswordReference`.
- **Runtime limits:** no live Layers.
- **Coupling acceptors:** Stack Installer P1A planning accepted shared-domain ownership; PR review sign-off pending.
- **Removal trigger:** retire if installer credential references move behind a different promoted shared contract that preserves the no-plaintext-secret boundary.

### Promotion record: ClaimLifecycle

- **Date promoted:** 2026-06-18
- **Shared product semantics:** The admission lifecycle of a claim — `candidate -> shape_valid -> consistency_checked -> admitted` — plus the transition value object. It is the cross-vertical vocabulary for "where is this claim in its journey to authority," product-agnostic across knowledge verticals.
- **Current consumers (2):** `@beep/epistemic-domain` — owns the gate/lifecycle/projection mechanism that drives the states and re-exports this vocabulary on its public surface (`packages/epistemic/domain/src/values/ClaimLifecycle/ClaimLifecycle.model.ts`); `@beep/law-practice-domain` — types its `Distinction.lifecycleState` work-product field from it (`packages/law-practice/domain/src/entities/Distinction/Distinction.model.ts:12`). The promotion was sequenced ahead of the second consumer (the spike was the forcing function, per `standards/architecture/DECISIONS.md` 2026-06-18); that consumer has now landed in the spike's P0, so the >=2-current-importer bar is met.
- **Rejected homes:**
  - Owning slice - `epistemic` owns the lifecycle *mechanism* (the SHACL gate, the transition service, the projection), but the lifecycle *vocabulary* is cross-slice product language a second vertical (`law-practice`) now types against; a slice's `domain` cannot import another slice's `domain` (`standards/architecture/01-hexagonal-vertical-slices.md:60-61`).
  - Foundation - the claim-admission lifecycle is product semantics, not a domain-agnostic modeling substrate (contrast `@beep/text` `TextAnchor` / `@beep/schema` `UnitInterval`, which are substrate and live in foundation).
- **Surface:** `@beep/shared-domain/values`, `@beep/shared-domain/values/ClaimLifecycle`, `Values.ClaimLifecycle.ClaimLifecycle`, `Values.ClaimLifecycle.ClaimLifecycleTransition`.
- **Runtime limits:** no live Layers; pure schema-first value objects only. Transition *legality* is enforced by the owning slice's use-cases service, not here.
- **Coupling acceptors:** Architecture grilling session 2026-06-18 (cross-slice consumption of the epistemic boundary, recorded in `standards/architecture/DECISIONS.md`) chose this promotion; an adversarial review (2026-06-18) verified the routing and flagged the pre-second-consumer status captured above. PR review sign-off pending.
- **Removal trigger:** retire if a single vertical reclaims sole ownership of the claim lifecycle and all other consumers migrate off the shared vocabulary, or if it is superseded by a different promoted shared contract.

### Promotion record: Authority kernel language

- **Date promoted:** 2026-12-21
- **Shared product semantics:** An admitted command's authority and its event
  provenance share one definition of principal, grant coverage and causal hops.
- **Current consumers:** the kernel's `Authority.story.test.ts` only. Authority
  contract/model/host and the test consumer are subsequent steps, not existing
  importers. The explicit model-first doctrine (D7/D27,
  `standards/ARCHITECTURE.md`, "The Shared Kernel In A Model-First Slice")
  assigns this first-step language here before those consumers exist.
- **Rejected homes:**
  - Owning slice — authority owns grant lifecycle and trusted admission, but
    every model must agree on the pure grant check without importing its model.
  - Foundation — represented principals, organization resource scopes and
    accountability are product language.
- **Surface:** `Authority` at the package root; `@beep/shared-domain/authority`,
  `/authority/Ids`, `/authority/Grant` and `/authority/Invocation`: grant and
  delegation ids (also `Identity.Authority` and `/identity/Authority`), `CapabilityId`, `ResourceScope`, `GrantTerms`,
  `CapabilityGrant`, `Capability`, `Need`, `TermDimension`, `MissingGrant`,
  `covers`, `allows`, `inForce`, `widens`, `checkGrant`, `Root`, `Relayer`,
  `Cause`, `Hop`, `Invocation`, `GrantRef`, `Provenance`, `provenanceOf`, `extend`.
- **Runtime limits:** no live Layers, aggregate, clock read, credentials or
  admission constructor helper. Only authority's trusted boundary builds an
  Invocation. Schema decoding is not proof of admission; the later construction
  scan must enumerate its known gaps. Events encode Provenance only.
- **Coupling acceptors:** exploration D7/D24/D27 and the merged model-first
  doctrine (#3391); implementation review remains pending.
- **Removal trigger:** retire when a replacement shared contract replaces this
  vocabulary and all consuming models migrate; preserve read compatibility for
  any stored provenance.

`GrantTerms` retains the `ExecutionGrant` terms `principal`, `resource` and
`expiresAt` while naming operations through a declared capability and an optional
operation set. `null` operations means all operations that declaration permits;
`[]` permits none. A grant expires at its deadline. `widens` checks only pure
term containment; live delegation and re-admission belong to authority.

`Root` reuses canonical UserPrincipal/AgentPrincipal values. An agent root names
an accountable UserId and the existing ActivityId for its run's provenance
activity; it introduces no parallel run aggregate or budget. Record scope uses
EntityRef, so equal numeric ids of different entity types never cover each other.
Grant and delegation ids use the current EntityId factory. Serialized provenance
contains grant references only and cannot be used as admitted authority.


## Development

```bash
bun run check
bun run test
bun run docgen
bun run lint
```

## License

MIT
