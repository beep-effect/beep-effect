# Effect

## Choose the smallest return type that carries the result

| Situation | Representation |
| --- | --- |
| Total deterministic calculation | A value |
| An expected absence | `Option` |
| A pure check with a reason for rejection | `Result` |
| I/O, a service requirement, a clock or cancellation | `Effect` |
| A sequence consumed over time | `Stream` with explicit resource ownership |

Read [imports](effect-imports.md) and [schema design](schema-first.md) first.
Search the installed modules before adding a helper. Use the
[module index](../../.claude/skills/effect-first-development/references/module-index/README.md)
or `bun run beep effect-idioms lookup <need>`.

## Pure operations

- Use `A`, `R`, `Str`, `HashMap` and `HashSet`. Use `A.sort` with an explicit
  `Order` so ordering leaves the input intact. Avoid native collections and
  dates in domain logic. Oxlint enforces restricted globals and properties.
- Use `P` for runtime guards and `S.is` for schema constraints. Keep unknown
  inputs unknown until decoded. Never use `any`, type assertions, non-null
  assertions or `@ts-ignore` to make an invalid state appear valid.
- Dispatch finite variants with schema `.match` or `Match.tagsExhaustive`.
  Use `A.match` for empty versus nonempty collections and `Bool.match` for
  booleans. Avoid switches and chains of type checks.
- Compare domain values by schema equivalence. String coercion loses type
  distinctions. Use the schema codec for deterministic conversions.
- Pass a helper directly where its parameters match. Compose unary functions
  with `flow` and pass a value through steps with `pipe`. Prefer existing
  thunks to identical closures. Make reusable combinators dual when both
  data-first and data-last calls are useful.

## Services and composition

Define the consumer's operations before choosing the adapter. A port such
as [matter lookup](../../packages/law-practice/use-cases/src/PracticeKg.matter-lookup.ts)
exposes domain requests and outcomes. Keep client setup and transport errors
in the implementation. Define the service with `Context.Service` and supply
it through a Layer. Preserve the operation signature in accessors.

Build the graph at the app boundary. Supply the same Layer value to share
its memoized instance. Choose a fresh Layer only for intentional isolation,
for example independent test stores. Avoid global clients and hidden runtime
execution. A test should be able to provide a different adapter without
changing business logic.

Use `Effect.fn` for reusable generator functions. Use `Effect.fnUntraced`
when a helper needs no span. Keep `Effect.gen` for one-off values.
`beep/no-direct-effect-gen-return` catches functions that rebuild the generator
without the function constructor.

## Time, I/O and lifetime

- Ask `Clock` and `Random` for changing values. Represent intervals with
  `Duration`. Keep the practice time zone explicit when deriving a local day.
- Obtain `FileSystem` and `Path` as services. Build requests with Effect HTTP
  request, header, body and URL parameter modules. Provide a platform client
  at the edge. Keep native fetch and path operations out of runtime code.
- Lift fallible promises with `Effect.tryPromise` and pure failures with
  `Effect.fromResult`. Preserve cancellation where the client accepts a signal.
- Acquire and release resources in a scope. Register cleanup when acquiring
  a handle so interruption and early failure also release it. Consume a stream
  before closing the resource that backs it.
- Use structured concurrency. Scope child fibers to their owner and choose
  an explicit concurrency limit for parallel traversal. Account for shared
  connections and upstream rate limits. Test interruption during work.
- Express retry limits and delay with `Schedule`. Retry transient failures
  only when repeating the operation is safe. A timeout on a write leaves its
  outcome uncertain. Reconcile before trying again.
- Model expiration with `Effect.timeoutOption` or `Effect.timeoutOrElse`.
  Distinguish timeout from a successful empty result if the caller needs to act.

Run effects only at an entry point or through the test runner. The platform
runtime owns signals and exit status. Translate expected failures at the
[boundary](errors.md). Keep observability [safe](config-and-logs.md).

## Review

Check Fallow's `health` settings in `.fallowrc.jsonc`. Split a function at a
real decision or data boundary. Every suppression needs a reason after `--`.
For genuinely complex code use a threshold override with its reason and review
date. The numbers live in configuration. Run focused tests and type checks
before claiming behavioral equivalence.
