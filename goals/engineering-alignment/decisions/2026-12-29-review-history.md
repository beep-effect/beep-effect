---
title: "Use a durable local Alchemy history for Review verdicts after a reversible import"
date: 2026-12-29
reversal: "Keep the original files intact. Fence the new writer, include every accepted post-switch action in an old-format export, validate it with the old reader and resume a single old writer only after full reconciliation."
---

Review needs one record of accepted verdicts and batch locks. Replaying that
record lets the Alchemy model rebuild the queue after a restart and determine
which verdict wins when timestamps tie. Keeping the history local preserves the
practice data boundary. A second writable log could disagree about whether a
batch was locked when a verdict arrived.

Make the local Alchemy history authoritative only after proving a lossless
import. Keep the original files intact for rollback. Preserve business time
and append position separately because recorded times can move backwards.
Reject changed retries and fence competing writers.
