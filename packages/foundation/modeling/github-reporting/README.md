# @beep/github-reporting

An escaping-safe GitHub-flavored Markdown writer for pull request comments, check-run summaries and job summaries. Nothing here talks to GitHub.

## Why this package

Joining strings breaks a document: a cell carrying `>=1 || <2` shifts every column after it. The writer serializes through `@beep/markdown`, so pipes, fences and brackets are escaped by the serializer.

It is a separate modeling package rather than a subpath of the GitHub Actions driver, because it is a pure text model with no driver edge and repo-cli's CI summaries must not link a runner runtime.

Runtime dependencies: `effect` v4 and the workspace packages `@beep/identity`, `@beep/schema`, `@beep/utils` and `@beep/markdown`.

## Usage

```ts
import { GitHubMarkdown } from "@beep/github-reporting/GitHubMarkdown";
import * as S from "effect/Schema";

const Row = S.Struct({
  name: S.String.annotate({ title: "Check" }),
  detail: S.String,
});

console.log(GitHubMarkdown.tableFor(Row).render([{ name: "build", detail: "clean" }]));
// | Check | detail |
// | --- | --- |
// | build | clean |
```

`tableFor` takes the table's shape from a row schema. Column order is field declaration order, and each header is the field's `title` annotation. Each cell is the field's encoded form, so a typed field projects through its own codec. A row is an object rather than a positional array, so it cannot transpose columns. `table`, `heading`, `link`, `code`, `codeBlock`, `list`, `details` and `raw` cover the rest; every member takes pre-rendered markdown and returns a string.

## Features

- `GitHubMarkdown` (`@beep/github-reporting/GitHubMarkdown`, also on the root): `table`, `tableFor(schema)`, `heading`, `link`, `code`, `codeBlock`, `list`, `details` and `raw`, with the `GitHubHeadingDepth` domain, the `GitHubListOptions` record and the schema-table types.
- `GitHubListOptions` is a branded `S.Opaque` schema built with `GitHubListOptions.make`.

## Development

```bash
# from the repository root
bun run beep quality package-verify @beep/github-reporting

# from packages/foundation/modeling/github-reporting
bun run check
bun run lint
bun run test
bun run docgen
```

Tests live in `test/` and import package source through `@beep/github-reporting/<Module>` aliases; shared helpers are in `test/support/`. `test/reachability.test.ts` walks the runtime import graph and pins what the writer reaches. `test/GitHubMarkdown.gfm.test.ts` is a GFM HTML differential against micromark with `micromark-extension-gfm`, and `test/GitHubMarkdown.admission.test.ts` is a fixed-seed growth guard that counts node admissions instead of timing them: it spies on the writer's internal `admission.admit` seam (`src/internal/admission.ts`) and pins exactly 30 per row at 5k and 10k rows, with a quadratic-builder negative control. `KNOWLEDGE.md` carries the upstream notes on the writer verbatim.

## Provenance

Ported from the reporting suite of upstream `@effected/github-actions` (MIT, C. Spencer Beggs) through the effected port, which landed it in the scratchpad module `scratchpad/effected/github-actions` (last held at `6964eeb85b28da7cf38913b041242d0467e94abf`), and was then promoted into this package. The promotion moved the source to `src/` and its tests to `test/`, and renamed the schema identities from `@beep/scratchpad/effected/github-actions/<Name>` to `@beep/github-reporting/<Name>`. It also made the changes listed under Deviations.

### Attribution

- Upstream package: `@effected/github-actions` 0.20.0 (module `GitHubMarkdown`)
- Upstream commit: `af7566a9da2eff169cb74955efcc5ede1e5de9f8` (`~/YeeBois/references/effect/effected`)
- License: [LICENSE](./LICENSE) (MIT; beep-effect and upstream notices)

### Added exports

None.

### Deviations

One entry per class of change (law- or ruling-forced) and one per behavioural divergence. Test paths are relative to `test/`.

Promotion (wave 3-1):

- **optional semantics** — `GitHubListOptions.ordered` is an exact optional key (`S.optionalKey`, EF-40), a deliberate deviation from upstream, which accepts an explicit `undefined`: omit the key instead (`GitHubMarkdown.test.ts` pins the rejection).
- **effect-string** — string, array and record operations go through `effect/String`, `effect/Array` and `effect/Record` (`preferEffectString` and friends at error). Indexed reads use `A.get` with an explicit default, not `?? ""`.

Carried from the port (the lab ledger rows hold the full upstream and port behaviour):

- **upstream-bug** — direct and schema-derived tables normalize CRLF, CR and LF to `<br>`, preserving row and column relationships (`GitHubMarkdown.test.ts`).
- **upstream-bug** — unmatched unescaped brackets are escaped before link construction, preserving the whole label and its supported emphasis, balanced brackets, escapes and complete code spans (`GitHubMarkdown.test.ts`).
- **upstream-bug** — the label writer adds one balancing backslash to an odd trailing run and preserves even runs and existing inline markup (`GitHubMarkdown.test.ts`).
- **upstream-bug** — list items normalize CRLF and bare CR to LF before serialization, so continuation text stays in one item (`GitHubMarkdown.test.ts`).
- **upstream-bug** — heading text normalizes all three line endings to inline `<br>`, keeping the text within one heading (`GitHubMarkdown.test.ts`).

### Dependency backlog

None.

## License

[MIT](LICENSE). The package `LICENSE` carries both copyright notices: beep-effect and the upstream author, C. Spencer Beggs.
