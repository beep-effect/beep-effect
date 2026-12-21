# Opportunities

- Integrating #3787 into #3801 left one nonblocking `configuration-source-drift`
  finding for `turbo.json`. The recorded source digest on main omitted the six
  fingerprint inputs from #3787. All 217 prior shard digests still matched.
  Compare the recorded, base and proposed digests in the cache review to
  distinguish inherited drift from the proposed changes before regeneration.

- On #3801 the transit and setup task decoders brought the Turbo fixture to four
  codec assertions. Hosted Lint Policy job 156986536686 flagged the missing
  schema-derived property with `SFV4-arbitrary-tests`. The focused examples passed
  locally. Exercising generated task shapes with the codec during the edit loop
  would have caught this before the hosted run.

- The TEST-10 dry run at `429877dbf4` changed all 653 cacheable graph hashes on a
  `GlobPattern.ts` edit even though only 74 entries per family reached the glob
  transit task. A hash-only test would pass with the dependency missing. Check
  setup import reachability as well as a positive edit and an unrelated control.
- The first TEST-10 `beep cache baseline --request` stopped before writing with
  `Unreviewed: @beep/eyecite`. The audit lists blocking changes to cached tasks,
  while the writer also checks disabled tasks. Enumerating all baseline shards
  found one additional inherited test dependency. A preflight listing every
  changed subject, including disabled tasks, would avoid a second review.
- The TEST-10 pre-commit scan flagged six SHA-256 digests in the request's
  `previous` map. Each matched its committed baseline byte for byte. Storing
  the unchanged request under `docs/reports/` uses the repository's existing
  rule for reviewed cache digests. The request writer could suggest that
  location before review.

- The Node run of `ci-bootstrap-parity.test.ts` exceeded the 30-second local watchdog
  while the checkout and the shared host were under load. The golden change-profile
  case builds a synthetic Git history and invokes the source CLI repeatedly. A Bun
  retry hit the 120-second watchdog during fixture setup. The serial Node run passed
  with a 300-second test timeout. A fixture that starts from prebuilt history would
  reduce local sensitivity to Git I/O.
- On 2026-12-21 the Bun run of `ci-runner-security.test.ts` passed the
  coverage checks but timed out after 30 seconds in the packet prose and cache
  access subprocess cases. Both commands start the source CLI repeatedly.
  The host was spending over 90% of its time with runnable tasks waiting for
  CPU. Record CPU pressure with timeout reports and run this suite serially
  before changing any test deadline.
  The cache-access case also reached 30 seconds on Node. Serial runs with a
  local 90-second limit passed all 70 tests under each runtime.
