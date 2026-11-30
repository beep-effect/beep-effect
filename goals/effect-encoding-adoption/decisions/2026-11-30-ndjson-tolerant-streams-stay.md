---
title: "Tolerant line streams stay off Effect Ndjson"
date: 2026-11-30
lane: "feat/encoding-lane-c-ndjson"
reversal: "Move the two sites to Ndjson.decodeString once it offers a mode that skips undecodable lines, or accept that one bad line ends the stream."
---

packages/foundation/modeling/utils/src/Stream.ts:64 (streamFilterJson) and packages/foundation/capability/mcp-kit/src/client.ts:998 (decodeLines feeding layerProtocolNdjson) drop lines that do not decode: streamFilterJson by its documented contract, the MCP client so stray stdout from a host does not end the transport. effect/encoding/Ndjson fails the whole stream at the first line that is not JSON, so moving either site changes behaviour. Both already frame with Stream.splitLines, which is the Channel.splitLines that Ndjson.decodeString uses.
