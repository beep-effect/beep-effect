# Agent pool doctrine verification

## 2026-12-21 · Distinguish the installed home from the bundled seed

While reconciling #3775, `bun run beep models check --offline --json` on a
worker returned 15 findings. They included stale repository projections and
missing instruction markers. A preview of the instruction group stopped at
`Expected one Junie mirror marker.` The same checkout checked against a fresh
seed with an isolated home returned zero findings. An isolated empty home
has no optional home files to compare.

Report the manifest source and the number of present instruction targets
beside the finding count. An explicit comparison of the five home files and
the repo file would distinguish an absent optional file from a verified
copy. Keep the refusal when the mirror boundary is absent.

## 2026-12-21 · Keep adoption evidence with the canonical source

The R16 history recorded zero findings without a count of installed files.
The [R15 pull request](https://github.com/beep-effect/beep-effect/pull/3738)
recorded a match for all six projections. Comparing the canonical blob at
both revisions showed that the installation check still covered the
current source. Recording the source revision and target count together
would avoid reconstructing that evidence from two pull requests.

## 2026-12-21 · Protect the final status update during review

[PR #3781](https://github.com/beep-effect/beep-effect/pull/3781) merged the
acceptance report and reflection while the status update was still being
checked locally. The resulting manifest at `eae823ba4c` still had an active
lifecycle. Keep a closeout draft open until the published head contains the
final PR number, the completed phases and the reflection. Check that head
again before marking it ready.

## 2026-12-21 · Check the instrumentation catalog in hosted CI

[PR #3799](https://github.com/beep-effect/beep-effect/pull/3799) added three
spans and merged with every hosted check green, although their catalog shards
were stale. `observability:catalog-check` runs only in the local cheap gates.
Hosted CI regenerates shards on draft pull requests labelled
`compute-profile-worker` and never checks them. `main` was then red for every
local final check, including the one for the Opus 5.6 change, which touches no
spans. A second lane hit the same red and committed its own fix.
[PR #3808](https://github.com/beep-effect/beep-effect/pull/3808) had repaired
the same omission from #3785 earlier that day, and
[PR #3810](https://github.com/beep-effect/beep-effect/pull/3810) repaired this
one.

Running `bun run beep observability catalog --check` in the hosted Repo Sanity
job would stop the pull request that adds the span.
