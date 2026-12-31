# Runner declaration checks

At `84bd5e9dcec`, stripping internal declarations left an empty module in
`alchemy-aws-extras/dist/internal/ExtrasResource.d.ts`. Four resource declarations
still referenced the missing interface. A consumer importing the type from the
emitted module failed with TS2305. Both corrected builds compile the same probe.

| Package | Declaration files | Previously changed by stripping | Unit tests passed |
| --- | ---: | ---: | ---: |
| @beep/alchemy-aws-extras | 12 | 2 | 21 |
| @beep/alchemy-github-runners | 40 | 9 | 135 |
| @beep/infra-ci-runners | 21 | 1 | 141 |

Run `tsrs -p tsconfig.json --emitDeclarationOnly --removeComments --declarationMap false`
in each package. Specify separate `--outDir` and `--tsBuildInfoFile` values for
each revision and each setting of `--stripInternal`. Both corrected outputs
match the original unstripped declarations byte for byte.

Place this probe beside the emitted AWS helper declarations. Compile it with
`tsc --ignoreConfig --noEmit --skipLibCheck --module esnext --moduleResolution bundler --strict probe.ts`.
It checks that the interface exists and the launch template exposes its reference method.

```ts
import type { ExtrasResource } from "./internal/ExtrasResource.js"
import { RunnerLaunchTemplate } from "./RunnerLaunchTemplate.js"

type HasRef = ExtrasResource<RunnerLaunchTemplate>["ref"]
const ref: HasRef = RunnerLaunchTemplate.ref
ref("probe")
```

Run `bun packages/tooling/infra/ci-runners/fleet-pool-caps.ts` to check the CLI
projection against its generator. Restoring the previous declaration version
tag in the generated file produced a `beep/declaration-tags` error. Regeneration
changed only the comment. No infrastructure deployment was part of these checks.
