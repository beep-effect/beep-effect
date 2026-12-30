---
title: Format pending TypeScript input and leave file writes with the editor
date: 2026-12-30
reversal: Remove the edit-feedback entries from both hook configurations. Keep independent CI checks.
---

A filesystem check followed by a rename can replace a newer file. The hook
therefore never writes a source file. It transforms the complete pending
Write input through oxfmt. The editor remains responsible for validating and
applying its original request. The hook returns no replacement input when the
target changes during formatting. It never grants permission to run the tool.

The automatic formatter takes only the layout and quoting options from the
repository. It can remove redundant statement terminators. It cannot sort
imports, sort classes or move declarations. Partial edits and single-file
patches get read-only diagnostics. A patch with several paths gets an
incomplete result so an agent can check each file separately.

Use the same script from a shell by passing the event on stdin. A changed
revision, redirected path, skipped lint input or failed tool cannot serve as
clean evidence. CI still checks the complete checkout.
