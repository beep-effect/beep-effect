---
title: PartyKey v1 keeps its pinned serializer with a parity proof against the canonical digest owner
date: 2026-11-26
reversal: Delete the parity property from test/PartyKey.test.ts and its devDependency; the pinned fixture still fixes the bytes.
governs:
  - test/PartyKey.test.ts#PINNED_EMAIL_BYTES
  - test/PartyKey.test.ts#PINNED_EMAIL_DIGEST
enforcedBy: []
---

PartyKey v1 bytes are a pinned contract: the fixture fixes them and they must not change, so the package keeps its own encoder. A property test holds the encoder's output equal to the canonical digest owner's RFC 8785 bytes. The two agree because the domain is narrow: fixed ASCII keys, string values only, and unpaired surrogates refused at decode.

Rejected: a swap to the owner's encoder, which makes that package's later behaviour part of this contract, and a pin with no proof that it still matches the owner.
