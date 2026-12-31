# @beep/law-practice-server

Live adapters for docket intake, matter access, archive search and review files.

## Recovering a verdict or answer writer claim

The verdict queue claims `verdicts.jsonl.lock` and the question queue claims
`answers.jsonl.lock`. Each writer checks the snapshot used to assign a revision
against the current log. It holds the claim through the synced append.
A competing writer or a changed history causes a write failure. Read the
log again before deciding whether the requested action is still needed.

A crash can leave the claim behind. Never remove it based on its age.
Stop every writer for that directory, preserve the original bytes and
reconcile the complete log against acknowledged actions. If the final row
is incomplete or any action is in doubt, leave writes disabled. Only after
reconciliation may the owner remove the abandoned claim and restart one
writer. Older binaries do not honor this claim and must stay stopped.
