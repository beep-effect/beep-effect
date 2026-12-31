---
title: Keep Intake lookup outcomes separate from the Matters read contract
date: 2026-12-31
reversal: Restore the result schemas and imports in the practice use cases and remove the Intake leaf.
---

Matters owns reference resolution. Intake receives one verified or unverified
match, several possible owners, suggestions from mentions, or no match.
The host translates those results. A lookup failure stays on the error
channel so the pipeline can flag the deadline for review.

Retain the original stored identifiers and empty list defaults. Apply the
union annotation before constructing its tagged helpers so consumers can
still dispatch all four outcomes with the public matcher.
