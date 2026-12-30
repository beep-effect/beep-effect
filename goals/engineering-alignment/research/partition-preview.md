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

## Synthetic pull request candidates

Starting from `5c0fc833662`, build each fixture as a separate commit and
merge its tree with the base. Check out a two-parent commit with the base
first and fixture second. Use the same CLI checkout for both invocations.
Compare the explicit-base preview with the ordinary planner using
`--event-base`, a pull request event, the candidate SHA, the fixture head,
the payload base and isolated local workflow outputs. Exclude only the
event resolver's extra base diagnostic when comparing selection logs.

All 24 comparisons matched on 2026-12-30 across lint, unit and integration.
The table records Git tree prefixes and the unit selection out of 71 tasks.

| Change | Candidate tree | Tasks | Partitions |
| --- | --- | ---: | ---: |
| Append a newline to Review host's LegacyAnswer adapter | `062767689c74` | 7 | 5 |
| Append a newline to the foundation identity barrel | `e06b4d702b48` | 71 | 23 |
| Delete the LegacyAnswer adapter | `dac96d87cb4b` | 7 | 5 |
| Rename that exported module to Renamed.adapter.ts | `5db4e52af66e` | 7 | 5 |
| Add @beep/identity to Review domain dependencies | `1ab890dfd1f7` | 71 | 23 |
| Append a newline to check.yml | `8c15e8916a7b` | 71 | 23 |
| Apply the leaf change from payload base `aef74780692` | `062767689c74` | 7 | 5 |
| Add unowned-planning-probe.xyz at the root | `b638821c48f4` | 71 | 23 |

The moved-base case used the verified first parent. The manifest, workflow
and unknown path each triggered an explicit full coverage fallback. The leaf,
deletion and rename retained Review host and its dependent practice service.
The fixtures exercise selection only and need not compile.

After a successful preview of `5c0fc833662` against `aef74780692`, an
instrumented unit partition dry run supplied only `["repo-cli-1"]` as its
planned partitions. It rejected all 22 omissions before writing a receipt.
This tests the CLI's independent partition proof locally. It does not
establish the outcome of a hosted run with a deliberately broken matrix.
