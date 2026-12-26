# @beep/annotation

Standoff annotation documents over one text capture.

`@beep/annotation` owns the L2 layer of the knowledge stack: what was read in a text, kept apart from who read it.
A document names one capture (`@beep/text` `SourceTextIdentity`), keeps an anchors table of verified receipts keyed
by occurrence id, an annotations table keyed by content id, and attribution keyed by content id with one generation
per activity. The package holds the ids, the target set, the generation record and the kind-independent view of a
document. It defines no service.

## Consumers

- `@beep/epistemics`: a claim cites annotations by `AnnotationId` and reads them through an `AnnotationDocumentView`.

## Claims and their laws

Each claim below has a row id, and a test titled with that id under `test/`.

| Claim | Ledger row | Test |
| --- | --- | --- |
| A target set is non-empty and has one encoded form, so it ignores target order and duplication. | `L2-2` | `test/AnnotationId.laws.test.ts` |
| A generation names its run, content and activity, and states a time only when the producer did. | `L2-3` | `test/Generation.laws.test.ts` |

## Canonical imports

```ts
import type { AnnotationDocumentView } from "@beep/annotation/AnnotationDocument"
import { AnnotationId, AnnotationTargets, RunEntityId } from "@beep/annotation/AnnotationId"
import { Generation } from "@beep/annotation/Generation"
```

## Development

```bash
bun run --filter=@beep/annotation check
bun run --filter=@beep/annotation test
bun run --filter=@beep/annotation lint
```

Tests import package source through `@beep/annotation` or other `@beep/*` aliases. Use relative imports only for
local helpers, fixtures, and snapshots.

## License

MIT
