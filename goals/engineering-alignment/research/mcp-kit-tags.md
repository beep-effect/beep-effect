# MCP Kit verification

Against `eb6df263a51`, 116 unsupported tags were removed. The declaration
rule now covers MCP Kit and the package no longer downgrades comment
violations to warnings. The 87 existing fenced examples matched.

Emit declarations for both revisions with `tsrs -p tsconfig.json
--emitDeclarationOnly --removeComments` into separate directories and
separate build info files. All eleven original workspace declarations
matched, including the test harness. With `--stripInternal`, all ten
production declarations matched. Exclude maps and the new internal
identity leaf from this comparison. The test harness now emits its full
declaration even with stripping, so the publish map blocks it.

A Node resolution probe with each export map and fixture files resolved the
root and all ten named production modules. Both maps rejected the private
identity and the raw test filename. Only the workspace map resolved
`@beep/mcp-kit/test/Conformance`.

The package passed type checks, 91 unit tests, one executable doctest and
package verification. The M365 Outbox suite passed 20 tests. The practice
server projection suite passed 33 and skipped its opt-in real corpus.
The workspace alias check and Fallow dead-code check passed.

After integrating main at `5c63ec710e5`, the 17 practice MCP host tests
and all 91 kit tests passed. Package verification and alias drift checks
passed. A separate consumer with Node and Bun ambient types imported the
root and ten production subpaths against source and stripped declarations.
Access to `$McpKitId` and `conformance2026` on each of the eleven modules
failed with TS2339 in both layouts. Named root imports produced TS2305.
The private identity path failed with TS2307 in both. Only the published
layout rejected the named conformance path. No other diagnostics appeared.
