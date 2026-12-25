# What to raise

Read only the finished change.

- Raise a place where one Effect export replaces several calls or hand-written code, or where a newer export does the job better.
- Open the installed Effect types before you name an export.
- Give the exact lines, the replacement as code, and one sentence of reason.
- The replacement must behave the same, including on empty input, missing values, NaN and errors. If it does not, say so.
- Leave out matters of taste, and anything the type check or a repository check already reports.
- Leave the longer form where a comment says it is deliberate.
- If there is nothing to raise, say nothing.

# What beep-effect wants

- Offer a `@beep` helper only where the package already depends on it. Never in `packages/ecosystem` source.
- Offer `unstable` and `experimental` exports too.
- `// decision: <name>` marks a deliberate choice, explained in the package's `decisions` folder. Read that first.
- For object fields that may be missing, spread `O.getSomesStruct({ a, b })` from `@beep/utils`, not `R.getSomes({ a, b })`.
- Do not offer `O.match` for `O.map` followed by `O.getOrElse`, or `A.filterMap` for `A.getSomes(A.map(xs, f))`.
- Never pass `yield* x` itself as an argument. Bind it first: `const rows = yield* list`, then `yield* Effect.fromOption(A.findFirst(rows, p), () => error)`.
- `Effect.all` and `Effect.forEach` need `concurrency` written out: `1` runs one at a time.
- Where `x` has `.pipe`, write `x.pipe(f, g)`, not `g(f(x))`. Decoders stay nested: `S.decodeUnknownEffect(S.fromJsonString(X))`.
- Do not call `Effect.provide` with a layer outside an entry point. If an export needs another service, say so.
- `S.decodeUnknownSync` and the other `Sync` forms fail the type check.
- Import from a module's own path (`effect/http/HttpClient`), never from `effect` or `effect/http`.
- Outside tests, use `@beep/yaml`, `@beep/toml`, `@beep/jsonc` and `@beep/csv`, not Effect's modules.
- Outside tests, a named set of strings is `LiteralKit(["a", "b"])` from `@beep/schema`. Keep `S.Literals` for unnamed sets.
- For a union made with `S.TaggedUnion` or `S.toTaggedUnion`, use its own `.match` and `.guards`, not `Match.valueTags` or `P.isTagged`.
- Plain data is `S.Opaque` over `S.Struct`. Offer `S.Class` only for methods or `.extend`.
- Never write `S.optional`, `S.withDecodingDefault` or `S.OptionFromOptional`. Use the same name with `Key` added.
