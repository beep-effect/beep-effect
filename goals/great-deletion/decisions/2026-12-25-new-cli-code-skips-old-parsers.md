---
title: "New CLI code does not import the in-house parsers"
date: 2026-12-25
reversal: "Let P7 import the in-house parsers again and move those imports in P8"
---

Question: does the smaller CLI core of P7 already use the replacements?

Answer: yes. Code newly written in P7 does not import the in-house parsers.
Existing code keeps them until P8. The order stays as ruled: the CLI first, the
parsers after.

Rejected: keeping P7 and P8 separate; moving the parsers before P7.
