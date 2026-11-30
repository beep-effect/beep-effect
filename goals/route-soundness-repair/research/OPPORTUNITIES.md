# Opportunities

- The Node run of `ci-bootstrap-parity.test.ts` exceeded the 30-second local watchdog
  while the checkout and the shared host were under load. The golden change-profile
  case builds a synthetic Git history and invokes the source CLI repeatedly. A Bun
  retry hit the 120-second watchdog during fixture setup. The serial Node run passed
  with a 300-second test timeout. A fixture that starts from prebuilt history would
  reduce local sensitivity to Git I/O.
