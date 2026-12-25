---
title: "One Gate check stands for the merge rules"
date: 2026-12-25
reversal: "Restore the saved merge rules and the old required check names"
---

One check named `Gate` stands for the eleven quality checks that `main` requires
today. The secret scan and the security scan stay required under their own names.
The checks that GitHub does not require yet join `Gate` too, so each of them blocks
a merge.

An agent may change the live merge rules, under these conditions:

- `Gate` has agreed with the eleven checks on at least ten pull requests.
- The old rules are saved first and can be put back in a minute.
- Auto-merge is switched off.
- Every open pull request takes in `main` once afterwards.

From then on nobody merges over a failed required check, and nobody skips the 20
minutes for review. If the checks themselves are broken, only the operator merges,
on the GitHub page. The bypass right of the merge App ends. Only administrators
keep one.
