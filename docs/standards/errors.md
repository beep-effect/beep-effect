# Failures and recovery

A caller that can act on a failure needs a typed reason. A driver classifies
a vendor failure. An adapter maps that reason into the port's vocabulary.
A use case exposes only outcomes its consumer understands. At the protocol
edge translate each outcome once into a response safe to disclose.

Foundation packages write no `throw`. Bad input follows the typed channel
so the caller can recover. The existing [identity defect boundary](../../packages/foundation/modeling/identity/src/Defect.ts)
is reserved for invalid module construction and impossible states.
Never send input failures there.

Use `S.TaggedError` for expected errors, with a stable tag and the minimum
fields needed for recovery. Avoid native errors in production source.
Use `Effect.try` for a synchronous foreign call that can throw and
`Effect.tryPromise` for a rejected promise. Preserve a cause internally
when needed. Never forward a vendor diagnostic directly to a caller.

## Close the protocol boundary

An explicit return type with no error channel makes an untranslated action
error a compile failure. This illustrative review handler maps a missing item,
denial and a failed write separately. Enforce authorization before revealing
whether a protected record exists.

```ts
import * as S from "effect/Schema";
import * as Effect from "effect/Effect";

class ReviewMissing extends S.TaggedError<ReviewMissing, { readonly brand: unique symbol }>()("ReviewMissing", {}) {}
class ReviewDenied extends S.TaggedError<ReviewDenied, { readonly brand: unique symbol }>()("ReviewDenied", {}) {}
class VerdictWriteFailed extends S.TaggedError<VerdictWriteFailed, { readonly brand: unique symbol }>()("VerdictWriteFailed", {}) {}
declare const service: { readonly record: () => Effect.Effect<void, ReviewMissing | ReviewDenied | VerdictWriteFailed> };
const ProblemDetail = S.Struct({ status: S.Int, type: S.String });

const handler = Effect.fn("review.record")(
  function* (): Effect.fn.Return<void | typeof ProblemDetail.Type> {
    return yield* service.record().pipe(
      Effect.catchTags({
        ReviewMissing: () => Effect.succeed(ProblemDetail.make({ status: 404, type: "missing" })),
        ReviewDenied: () => Effect.succeed(ProblemDetail.make({ status: 403, type: "denied" })),
        VerdictWriteFailed: () => Effect.succeed(ProblemDetail.make({ status: 503, type: "unavailable" }))
      })
    )
  }
)
```

## Recover only where a fallback is valid

Use `catchTag` or `catchFilter` for the exact recoverable case. Here the field
is a fixed schema label. Only this optional display value can use a default.
A network failure stays visible to the caller.

```ts
import * as Effect from "effect/Effect"
import * as Console from "effect/Console"

declare const complexOperation: (input: string) => Effect.Effect<string, { readonly _tag: "ValidationError"; readonly field: "fixture" } | { readonly _tag: "NetworkError"; readonly status: number }>;

const handleSpecificErrors = (input: string) =>
  complexOperation(input).pipe(
    Effect.catchTag("ValidationError", (error) =>
      Console.log(`Validation failed for field: ${error.field}`).pipe(Effect.as("default value"))
    )
  )
```

Use cause-level handling at an outer boundary that owns shutdown or reporting.
Preserve interruption. Treat defects as bugs. Log only safe classifications
and counts. Test every public case, an unexpected failure and cancellation.
