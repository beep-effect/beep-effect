# @beep/intake-contract

Intake readers use the same message key and status vocabulary as the Docket query.

## Use

```ts
import { IntakeStatus, IntakeStatusRequest } from "@beep/intake-contract"
import * as S from "effect/Schema"

const request = IntakeStatusRequest.make({ messageId: "Provider/A:001" })
const status = S.decodeUnknownSync(IntakeStatus)("retry")
```

## Boundaries

The host authorizes the read. The contract preserves nonempty provider keys
verbatim. Intake Domain owns settlement, retries and the message stream.

## Verify

Run `bun run beep:test` here to check all five labels and malformed requests.
The fixtures use synthetic identifiers and require no provider access.
