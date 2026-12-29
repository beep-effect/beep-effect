---
title: "Slice 3 driver verbs: one response-draft verb and a partial draft patch"
date: 2026-12-24
lane: "feat/m365-agent-outbox-finish"
reversal: "Delete createResponseDraft and updateDraftMessage with their request schemas from M365.service.ts and the stub entries in the test fixtures"
---

The driver gains two mail verbs for slice 3.

`createResponseDraft` covers reply, reply-all and forward with one request whose `kind` is a literal. The three Graph actions share one body shape and one result, so three verbs would triple every stub and test for no difference in behaviour. The request schema refuses recipients on the two reply kinds and requires them on forward, which is the rule Graph applies with a 400; the refusal now happens before any request.

`updateDraftMessage` sends a PATCH that carries only the fields the caller named. An empty patch does not construct. The change key is optional at the driver and goes out as `If-Match`; a stale key surfaces as response status 412. The outbox tool will always pass one.

Neither verb replays after a transport failure or a 503, the same as the other mail writes, because a replay could leave a second draft.

The outbox tools built on these verbs come in the next PR.
