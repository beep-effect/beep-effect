---
title: A provider fault gets 24 times the attempts of a message fault, and a day gets at most ten processing-failed entries
date: 2026-12-25
reversal: Drop scope from DocketIntakeError and attemptLimit, isReviewDayFull and waitsForReviewDay from the service, and let settleExhausted compare the attempts with maxAttempts alone.
governs:
  - src/DocketIntake/DocketIntake.ports.ts#DocketIntakeError
  - src/DocketIntake/DocketIntake.service.ts#attemptLimit
  - src/DocketIntake/DocketIntake.service.ts#isReviewDayFull
  - src/DocketIntake/DocketIntake.service.ts#waitsForReviewDay
  - src/DocketIntake/DocketIntake.service.ts#settleExhausted
enforcedBy:
  - "test/DocketIntake.test.ts#asks for a review at the first fault about the message once service faults have used up the smaller budget"
  - "test/DocketIntake.test.ts#writes ten entries, takes other mail in between, and writes the eleventh on the next practice day"
  - "test/DocketIntake.test.ts#tries every waiting message once on a new practice day, so older failing mail never hides one that would succeed"
  - "test/DocketIntake.test.ts#counts an entry written after midnight on the new practice day when one cycle runs past it"
---

The adapter that saw a failure says whose fault it is. `service`: Graph sign-in, configuration, throttling, transport, 401 and 5xx; a model key, quota, rate limit, network, provider error or refused wire schema; every store fault. All else is `message`, a time limit and a defect included, because a single message can cause them.
The last failure decides. A message fault writes the `processing-failed` entry from attempt 3 (`maxAttempts`), a service fault from attempt 72. Scope is not saved, so after many service faults the first message fault writes the entry at once. That is accepted.
The ledger counts the `processing-failed` entries of the practice day, and the day is read again for each message, before and after its attempt, so a cycle that runs past midnight counts on the new day. After ten, a message with a spent message budget is tried once a day, so older failing mail cannot hide one that would now succeed. It counts as failed, stays in the digest and holds the cursor. Other mail goes on.
Reason: an outage of hours must not fill the calendar with entries about the provider, and a fault with the wrong scope must neither flood it nor hide a message for ever.
Rejected: asking the model after a cycle in which every message failed, because one settled message hides an outage and a cycle that records nothing can repeat for ever.
