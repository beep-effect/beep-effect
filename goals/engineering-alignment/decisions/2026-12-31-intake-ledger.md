---
title: Keep resumable docket records with the Intake readings they contain
date: 2026-12-31
reversal: Move the ledger schemas back to the docket workflow and restore its imports while retaining the original stored identifiers.
---

Intake owns the two readings, completed rounds, message outcomes and ledger
records. A saved round must still decode after a restart, even when it has
Boolean checks or lacks the fields added for later extractor responses.
The original schema identifiers remain part of this contract.

The per-message aggregate tracks status. The mailbox ledger also holds
the cursor, digest date and attempts across messages. Keep those records
distinct. Host adapters still translate flat provider responses and read
and write the existing ledger format.
