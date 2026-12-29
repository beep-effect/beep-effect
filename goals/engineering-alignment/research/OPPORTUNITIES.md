# Opportunities

## 2026-12-29 · Workspace fixtures without process-wide changes

The first boundary fixture passed alone. Package verification then failed in
`vitest-isolation-census.test.ts` because `withTempWorkingDirectory` changes
the process working directory. The renderer accepts an explicit root, so the
fixture now uses a scoped temporary directory and absolute file paths. Both
suites passed together. Show this pattern alongside the working-directory
helper so new tests reserve process isolation for commands that need it.

## 2026-12-29 · Missing declarations in a reused checkout

Running the lint rules package build after switching branches reported TS6305
for identity declarations and secondary type errors. Building prerequisites
with `bunx turbo run build --filter='@beep/lint-rules^...'` restored the
declarations. Include this step in the focused rule test recipe so a missing
build output is distinguishable from a rule regression.

## 2026-12-29 · Coverage after consolidating components

On #4070 the coverage check reported zero lines for the retired button.tsx
even though the replacement covered all four metrics fully. Include a scoped
coverage comparison against the base in the rename checklist. Regenerate the
affected package with `bun run coverage -- --filter=@beep/ui --write-baseline`
and review the generated diff for unrelated changes before staging it.
