---
title: "Check pinned Alchemy RPC declarations with a strict consumer"
date: 2026-12-30
reversal: "When an unpatched pin passes the consumer, remove the domain patch and its Bun entries together and rerun the frozen install and vendor checks."
---

At d9b514b the emitted RPC payload conditionals retain a branch returning
unwrapped fields where Effect requires a schema. All ten call sites supply
field objects. Describe their payloads as struct schemas and allow the
query and view definitions to omit success and state schemas under exact optional
property checking. Keep the archived bytes and runtime code unchanged.

The [consumer](../../../vendor/alchemy/README.md#domain-declaration-check)
reproduced ten payload constraint errors and two optional property errors
before the patch. It passed after a frozen install. Replacing a rejected
numeric input with the accepted string input failed at that assertion. Making the stream peek key optional also failed.
