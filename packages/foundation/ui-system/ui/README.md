# @beep/ui

Shared UI components use UI SDK with a Tailwind v4 theme.

## Installation

```bash
bun add @beep/ui
```

## Usage

```ts
import { Button } from "@beep/ui/components/Button";
import { cn } from "@beep/ui/lib/utils";
```

Each shared component has an explicit package export. The UI SDK Button lives in
`src/components/Button.component.tsx`. It defaults to `type="button"`. Use
`type="submit"` for form submission and return the action promise from `onClick`
to prevent repeated activation while the action is pending.

## Adding a shadcn component

The package is configured for the `base-nova` (Base UI) style with the Phosphor icon
library (`components.json`). The `ui` alias resolves to `@beep/ui/components`, so new
primitives land at `src/components/` next to the rest.
The exact directory alias is for generator output. Component imports use the
package exports. The private `#lib` alias identifies the library directory
without making every helper public. Check the destinations with `bunx --bun
shadcn@latest info --json` and preview changes with `add <name> --dry-run --view`
from the UI package or OIP workspace.

```bash
bunx --bun shadcn@latest add <name> --yes --cwd packages/foundation/ui-system/ui
```

Notes:
- `shadcn` may pin or de-catalog dependencies in `package.json` — restore them to
  `catalog:` and add any new dep to the workspace catalog in the root `package.json`.
- Decline overwriting existing files (answer `n`) when a component pulls in primitives
  you already have.
- Generated code must be normalized to repo conventions: Phosphor icons, `cn` from
  `@beep/ui/lib/utils`, `@beep/utils` helpers (`A`/`P`/`Str`/`Struct`) over native
  `Array`/`String`/`Object` methods, strict boolean expressions, UI SDK parts, and
  documented exports. Use `Name.component.tsx` with a matching `./components/Name` export.

## Development

```bash
# Build
bun run build

# Type check source
bun run check

# Unit tests
bun run test

# Lint / autofix
bun run lint:fix
```

## License

Apache-2.0
