---
title: Keep raw MCP log records out of trace events
date: 2026-12-31
reversal: Replace the logger only after a tracing adapter proves it emits approved fields alone.
governs:
  - src/runtime/Stderr.ts#layerShapeOnlyStderr
enforcedBy:
  - "test/Stderr.test.ts#writes one shape-only stderr line per log, naming the tool and never the message"
---

The practice KG MCP host owns this exception to retaining the tracer logger.
Its stdio transport reserves stdout for protocol frames. Desktop retains stderr.
Only the level, recognized tool identifier and refusal tag may reach stderr.

Effect's tracer logger copies the message, formatted cause and log annotations
into a span event. Merging inherited loggers would also let them see the raw
record. Replace them at this host boundary and keep directly emitted safe span
events available. The test records an explicit checkpoint to prove tracing is
active while the synthetic private log produces no event.
