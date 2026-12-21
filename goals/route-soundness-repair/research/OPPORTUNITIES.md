# Opportunities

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
