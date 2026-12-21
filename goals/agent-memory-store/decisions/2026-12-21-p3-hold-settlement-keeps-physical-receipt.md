---
title: "Hold settlement returns a physical receipt alongside claim identity"
date: 2026-12-21
reversal: "Remove the optional receipt field only with an equivalent way to verify the settled physical write and its claim identity"
---

A successful held insert must return its submitted physical NodeId and actual
RevisionId even when its claim defers to an existing live node. Returning the
ordinary admit deferral hid the settlement receipt after HoldResolved had
already closed the hold, so a retry could not recover it.

Resolve now returns landed with that physical node/revision, the companion's
advisory flags, and an optional claimIdentity containing the separate claim
result. Existing landed constructors and decodes default claimIdentity to none;
normal admit deferral remains unchanged. Physical events, WriteIdentified and
HoldResolved still commit together. Synthetic theirs and merged settlements
check both identities, durable event bytes and revision, closure and retry
refusal. The private package needs no release changeset.
