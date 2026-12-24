---
title: "Slice 3 outbox tools: reply drafts and draft updates"
date: 2026-12-24
lane: "feat/m365-agent-outbox-finish"
reversal: "Remove OutboxCreateReplyDraftTool and OutboxUpdateDraftTool with their handlers, schemas and tests; the audit schema keeps decoding responseTo and draft-updated lines already written"
---

The outbox server gains `m365_outbox_create_reply_draft` and `m365_outbox_update_draft`, taking the toolkit to nine tools. Neither sends mail, and `m365_outbox_send_draft` still ends in `version-unbound`.

**Reply drafts.** One tool covers reply, reply-all and forward through `kind`, matching the driver verb. The tool refuses a forward without recipients and a reply with them before any Graph call, so the caller gets a named reason instead of a schema failure. Microsoft 365 writes the subject, recipients and quoted original; the tool returns what the mailbox stored.

**Attachments a forward inherits.** A forward draft holds the original's attachments, which the server did not upload. Creation checks that every file it uploaded reads back byte for byte among the stored files (`holdsAttachments`, a multiset containment by size, name and sha256) and deletes the draft otherwise. Stored attachments that are not plain files cannot be hashed; `create_reply_draft` and `get_draft` report them as `unverifiedAttachmentCount` instead of failing, because a forward of a message that carries an attached message or an inline image is ordinary. The send guard is unchanged: it reads strictly and refuses a draft that holds any attachment it cannot hash.

**Draft updates.** `update_draft` is limited to drafts the audit log records, like delete. It reads the draft first and sends the change with that read's change key, so an edit made in Outlook in between surfaces as `changed-since-read` and is never overwritten; a draft with no change key is refused. Replacing the body of a reply or forward would erase the quoted original, so that is refused with `reply-body`. Attachments are out of scope for update: delete and recreate.

**Audit journal.** Both changes are additive to version 1. `draft-created` gains an optional `responseTo` (kind and source message id), and a new `draft-updated` record names the fields that changed, the new recipients and subject, and whether the body changed, without the body. Lines written before this change decode unchanged. Nothing reads the recipients or subject of `draft-created` back, so `draft-updated` is a record of what happened and no fold over it is needed.

**Ambiguous outcomes.** A response-draft create that Microsoft 365 does not confirm fails the call and records nothing, because no identity ties a draft in the folder to the call. An unconfirmed update is reported as not retryable; the caller reads the draft.
