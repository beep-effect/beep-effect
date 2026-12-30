# Driver identity comparison

At `81d11d7135a` and after replacing the six drivers' registry imports, the
same 98 public schema identifiers and 12 service keys came from their
package roots. The sorted rows matched byte for byte. Their SHA-256 was
`04afd81304ec236fc75c07c815a93332777fe3ab8acaae0d37cf4071980f1d27`.

Run from the repository root with dependencies installed.

```sh
bun -e '
import { resolveIdentifier } from "effect/SchemaAST"
for (const pkg of ["anthropic", "commands", "duckdb", "git", "github", "github-actions"]) {
  const mod = await import("./packages/drivers/" + pkg + "/src/index.ts")
  for (const [key, value] of Object.entries(mod)) {
    const name = value?.ast ? resolveIdentifier(value.ast) : undefined
    const tag = typeof value?.key === "string" ? value.key : undefined
    if (name || tag) console.log(pkg, key, name, tag)
  }
}' | LC_ALL=C sort | sha256sum
```

This comparison covers runtime exports with identifiers or string keys.
It excludes private declarations and type-only exports. The GitHub and
GitHub Actions reachability tests check the runtime imports separately.
The Git and GitHub Actions test configurations resolve their private
composers without adding a package export.
