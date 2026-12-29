---
title: "D-30: the read-only server leaves with the practice gateway, so its tool-list criterion is retired"
date: 2026-12-24
lane: "feat/m365-agent-outbox-finish"
reversal: "Restore src/bin.ts, Server.ts, M365Tools.ts, M365Handlers.ts and their two tests from the parent of the great-deletion P5C merge commit, and restore the acceptance line"
---

The great deletion (`apps/practice-service/decisions/2026-12-24-one-service-one-extension.md`) removes the practice gateway app. Its `src/M365Provider.ts` is the last importer of the read-only `beep-m365` server in `@beep/m365-mcp`, so the read half loses its only user and goes in the same pull request (the campaign's P5C lane). Settled between this lane and the campaign's orchestrator on 2026-12-24: the campaign deletes it, because the gateway deletion is several merges away and this goal closes first.

What changes in this SPEC:

- Acceptance criterion "The read-only `beep-m365` server's tool list is unchanged" held through this goal's last pull request (#3859; `test/OutboxServer.test.ts` pins the list) and is retired from the moment P5C merges. It guarded a neighbour that will no longer exist.
- The rule it protected stays in its outbox form: the outbox toolkit's tool names stay pinned by test, and only `m365_outbox_send_draft` can reach the send verb.

What P5C deletes from `packages/drivers/m365-mcp`, and nothing else:

- `src/bin.ts`, `src/M365Tools.ts`, `src/M365Handlers.ts`.
- `src/Server.ts`, after moving `M365McpServerConfig` out of it. `src/OutboxServer.ts` and `src/bin-outbox.ts` import that class, so it moves into `src/OutboxServer.ts` (or `Server.ts` is cut down to it). `M365_MCP_INSTRUCTIONS`, `M365McpRegistrationsLive` and `makeServerLayer` go.
- `test/Server.test.ts` and `test/SanitizedSpan.test.ts`.
- In `test/OutboxServer.test.ts`: the `READ_ONLY_TOOL_NAMES` list, the whole test "keeps the read-only toolkit free of write tools", and the test "answers the same handshake on the read-only server ...", with the imports `M365_MCP_INSTRUCTIONS`, `M365Toolkit` and `makeServerLayer`.
- In `src/index.ts`: the `M365Handlers.ts`, `M365Tools.ts` and `Server.ts` re-exports (keep `M365McpServerConfig` exported from wherever it lands).
- The "Read-only server" section and table row of `README.md`, the `beep-m365` bullet of `AGENTS.md`, and the `M365Handlers.ts`, `M365Tools.ts` and `Server.ts` rows of `standards/coverage.regression-baseline.jsonc`.

What stays: every `src/Outbox*.ts`, `src/bin-outbox.ts`, `src/internal/` (all three files are used by the outbox), every `test/Outbox*`, `test/Version.test.ts`, `test/integration/Outbox.live.test.ts`, and the `beep-m365-outbox` entry in `.mcp.json`. `.mcp.json` has no `beep-m365` entry to remove.
