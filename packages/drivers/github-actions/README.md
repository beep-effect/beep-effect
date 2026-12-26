# @beep/github-actions

The GitHub Actions runner for [Effect](https://effect.website) v4: the environment a step executes inside, and the files and commands it publishes through. `ActionEnvironment` reads the `GITHUB_*` and `RUNNER_*` variables and the webhook payload. `ActionOutputs` writes step outputs, exported variables, `PATH` additions and the job summary, and emits log masks and failure annotations. There is no `@actions/*` dependency.

## Usage

```ts
import { ActionOutputs } from "@beep/github-actions";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const program = Effect.gen(function* () {
  const outputs = yield* ActionOutputs;
  yield* outputs.set("version", "1.2.3");
  yield* outputs.setJson("packages", ["a", "b"], S.Array(S.String));
  yield* outputs.summary("## Results\n");
});
console.log(Effect.isEffect(program)) // true
```

### Typed failures

- `ActionEnvironmentError` has a `reason`: `missing` when a variable is absent or empty, `malformed` when it is present but unusable.
- `ActionOutputError` is a union with one class per failure: `RunnerFileUnavailableError`, `RunnerFileWriteError`, `InvalidOutputNameError`, `OutputEncodeError` and `DetachedOutputError`.

### Testing

`ActionEnvironment.layerTest(overrides?, payload?)` seeds the `GITHUB_*`/`RUNNER_*` variables and serves the webhook payload directly. `ActionOutputs.layerTest(overrides?)` dies loudly on a member the suite did not stub, and `ActionOutputs.recording()` journals every write:

```ts
import { ActionEnvironment } from "@beep/github-actions";
import * as Layer from "effect/Layer";

const layer = ActionEnvironment.layerTest(
  { GITHUB_EVENT_NAME: "pull_request" },
  { pull_request: { number: 42 } },
);
console.log(Layer.isLayer(layer)) // true
```

```ts
import { ActionOutputs } from "@beep/github-actions";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";

const TestOutputs = ActionOutputs.layerTest({
  set: dual(2, (_name: string, _value: string) => Effect.void),
});
console.log(Layer.isLayer(TestOutputs)) // true
```

## Features

- `ActionEnvironment` — the fiber-local `GITHUB_*`/`RUNNER_*` context, read once from `process.env`, and the event payload.
- `ActionOutputs` — step outputs, JSON outputs, the job summary, exported variables, `PATH` additions, failure annotations and log masking. `ActionOutputs.layerDetached` is the variant for a worker whose stdout no runner reads: it never writes a secret and fails typed on every runner file.

## Named importers

- `@beep/repo-cli` — the `ci` commands publish their runner files through `ActionOutputs`
  (`commands/Ci/CiRunnerOutputs.ts` seeds `ActionEnvironment` from the current `ConfigProvider`): `ci job-env`
  exports `GITHUB_ENV` entries, `ci admission` publishes its four step outputs, and `ci append-turbo-summary`,
  `ci rerun-runner-loss` and `ci runner-resources` append to the job summary.

## Development

```sh
# from the repository root
bun run beep quality package-verify @beep/github-actions

# from packages/drivers/github-actions
bun run check
bun run test            # Bun (the package test runner)
bunx vitest run         # Node
```

## Port notes

### Attribution

- Upstream package: `@effected/github-actions` 0.20.0
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` (~/YeeBois/references/effect/effected)
- License: [LICENSE](./LICENSE) (beep-effect notice plus the verbatim upstream MIT notice)

[KNOWLEDGE.md](./KNOWLEDGE.md) carries the upstream design notes for these two services.

### Deviations

- Environment lookups use own properties, so a prototype name cannot appear present or shadow a configured string. (test/ActionEnvironment.test.ts)
- The live and recording `addPath` reject CR or LF with `InvalidOutputNameError` before anything is written. (test/ActionOutputs.test.ts)
- `heredocBlock` takes an optional `lineEnding`; `ActionOutputs` uses CRLF on Windows and LF elsewhere and leaves payload bytes unchanged. (test/runnerFile.test.ts, test/ActionOutputs.test.ts)
- `RunnerContext` and `RecordedOutput` are branded `S.Opaque` schemas with an `Encoded` companion.
- The reachability and ambient-read suites read `src` through a raw-glob walker over `@beep/test-utils/ImportGraph`, so they touch no filesystem and run under Bun.

## License

[MIT](LICENSE)
