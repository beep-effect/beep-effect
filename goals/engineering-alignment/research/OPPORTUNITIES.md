# Opportunities

## 2026-12-29 · Workspace fixtures without process-wide changes

The first boundary fixture passed alone. Package verification then failed in
`vitest-isolation-census.test.ts` because `withTempWorkingDirectory` changes
the process working directory. The renderer accepts an explicit root, so the
fixture now uses a scoped temporary directory and absolute file paths. Both
suites passed together. Show this pattern alongside the working-directory
helper so new tests reserve process isolation for commands that need it.
