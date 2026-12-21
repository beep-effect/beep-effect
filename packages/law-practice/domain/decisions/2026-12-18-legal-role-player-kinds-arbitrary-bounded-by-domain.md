---
title: Legal role player-kind arbitraries are bounded by the party-kind domain
date: 2026-12-18
reversal: Remove maxSize from the LegalRoleAdmittedPlayerKindsCheck arbitrary constraint.
governs:
  - src/values/LegalRole/LegalRole.model.ts#AdmittedPlayerKinds
enforcedBy: []
---

The arbitrary for a legal role's admitted player kinds draws between one and `maxSize: 2` kinds, the size of the `PartyKind` domain.
Reason: the native set arbitrary draws unique elements by rejection, so an unbounded size over a two-value domain discards almost every sample and exhausts property runs.
Rejected: an unbounded set size, and a hand-written arbitrary over the two literals.
