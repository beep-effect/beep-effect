---
title: "What the library cut keeps, and what follows it"
date: 2026-12-25
reversal: "Delete the two helpers with their tests. Bring a deleted module back from git history."
---

Library code goes when nothing outside its own tests reaches it. `@beep/colors`,
`@beep/rdf` and `@beep/sbom` go completely, and forty other packages lose modules.

Kept, although nothing uses them today:

- `sanitizeAnchorHref` in `@beep/ui` refuses unsafe link targets. It is small, and the
  next component with a link needs it.
- `assertAllowedRemoteHost` in `@beep/schema` checks a host against an allowed list. A
  security check is not deleted as a side effect of this cut.
- Two deny rows in the bundle check of `practice-kg-mcp` name a deleted folder. They cost
  nothing and refuse its return.

A small follow-up deletes the rest: `promote` and `ProposedClaimRecord` in
`@beep/epistemics`, with them the package `@beep/annotation`, two unused wrappers of the
repository safety check in ai-sync, and the media type tables that only a test reads.

The retired vocabulary terms stay in the identity registry as deprecated, so a stored
record that names one can still be read.
