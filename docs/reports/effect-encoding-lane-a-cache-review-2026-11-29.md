# Effect encoding lane A cache review

Lane `feat/encoding-lane-a-owned-formats` (goal `effect-encoding-adoption`, lane A) moves
`@beep/ai-sync` and `@beep/repo-cli-kit` off `effect/encoding/Toml` and `effect/encoding/Yaml`
onto the owning engines. The manifests gain these workspace dependencies:

- `@beep/ai-sync`: `@beep/toml`.
- `@beep/repo-cli-kit`: `@beep/toml` and `@beep/yaml`.

`bun run beep tsconfig-sync` added the matching project references.

## Drifted tasks

| Subject | Task | Input change |
| --- | --- | --- |
| `@beep/ai-sync` | `build`, `check`, `lint:deprecated-apis`, `test`, `test:property` | gains the upstream `@beep/toml` task; the package manifest bytes change by the one dependency line |
| `@beep/repo-cli-kit` | `build`, `check`, `lint:deprecated-apis`, `test` | gains the upstream `@beep/toml` and `@beep/yaml` tasks; the package manifest bytes change by the two dependency lines |
| `//` (root) | root tasks that hash `biome.jsonc`, `bun.lock`, `turbo.json` sources and the generated `standards/` files | `biome.jsonc` gains the `owned-format-encoding` `noRestrictedImports` override; `bun.lock` gains the two packages' new workspace dependencies; `biome.identity.jsonc`, `standards/fallow.boundaries.generated.jsonc` and the repo-workspaces instrumentation shard are regenerated; the stale `@beep/config-file` comment-law pending shard is removed; `lint policy-fingerprint --write` adds the `@beep/toml` and `@beep/yaml` sources to the policy-fingerprint task inputs in `turbo.json` and `standards/policy-tools.fingerprint.json`, because the policy tools now reach both engines through `@beep/repo-cli-kit` |

Commands, cache flags, outputs, environment, declared inputs, epoch and qualification scope
are unchanged. Inputs only grow. No qualification is granted, and no exception row is added.
