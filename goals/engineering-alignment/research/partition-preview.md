# Preview affected partitions

Pin the comparison base once. Run from the checkout whose local changes
you want to include. Each command prints its selection followed by a JSON
array of partition IDs. No worker or GitHub environment is required.

```sh
base=$(git rev-parse --verify origin/main^{commit})
for lane in lint test-unit test-integration; do
  bun run beep ci lane "$lane" --affected --base "$base" --plan-partitions --dry-run || exit 1
done
```

The preview runs Turbo discovery and includes local edits. It produces no
coverage artifacts or workflow outputs. A pull request runs its own checks
against a separate merge candidate. A different base or an uncommitted edit
can change selection. Never use a preview as proof that the tasks passed.

## Comparison on 2026-12-30

With base `aef74780692` and staged tree `524cbfa3e69`, the working tree
matched the index. For each command above, a second local invocation omitted
`--dry-run` and supplied an isolated step output and test run identity.
The final JSON line matched the step output byte for byte. The preceding
selection logs matched too.

- Lint selected one task in `lint-a`.
- Unit planning selected all 71 tasks across 23 partitions. Changes to
  `CiLane.ts` and `Tasks.ts` both triggered the global coverage fallback.
- Integration planning retained `int-rest` with zero parallel tasks.

Without the test identity or step output, ordinary unit planning rejected
the missing run and attempt. Ordinary integration planning rejected the
missing output. This comparison covers partition planning only.
