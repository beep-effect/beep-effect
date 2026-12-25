# Shared Kernel Agent Guide

## Scope

This guide applies to `packages/shared/**`. `packages/shared/domain/AGENTS.md`
adds the details for the one package here.

## Mission

Keep the shared kernel small, deliberate, and aligned with the architecture
standard. Shared code is cross-slice product language, not a convenience bucket.

## Start Here

- Read `standards/ARCHITECTURE.md` and the relevant file under
  `standards/architecture/` before changing package boundaries.
- Treat `standards/architecture/02-shared-kernel.md` as the primary rulebook for
  this directory.
- `domain/` is the only package directory. Every other role is reserved.

## Package Roles

| Package | Add only when the content is |
| --- | --- |
| `@beep/shared-domain` | Driver-neutral shared product concepts, values, schemas, domain events, and pure behavior. |

Do not create a package for a reserved role for symmetry. Create one only when
real exported behavior meets the promotion bar in `README.md`.

## Rules

- Prefer keeping code in a concrete slice until multiple slices deliberately
  agree on the same product semantics.
- Prefer foundation packages for reusable domain-agnostic substrate.
- Do not import product slices, drivers, tooling packages, or agent bundles from
  `shared/*`. Package tests may use the test kit.
- Do not add global registries, God Layers, catch-all config objects, or
  app-wide aggregation here.
- Do not add persistence here: no tables, queries, migrations or repositories.
- Keep new domain payloads, wire payloads, stored shapes, and config payloads
  schema-first when Effect Schema can represent them.
- Add tests and JSDoc/docgen metadata when new exported behavior appears.

## Verification

Run the package checks from `packages/shared/domain`:

```bash
bun run check
bun run test
bun run docgen
bun run lint
```

Or use Turbo filters from the repo root:

```bash
bunx turbo run check --filter=@beep/shared-domain
bunx turbo run test --filter=@beep/shared-domain
bunx turbo run docgen --filter=@beep/shared-domain
bunx turbo run lint --filter=@beep/shared-domain
```
