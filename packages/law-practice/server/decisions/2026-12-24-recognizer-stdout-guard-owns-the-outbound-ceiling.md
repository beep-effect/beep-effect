---
title: The recognizer's stdout guard owns the outbound frame ceiling
date: 2026-12-24
reversal: Build the worker serialization with one bounded layerSchemaBinary and drop the outbound half.
governs:
  - src/internal/Citation/RecognizerWorkerProgram.ts#inboundBoundedSerialization
enforcedBy:
  - test/CitationRecognizerProgram.test.ts#refuses an amplified encoded reply before stdout and emits only the fixed diagnostic
  - test/CitationRecognizerWorker.test.ts#refuses an oversized actual parser response before stdout writes a frame
---

The recognizer worker decodes with the process message ceiling and encodes without one. The stdout guard then refuses an oversized reply, writes the fixed source-free diagnostic to stderr and fails the session.

Reason: since Effect 4.2.2, `maxFrameSize` also limits encoding. A bounded encoder fails before the guard runs, so no diagnostic is written and the parent waits for its deadline instead of refusing at once with `worker-diagnostic`.

Rejected: accepting the encoder's own failure, which reaches the parent as a time limit.
