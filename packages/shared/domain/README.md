# @beep/shared-domain

Shared-kernel domain language for cross-slice product concepts. The package holds
entity ids, the claim lifecycle, calendar dates, knowledge graph attribution and
epistemic status, answer states and question option ids.

Add an export only when multiple slices deliberately agree on the same
driver-neutral product meaning. The full bar is in `packages/shared/README.md`.

## Belongs Here

- Shared value objects and schema-first models tied to product language.
- Shared domain events, pure policies, guards, and lifecycle behavior.
- Shared entity ids.

## Does Not Belong Here

- Slice-private entities or partially promoted domain models.
- Runtime configuration, `ConfigProvider`, environment access, or secrets.
- Persistence, client, server, UI, drivers, workflow orchestration, or adapters.
- Generic schema helpers that belong in foundation modeling packages.

## Exports

| Import | Contents |
| --- | --- |
| `@beep/shared-domain` | The namespaces `EntityId`, `Epistemic`, `LawPractice`, `Shared` and `ClaimLifecycle`. Direct exports include `CalendarDate`, `KgAttributionSource`, `PracticeKgEpistemicStatus`, `AnswerState` and `QuestionOptionId`. |
| `@beep/shared-domain/entity/EntityId` | `EntityIdValue`, the integer every shared id is built on. |
| `@beep/shared-domain/identity/Epistemic` | `CandidateClaimId` |
| `@beep/shared-domain/identity/LawPractice` | `MatterId` |
| `@beep/shared-domain/identity/Shared` | `UserId` |
| `@beep/shared-domain/values/ClaimLifecycle` | `ClaimLifecycle`, `ClaimLifecycleTransition` |

The four ID schemas live in `src/values/*.id.ts`. Exact package exports keep
the original namespace, index and deep imports working. The schema identifiers
remain stable when the source files move. New source files stay private until
the package explicitly exports them.

An entity id is a branded positive integer schema. Decode it with the
`effect/Schema` free functions:

```ts
import { MatterId } from "@beep/shared-domain/identity/LawPractice"
import * as S from "effect/Schema"

const program = S.decodeUnknownEffect(MatterId)(1)
console.log(program)
```

## Promotion Records

### Promotion record: Entity ids

- **Date promoted:** 2026-08-13
- **Shared product semantics:** One canonical identity for a user, a matter and a
  candidate claim, so no two packages define the same id differently.
- **Current consumers:** `@beep/matters-domain` (`MatterScope`),
  `@beep/law-practice-domain` (`ReviewItem`),
  `@beep/law-practice-use-cases` and `@beep/law-practice-server` (matter wall and
  matter authority).
- **Rejected homes:**
  - Owning slice - a user id is not law-practice language, and a slice does not
    define another slice's ids.
  - Foundation - the ids name product concepts, not domain-agnostic schema
    substrate.
- **Surface:** `EntityIdValue` from
  `@beep/shared-domain/entity/EntityId`; the ids from
  `@beep/shared-domain/identity/*`.
- **Runtime limits:** no live Layers.
- **Removal trigger:** retire when one slice is the only owner and user of an id.

### Promotion record: ClaimLifecycle

- **Date promoted:** 2026-06-18
- **Shared product semantics:** The admission lifecycle of a claim -
  `candidate -> shape_valid -> consistency_checked -> admitted` - plus the
  transition value object. It names where a claim is on its way to authority, for
  any knowledge vertical.
- **Current consumers:** none. The operator keeps it as product language for
  claims.
- **Rejected homes:**
  - Owning slice - the vocabulary is meant for more than one vertical, and a
    slice's `domain` cannot import another slice's `domain`.
  - Foundation - the lifecycle is product semantics, not domain-agnostic modeling
    substrate.
- **Surface:** `ClaimLifecycle` and `ClaimLifecycleTransition` from
  `@beep/shared-domain/values/ClaimLifecycle`.
- **Runtime limits:** no live Layers; pure value objects only. The slice that uses
  a transition decides whether it is legal.
- **Removal trigger:** retire when one vertical takes sole ownership of the
  lifecycle, or when another shared contract replaces it.

## Development

```bash
bun run check
bun run test
bun run lint
```

## License

MIT

## Contributor boundaries

Brand `EntityIdValue` under `src/identity/` and preserve existing brand and identity strings. Decode with the free functions in `effect/Schema`. Keep shared values pure and driver-neutral.
