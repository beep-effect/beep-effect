# Shared Kernel

`packages/shared` is the DDD shared kernel of beep-effect. It holds product
language that multiple slices deliberately agree to share. It is not a home for
generic helpers, technical wrappers, or slice-local code that has not found its
owner yet.

## Package Map

| Path | Package | Role |
| --- | --- | --- |
| `domain/` | `@beep/shared-domain` | Entity ids and the claim lifecycle. |

`config/`, `use-cases/`, `client/`, `server/`, `tables/` and `ui/` are reserved
roles, not package directories. Create one only when the promotion bar below is
met by real exported behavior.

## Promotion Bar

Add code here only when all of these are true:

- Multiple slices intentionally agree on the same product meaning.
- The concept is durable enough that shared coupling is worth the cost.
- The code can remain free of product-slice imports and driver imports.
- The role matches one of the package boundaries above.

If the code is reusable but domain-agnostic, put it in the appropriate
foundation family. If it belongs to one product area, keep it in that slice.

## Boundary Rules

- `shared/domain` is the normal home for shared-kernel code.
- `shared/*` packages do not import product slices, drivers, tooling packages,
  or agent bundles. Package tests may use the test kit.
- Product-agnostic UI primitives belong in the foundation UI-system package, not
  the shared kernel.
- Config packages model typed application/runtime configuration contracts; they
  are not broad constants packages or global config registries.

## Reference Docs

- `standards/ARCHITECTURE.md`
- `standards/architecture/02-shared-kernel.md`
- `standards/architecture/03-driver-boundaries.md`
- `standards/architecture/05-layer-composition.md`
- `standards/architecture/06-configuration-boundaries.md`
- `standards/architecture/GLOSSARY.md`

## Development

Run commands from `packages/shared/domain`:

```bash
bun run check
bun run test
bun run docgen
bun run lint
```

Or run targeted Turbo checks from the repo root:

```bash
bunx turbo run check --filter=@beep/shared-domain
bunx turbo run test --filter=@beep/shared-domain
bunx turbo run docgen --filter=@beep/shared-domain
bunx turbo run lint --filter=@beep/shared-domain
```
