# Review contract

Review hosts and the batch model share one judgment encoding. Producer hosts
use `SubmitQuestion` to validate evidence and choices before submission.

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

`ReviewSubmission` accepts ordered batches. Keep the original item IDs on
retry because a store failure can follow a partial write. A successful receipt
lists any items held for repair. Only the receiving host can repair them.
The docket and conversation identify context. Check access independently
before displaying evidence or accepting an answer.

## Verify

Run `bun run beep:test` here for offline round trips and rejection cases.
