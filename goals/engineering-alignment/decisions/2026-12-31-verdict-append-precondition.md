---
title: Compare a requested verdict with the accepted event before commit
date: 2026-12-31
reversal: Remove the optional event argument once every caller delegates event selection to the writer.
---

The synthetic service adapter appends a specific row. A batch lock command
only names the batch and time. Another judgment can become current between
selection and submission, making the resulting lock refer to a different item.

Check the expected event inside the same transaction for new commands and
retries. On mismatch roll back and retire that writer. Reopening replays only
committed attempts, so an in-memory transition cannot leak into the next write.
Callers that accept the writer's choice of event can omit the expectation.
