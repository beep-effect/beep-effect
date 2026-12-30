# @beep/matters-contract

Intake uses this contract to resolve a reference against a practice graph bundle.

## Use

```ts
import { PracticeKgMatterLookupRequest } from "@beep/matters-contract"

const request = PracticeKgMatterLookupRequest.make({ reference: "11111.20001US01" })
```

## Boundaries

The system lookup runs before a principal is known. A match supplies evidence
and never grants access. Principal-facing tools must check the matter wall.
Keep ambiguous results intact and distinguish a missing match from a failed lookup.
The service key and error tag remain compatible with the original graph provider.

## Verify

Run `bun run test` in this package for synthetic lookup and compatibility checks.
