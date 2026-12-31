---
title: Refuse automatic formatting for a shared file
date: 2026-12-30
reversal: Remove the link count check only when the client can prove a revision-checked write will leave other filenames untouched.
---

A canonical path can name an inode with another directory entry. An in-place
write could then change an unrelated file, including a file outside the
checkout. Require exactly one hard link when inspecting an existing Write
target before and after formatting. If either check fails, deny the pending
write and return no replacement input. A missing target may still be created.

This check protects the hook's preparation interval. A client applying its
response still needs to check the revision at the write boundary. The hook
does not open a target for writing. Post-edit diagnostics remain read-only.
