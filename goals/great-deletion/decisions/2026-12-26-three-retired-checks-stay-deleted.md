---
title: "Three retired checks stay deleted"
date: 2026-12-26
reversal: "Restore the three checks from the parent of commit 2abd3dd51c6 (#3925)."
---

#3925 deleted the checks `retired-effect-paths`, `retired-iri-authorities` and `schema-tag-idioms`,
about 4,300 lines with their tests. It cited `2026-12-24-cli-in-two-cuts.md`, which does not name
them, so nobody had ruled on them.

The campaign agent asked Benjamin on 26 December and got no answer within an hour. The agent then
chose its recommended option: they stay deleted. This is the agent's choice, not a ruling by
Benjamin.

What this leaves:

- An old Effect import path in code still fails the type check.
- Nothing refuses an old Effect path in a document, an old web address, or a schema tag written by
  hand. A quick search on that day found no `effect/unstable` import and no simple hand-written tag
  in source. It did not look for old web addresses.
