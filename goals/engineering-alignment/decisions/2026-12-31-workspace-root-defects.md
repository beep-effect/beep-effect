---
title: Preserve workspace lookup failure channels with named defects
date: 2026-12-31
reversal: Restore the two previous defect payloads and their assertions together.
---

A missing ambient directory and an invalid traversal bound are wiring errors.
Give each a private tagged error and preserve its diagnostic message. Keep both
on the defect channel so callers handling a missing workspace root can still
distinguish a failed search from a search that could never start. An explicit
starting directory must continue to work when the host has no process.
