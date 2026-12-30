# @beep/repo-cli-kit

Repo-specific CLI helpers shared by the beep command tools: JSON and text codecs, process steps, artifacts, systemd units, package-script policy and the shared entry path.

The package is private to this repository.

## Usage

The root entry exports nothing; import the module you need by its path:

```ts
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json"
import { runCaptured } from "@beep/repo-cli-kit/process/StepExec"
```

| Directory | Holds |
| --- | --- |
| `cli/` | flags, JSON and JSONC output, stdout and stdin, filesystem guards, timing, failure rendering, run modes and Turbo cache environment |
| `schema/` | JSON and text codecs, positive-integer schemas, the opaque defect wrapper |
| `process/` | captured child-process steps with output bounds and deadlines |
| `artifacts/` | artifact reads and writes |
| `systemd/` | unit paths and the Bun path a unit runs |
| `package-scripts/` | the generated package-script policy |
| `tsmorph/` | ts-morph project factories, JSDoc readers and the owner resolver |
| `stats/` | nearest-rank percentiles |
| root modules | CODEOWNERS matching, lenient manifest reads, path containment, workspace globs and whole-token matching |

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Integration test
bun run test:integration

# Lint
bun run lint:fix
```

Unit tests stay outside `test/integration`; package integration tests live under `test/integration` and use `bun run test:integration`. Tests import package source through `@beep/repo-cli-kit` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT

## Contributor boundaries

Import helpers through `@beep/repo-cli-kit/<dir>/<Module>`. The root entry is empty.

## Console and JSON writes

A queued line stays in flight until its last chunk settles. Bun can run a write
callback before the write returns. The writer records that result and advances
in a loop so stack depth stays bounded for both long lines and long queues.
A late or duplicate callback cannot advance another chunk. JSON output stops
at the first failed chunk.

Console and JSON writers share the first failure for each stream. If JSON
reports a broken pipe while a console chunk is pending, a subsequent failure
of that chunk increments the dropped line count without emitting another marker.
