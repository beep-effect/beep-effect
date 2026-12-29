# @beep/github-commands

The GitHub Actions workflow-command grammar as pure functions: render a command with the runner's escaping, and neutralize text so the runner cannot read it as one. Strings in, strings out. There is no service, layer, platform or IO; the only runtime dependencies are `effect` (string and array helpers, the `AnnotationProperties` schema) and `@beep/identity/Root` (schema identifiers under `@beep/github-commands/*`, minted from a package-local identity leaf rather than the identity registry).

## Why

The runner reads every line a step writes, and a line it recognises as a command does what the command says: `::add-mask::` redacts, `::error::` raises an annotation, `::stop-commands::` turns processing off. Text a program did not write itself, such as an error message or a file name, can therefore carry a command. The runner has two parsers, so "starts with `::`" is only half the rule: the legacy one finds `##[` anywhere in a line.

This package is the rule written once. `WorkflowCommand` builds the commands you mean to write, with the escaping the protocol needs. `CommandNeutralizer` defangs the text you did not mean as one.

## Usage

```ts
import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer";
import { WorkflowCommand } from "@beep/github-commands/WorkflowCommand";

WorkflowCommand.error("build failed", { file: "src/main.ts", startLine: 12 });
// "::error file=src/main.ts,line=12::build failed"

WorkflowCommand.warning("deprecated: 50% of calls\nuse v2", { title: "API: v1" });
// "::warning title=API%3A v1::deprecated: 50%25 of calls%0Ause v2"

CommandNeutralizer.text("prefix ##[add-mask]secret\n::error::x");
// a zero-width space inside the ##[ and before the ::, so neither parser reads a command
```

Each module is its own entry point, and the package has no root entry point: `@beep/github-commands` on its own does not resolve, and neither does anything under `@beep/github-commands/internal/`.

| Entry point | Exports |
| --- | --- |
| `@beep/github-commands/CommandNeutralizer` | `CommandNeutralizer` |
| `@beep/github-commands/WorkflowCommand` | `AnnotationProperties`, `WorkflowCommand` |

- **`WorkflowCommand`**: `render(name, properties, message)` and the `debug`, `notice`, `warning`, `error`, `group`, `endGroup` and `addMask` helpers. Annotation properties use readable names (`startLine`, `startColumn`) and go out as the wire's (`line`, `col`). The message escapes `%`, CR and LF; a property value also escapes `:` and `,`; the `%` goes first so an escape is never escaped twice.
- **`AnnotationProperties`**: the `effect/Schema` struct for annotation properties (`title`, `file`, `startLine`, `endLine`, `startColumn`, `endColumn`), for callers that decode annotation input at a boundary. The command helpers stay structural and do not decode.
- **`CommandNeutralizer`**: `lines(text)` and `text(text)`. A bare `##` is left alone, so a markdown heading is unharmed. It splits at CR, LF and CRLF as the runner does, and it is idempotent: neutralizing twice changes nothing.

## Development

From the repository root:

```sh
bun run beep quality package-verify @beep/github-commands
```

From the package directory: `bun run check`, `bun run lint`, `bun run test` and `bun run test:integration`.

## Reference material

- Upstream, [`@effected/github-actions`](https://www.npmjs.com/package/@effected/github-actions) re-exports `WorkflowCommand`, and [`@effected/cli`](https://www.npmjs.com/package/@effected/cli) neutralizes its output through `CommandNeutralizer` whenever the runner is GitHub Actions.
- The upstream guide and API reference are at [effected.spencerbeg.gs/github-commands](https://effected.spencerbeg.gs/github-commands). The generated API reference for this package is under [`docs/modules`](./docs/modules).

## Provenance

Ported from upstream [`@effected/github-commands`](https://www.npmjs.com/package/@effected/github-commands) (MIT, C. Spencer Beggs) through the beep-effect effected port, then promoted from the scratchpad kit into this workspace package. The package [LICENSE](./LICENSE) carries both the beep-effect and the upstream copyright notices.

## License

[MIT](./LICENSE)

## Port notes

### Attribution

- Upstream package: `@effected/github-commands` 0.1.0
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` (`$HOME/YeeBois/references/effect/effected`)
- License: [LICENSE](./LICENSE) (verbatim upstream MIT notice)
- Vendored-engine notices: none found in source headers.

### Added exports

None.

### Deviations

One entry per class of change (law- or ruling-forced) and one per behavioural divergence; the full test, upstream behaviour, ported behaviour and reason are on the module's ledger row.

- **native-runtime** — WorkflowCommand.render replaces upstream Object.entries with R.toEntries, whose key snapshot retains a sibling property hidden by an earlier getter. (packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:52 (property rendering; getter/enumerability edge has no pinning test))
- **schema-first** — The erased upstream AnnotationProperties interface becomes an exported S.Struct runtime schema and derived type, while command helpers keep structural inputs. (packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:9, packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:27, packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:38)
- **numeric-domains** — The annotation schema uses S.Finite for four coordinates where upstream had unchecked number fields, while structural command helpers still render non-finite inputs. (packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:9, packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:27, packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:38)
- **identity-annotations** — AnnotationProperties and its six fields gain @beep/identity $I annotations absent from upstream. (module suite packages/foundation/modeling/github-commands/test/**)
- **effect-first** — WorkflowCommand and CommandNeutralizer replace upstream native string/array helpers with Effect helpers and flow/pipe while preserving escaping and line splitting. (packages/foundation/modeling/github-commands/test/WorkflowCommand.test.ts:59/:74/:78/:86; packages/foundation/modeling/github-commands/test/CommandNeutralizer.test.ts:70/:78/:85/:90)
- **upstream-bug** — CommandNeutralizer preserves quiet BOM-prefixed lines that upstream unnecessarily modified, using the exact runner whitespace set. (packages/foundation/modeling/github-commands/test/CommandNeutralizer.test.ts:19, packages/foundation/modeling/github-commands/test/CommandNeutralizer.test.ts:26)

### Dependency backlog

None.
