---
title: Keep schema path diagnostics independent of the test checkout
date: 2026-12-30
reversal: Restore the source and alias loops while retaining the fixture assertions.
---

Filter the retired source paths by existence and collect tsconfig matches once
per rule and name. A retired alias and its matching target describe one problem.
Preserve the existing message text, ordering and handling of unreadable files.

Use a populated synthetic project for the valid case. The root lint command
checks the actual workspace separately.
