# Vercel resource constructor declarations

At `f4dada9427a`, enabling `stripInternal` removed `DeclaredResource` from
`internal/resource.d.ts`. Three public declarations still imported the type.
A direct import of the missing type failed with TS2305. With library checking
skipped, a consumer could pass numeric resource IDs to all three constructors.

## Reproduction

In `packages/tooling/library/alchemy-vercel`, build each revision twice with
`tsrs -p tsconfig.json --emitDeclarationOnly --removeComments --declarationMap false`.
Set `--stripInternal` to false and true, using distinct output directories and
build info files. Save this probe as `probe.ts` beside each emitted index.

```ts
import { Domain, Project, EnvVar } from "./index.js"

Domain(123)
Project(123)
EnvVar(123)
```

Run `tsc --ignoreConfig --noEmit --skipLibCheck --module esnext --moduleResolution bundler --strict probe.ts`.
The original ordinary build rejected all three calls with TS2345. The original
stripped build accepted all three. Both corrected builds rejected all three,
and all eight emitted declaration files in each matched the original ordinary
build byte for byte. The package export map still excludes internal paths.
