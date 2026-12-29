# Review contract

Review hosts and the batch model share one judgment encoding.

## Use

```ts
import * as S from "effect/Schema"
import { Judgment } from "@beep/review-contract"

const decode = S.decodeUnknownEffect(Judgment)
decode({ itemId: "x", batchId: "A", verdict: "right", recordedAt: 200 })
```

## Boundaries

The host supplies UTC epoch milliseconds. Omit absent notes. A batch ID
must already be trimmed. The Review aggregate assigns revisions and enforces
locks. Decoding a judgment grants no authority to record it.

## Verify

Run `bun run beep:test` here for offline round trips and rejection cases.
