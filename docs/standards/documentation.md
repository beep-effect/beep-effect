# Documentation

## Package pages

Open with purpose and the consumer. Under **Use**, give one working entry
point. Under **Boundaries**, name the owner, safety limits and stable formats.
Under **Verify**, give the smallest useful check and state what requires live
access. Prefer public imports to long export inventories. Aim for 30 lines.
Keep operational procedures in [runbooks](../runbooks/).

## Exported API

Document public exports in package and app source. Explain what the caller
can rely on in one lead paragraph. Keep a lead in one place. For an annotated
schema or class, use the description in `$I.annote*`. Same-name type aliases,
interfaces, namespaces, their `Encoded` types and re-exports inherit it.
Improve the annotation when necessary. Add separate details only when they
teach something else.

Write these sections in order, skipping any that add nothing.

1. `**When to use**` begins with Use to, Use when, Use as or Use with.
2. `**Details**` describes semantics the signature cannot show.
3. `**Gotchas**` covers limits, failure modes and surprising behavior.
4. `**Example** (Title)` shows an observable result. Use a distinct title for
   each example and exactly one fenced TypeScript block per example.

Every value export needs an example. Pure types need useful prose and may
include an example. Keep examples last, before the tags. The root lint rule
`beep/examples-last` rejects body text after a completed example, including
in test kits and internal tooling. No standalone code
fences in an API block. Use [leaf imports](effect-imports.md), real values
and explicit outcomes. Avoid assertions of type, `any`, declarations without
implementations and empty generators. Fix an example that fails to compile.

Use only `@category`, `@see`, `@deprecated` and `@default` on declarations.
The `beep/declaration-tags` override in the
[documentation lint config](../../.oxlintrc.docs.json) lists the packages
that enforce this rule. Explain parameters, results and failure cases in prose and
examples. A leading `@packageDocumentation` block may retain module metadata.
Before removing visibility tags, enforce the package boundary and compare
emitted declarations. Keep verified release history in release records.

The following order applies to packages still awaiting migration.

Use the following tag order. Omit tags that add nothing beyond the signature.
End with a canonical `@category` and `@since 0.0.0`.

- `@typeParam`, `@param`, `@returns`, `@throws`, `@effects`
- `@precondition`, `@postcondition`, `@invariant`
- `@deprecated` with a replacement, `@defaultValue`, `@see` with a purpose
- Visibility or stability tags, then category and version

Keep types in the signature. Use a dash after parameter names only.
Use titled examples and prose sections in place of legacy example and
remarks tags. Avoid module and template tags.

## Comments and decisions

No free prose comments in TypeScript or JavaScript, including tests and
tooling. No JSDoc on private declarations. Express intent in a name, type,
schema annotation, test title or assertion. Preserve directive tokens and
give a one-line reason. Oxlint checks `beep/no-comments`.

`beep/no-inline-suppression` rejects Oxlint and ESLint disables,
`@ts-ignore`, `@ts-nocheck` and `@ts-expect-error` in owned code, including
tests and UI code. Fix the violation or encode a narrow technical boundary
with passing and failing fixtures. For a [negative type test](../../packages/tooling/tool/cli/test/negative-types.test.ts),
pair a valid expression with its invalid counterpart. Check the diagnostic
code, location and reason so an unrelated error cannot satisfy the test.

A package decision may be cited with `// decision: <slug>` alone on a line.
Use the [decision format](../../.claude/skills/grill-with-docs/ADR-FORMAT.md)
for a real tradeoff. Run `bun run beep decisions check` to resolve anchors.

A warning has one form: `// hazard: <the invariant a plausible edit breaks>`,
spelt exactly so and alone on its line inside a function body. An arrow's
expression body counts from the line after its `=>` to the end of the
expression, or to the closing parenthesis of a parenthesized body; a
parenthesis that wraps the arrow or closes a call around it is outside the
body. Oxlint reports every other warning in a non-JSDoc comment: another
case, spacing or word (`Warning:`, `Gotcha:`, `Caution:`), a block comment, a
trailing comment, or one outside every function body, such as at module level
(beside a licence header too) or in a class body, namespace or static block
that no function encloses. Put a risk callers must know in the export's **Gotchas** section and
design rationale in a decision.

## Verification

Run `bun run lint:jsdoc` for exported API documentation and
`bun run beep docgen doctest types --filter=<@beep/package>` for its examples.
Compilation alone does not check an expected value. Use a runnable example
or a package test for behavioral claims. Run `bun run beep docs links` for
relative links and repository commands in live documentation.

## Category annotation

Use the most specific kebab-case role from the list below. Choose the
symbol's semantic role rather than its file or architectural layer.

- Core API roles: `models`, `schemas`, `type-level`, `constructors`, `factories`,
  `destructors`, `combinators`, `predicates`, `guards`, `refinements`,
  `assertions`, `getters`, `setters`, `mapping`, `filtering`, `folding`,
  `sequencing`, `concurrency`, `resource-management`, `error-handling`,
  `utilities`, `layers`.
- Domain roles: `aggregates`, `entities`, `value-objects`, `domain-events`,
  `policies`, `specifications`, `identifiers`, `entity-ids`, `type-ids`, `symbols`,
  `errors`.
- Application and ports: `use-cases`, `commands`, `queries`, `events`,
  `workflows`, `processes`, `schedulers`, `protocols`, `ports`, `services`,
  `handlers`, `endpoints`, `clients`, `adapters`, `repositories`, `projections`,
  `read-models`, `tables`.
- Data boundaries: `validation`, `parsing`, `encoding`, `decoding`,
  `serialization`, `codecs`, `formatting`, `normalization`, `dtos`, `mappers`.
- UI and client state: `components`, `hooks`, `providers`, `themes`, `tokens`,
  `forms`, `atoms`.
- Tooling and cross-cutting: `tools`, `tool-schemas`, `cli-commands`,
  `configuration`, `constants`, `observability`, `diagnostics`, `fixtures`,
  `testing`, `streams`, `resources`, `interop`.

Legacy aliases are accepted only for untouched documentation. New and touched blocks
use canonical slugs. Values such as `exports`, `re-exports`, `modules`, `core`,
`generated`, and `presentation` are rejected because they describe topology rather
than a symbol's role.
