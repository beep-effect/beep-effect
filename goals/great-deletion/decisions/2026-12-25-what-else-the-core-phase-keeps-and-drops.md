---
title: "What else the core phase keeps and drops"
date: 2026-12-25
reversal: "Restore the part in question from git history"
---

Kept: the coverage count, the property tests, semgrep and Fallow all run before each
merge, as today.

Dropped:

- The merge of stacked pull requests. A pull request goes straight to `main`.
- The import of Codex Cloud findings and the paid local scan.
- The reviewer command. The App stays registered at GitHub.
- The weekly update of 49 copied skills. The ten changed ones become our own files.
  A fingerprint still shows changes, and licence notices stay.
- The long merge text. The commit on `main` carries the title and the co-authors.

The type check and the code rules may move to GitHub's free machines where a trial
shows that the memory is enough. A trial that needs more than 53 free jobs stops.
