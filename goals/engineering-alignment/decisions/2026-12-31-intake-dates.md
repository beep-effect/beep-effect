---
title: Keep tracked dates and candidate deadlines with Intake
date: 2026-12-31
reversal: Move the four schemas back into DocketIntake.schemas and restore the prior imports and stored annotations together.
---

Intake compares dates from the docket sheet with dates proposed by readers.
The sheet adapter translates its column labels before constructing a tracked
date. The domain keeps the four normalized row kinds and five candidate
sources closed so callers can distinguish a reminder from a deadline.

Keep the original Law Practice identifiers in the shared registry. The
calendar day stays a local date on decode and a date string on the wire.
