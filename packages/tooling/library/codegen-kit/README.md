# @beep/codegen-kit

`@beep/codegen-kit` checks that committed generated TypeScript modules still match what their generator renders.

A package generator renders its modules in memory and passes them to `CodegenKit.checkModules`. The check formats each module with the repository's Oxfmt configuration, compares it with the committed file, and writes nothing to that file. When a module is missing or changed, it prints a unified diff for each one and fails once with `CodegenDriftError`, which lists a report for every module.

## Use

```ts
import { CodegenKit, GeneratedModule } from "@beep/codegen-kit"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const check = Effect.gen(function* () {
  const kit = yield* CodegenKit
  return yield* kit.checkModules([
    GeneratedModule.make({ path: "src/Example.ts", content: "export const answer = 42;\n" })
  ])
})

export const program = check.pipe(Effect.provide(CodegenKit.layer().pipe(Layer.provide(NodeServices.layer))))
```

## Failures

- `CodegenDriftError`: at least one module is missing or changed.
- `CodegenFormatError`: Oxfmt or `diff` failed.
- `CodegenReadError`: a committed module could not be read.

## Development

```bash
bun run beep:check
bunx --bun vitest run --pool=threads --maxWorkers=1
bun run beep:lint
```

Tests import package source through `@beep/codegen-kit`. Relative test imports are reserved for local helpers, fixtures, and snapshots.

## License

MIT

## Contributor boundaries

- A check never writes to the generated file or creates its directory.
- Format with the repository's Oxfmt configuration, so a check agrees with the committed format.
- Report every missing and changed module in one failure.
- Use `ChildProcessSpawner` with `node_modules/.bin/oxfmt`; do not add runtime formatter downloads.
