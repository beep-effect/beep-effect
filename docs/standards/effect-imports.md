# Effect imports

Use the dedicated public leaf for each module in source, tests, JSDoc and
Markdown. Root and nested barrels hide the actual dependency.
Oxlint checks `no-restricted-imports` and `beep/no-effect-barrel-reference`.

```ts
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { flow, identity, pipe } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as HttpClient from "effect/http/HttpClient"
```

Use these aliases consistently. Derive other namespace names from the leaf.
## Schema concept imports

For workspace concepts, import the public subpath, for example
`import * as LocalDate from "@beep/schema/LocalDate"`. Keep the concept's
implementation files private.

Check the installed package exports and the reference source under
`.repos/effect` before changing a path. A module marked `@stability unstable`
is available for production use. Review its API on upgrade.

## Retired paths

| Retired | Current |
| --- | --- |
| `effect/unstable/<m>` | `effect/<m>` |
| `effect/unstable/httpapi` | `effect/http-api` followed by the public leaf |
| `effect/Crypto` | `effect/crypto/<Family>`, such as `effect/crypto/Digest` |

Use `effect/Arbitrary` for arbitrary generation. Keep retired paths and their
heading fragments out of tracked text except for this mapping, vendor patch
context and historical secret-scan fingerprints.
