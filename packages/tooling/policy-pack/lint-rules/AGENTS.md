# @beep/lint-rules Agent Guide

## Purpose & Fit
- Repo-local oxlint plugin rules for effect-first quality enforcement.
  Tooling family, `policy-pack` kind. No slice/product imports.

## Surface Map
| Surface | Key exports | Notes |
| --- | --- | --- |
| oxlint plugin | `src/rules/{index,*.ts}` | path-aware or precisely fixable custom oxlint rules |
| oxlint fixtures | `test/oxlint-{sources,harness}.ts` | diagnostics and fixed-output subprocess coverage |

## Laws
- New oxlint rule = add `src/rules/<rule>.ts` + plugin registration in `src/rules/index.ts`
  + invalid/valid fixtures in `test/oxlint-sources.ts`; fixed-output cases run through
  `test/oxlint-harness.ts`. Enable it in the root `oxlint.config.ts`.
- Ship advisory (`severity = "warn"`); flip to `"error"` only when the subsystem has zero
  violations. A rule introduced with zero violations may be mandatory immediately.
- Keep rules fast: avoid `within`/deep-ancestor operators on hot patterns.

## Verifications
- `bunx turbo run test --filter=@beep/lint-rules`
- `bunx turbo run check --filter=@beep/lint-rules`
- `bunx turbo run lint --filter=@beep/lint-rules`

## Contributor Checklist
- [ ] Oxlint rule registered in `src/rules/index.ts` and `oxlint.config.ts`, with diagnostic and fix fixtures
- [ ] `bun run check` / `bun run test` / `bun run lint` pass
