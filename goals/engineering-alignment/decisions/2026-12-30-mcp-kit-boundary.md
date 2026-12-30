---
title: Keep MCP conformance helpers available to workspace tests
date: 2026-12-30
reversal: Restore both prior export maps, visibility tags and registry imports together, then regenerate workspace aliases.
---

The M365 and practice server suites use the named Conformance entry.
Its previous declaration emitted with internal symbols stripped contained
only an empty export. Removing those tags without changing the publish map
would expose nine test helpers. Follow the Schema test kit convention.
Name the entry in the workspace, block it in the publish map and keep it
out of the root and client. This closes the old JavaScript test subpath
for published consumers of this private package.

Derive the six schema modules' identifiers from the identity root. Keep the
local composer private and pin a full identifier from each module in tests.
