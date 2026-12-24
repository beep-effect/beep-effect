---
title: "Practice gateway is deployed on no operational host"
date: 2026-12-24
lane: "goals/text-knowledge-operational-closeout"
pullRequest: 3840
reversal: "If the practice gateway extension is later installed on a host, give that host the version 5 bundle and a grants configuration and repeat the two-matter check there before relying on it."
---

For #3555, which names apps/practice-gateway beside apps/practice-kg-mcp. Checked read-only on 2026-12-24. The gateway is a Claude Desktop extension for a lawyer's Windows workstation, so tom-pc-1 is the only host of that kind. On tom-pc-1 the Claude Desktop data root holds one extension folder, one install-registry entry and one settings file, all for the Practice KG extension; there is one Claude data root, no gateway-named directory under the profile or C:\PracticeKG, no process whose command line names the gateway, and the only extension server log is the Practice KG one. On DankStation no user or system unit, process or Claude Desktop extension is the practice gateway, and no gateway package has been built in the checkout. The gateway therefore needs no bundle or grants today; a host that installs it later starts with no principal and denies every walled path. Two limits of the tom-pc-1 record stand and are restated here: the two-matter check ran the same binary, bundle and grants file on the host over stdio, not a tool call in the Claude Desktop window; and the grants live in the installed extension's manifest, so reinstalling the extension drops them, after which it denies every walled path until they are added again.
