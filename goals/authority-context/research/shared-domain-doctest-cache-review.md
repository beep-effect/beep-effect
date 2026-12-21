# Shared domain doctest cache review

The authority examples add the first executable doctests to `@beep/shared-domain`.
The package script generator added two entries to
`packages/shared/domain/package.json`. Its SHA-256 changed from
`94e7a0592ae5b7569665472bf8ab2d81f0ea96cae6e18656526feff39258c2f4` to
`db8f3089e531febc1811e2592119d5c2ee6a63f561f41200fe28caac08fa3c42`.
No other manifest entry changed.

## Existing computations

The command digest covers the sorted entries of the package scripts table.
Adding the pair changes the digest from
`c1d9ed220c12ec328e7d87bac4d1795b031959d1cdf31059eb8b15beaf901633` to
`ef4e37d1f0dba9b62fe993fe5b55e1ea00f231c2f0a3775f0ce65739d1148701`.
The audit identified nine cached computations with this change.

- `@beep/shared-domain#build`
- `@beep/shared-domain#check`
- `@beep/shared-domain#docgen`
- `@beep/shared-domain#lint`
- `@beep/shared-domain#lint:deprecated-apis`
- `@beep/shared-domain#lint:jsdoc`
- `@beep/shared-domain#lint:laws`
- `@beep/shared-domain#test`
- `@beep/shared-domain#test:property`

The same digest changes on the three uncached tasks
`@beep/shared-domain#coverage`, `@beep/shared-domain#lint:fix` and
`@beep/shared-domain#package-test-typecheck`. They remain uncached.
Existing commands, dependency edges, inputs, environment variables, outputs and
cache flags must stay identical to the integrated base.

## New computation

`@beep/shared-domain#doctest` runs `bun run beep:doctest`. Its generated
implementation is `BEEP_VITEST_DOCTEST=1 bunx vitest run`. The focused run
passed all 24 examples in five files. The task inherits the repository doctest
policy, which includes the package source, tests, manifest, configuration and
shared Vitest setup as inputs. It declares no output files. The setup imports
`@beep/glob/GlobPattern`, so the task needs `@beep/glob#transit` alongside
`@beep/utils#transit` and `^transit`.

Only the shared domain package record belongs to this change. The qualification
scope, epoch and profile stay unchanged. This review grants no cache qualification.
