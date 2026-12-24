---
title: "D-29: agent sending stays closed and the D-28 reconciliation is retired (operator ruling)"
date: 2026-12-24
lane: "feat/m365-agent-outbox-finish"
reversal: "Reopen agent sending as one version-bound request by operator decision, then restore the two D-28 acceptance criteria from this file's parent commit"
---

Operator ruling on 2026-12-24, asked with the ask tool in the finishing session.

Fact the packet did not record: since #1728 (2026-10-14) `m365_outbox_send_draft` runs every check and then refuses with `version-unbound`. It never calls Graph's send action, because that action takes only a mutable message id and the checked draft can change between the last read and the send. The attorney sends prepared drafts in Outlook. `outbox-draft-basis` (#3137, #3172) built on that: the release point is Outlook's Send.

Ruling: sending stays closed, and D-28's reconciliation is retired. The server issues no send, so no unknown send outcome can arise and there is nothing to reconcile.

What changes in this SPEC:

- The Objective's item 2, the Tools row for `send_draft`, and the Audit log section are read through this ruling: a call to `send_draft` writes one `send-outcome` record of `refused` and no `send-intent`.
- Acceptance criterion "Recovery fixtures distinguish accepted request, positively observed sent copy and delivery ..." is retired, not met.
- Acceptance criterion "Journal evolution preserves the v1 sent interpretation ..." is kept in its narrow form: the record schema stays at version 1, a historical v1 `sent` record still decodes, and its documented meaning is that Graph accepted the send request, not that a sent copy was observed or that mail was delivered. A test pins this.
- "No send happens when the intent record cannot be written; every send attempt leaves an intent and an outcome record" holds trivially: no send happens. The driver's `sendDraftMessage` verb and its ambiguous-write proof stay; a test proves no outbox tool reaches it.

The audit log on the workstation holds one v1 `sent` record, from the live smoke of 2026-10-06. It is left as written.

If agent sending returns, it returns as a new design (one immutable request built from the checked draft and the rechecked basis), and D-28's contract applies to that design from its first slice.
