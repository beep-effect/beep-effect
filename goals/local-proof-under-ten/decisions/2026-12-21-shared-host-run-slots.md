---
title: "Shared host slots until SCHE-02 activation"
date: 2026-12-21
reversal: "Remove the registry wait when the SCHE-02 cpu key turns on."
---

The operator reversed the December 3 no-wait decision on December 21. Concurrent full checks and pushes were dividing one CPU pool into ever smaller shares. Use the existing host-runs registry with inventory-import to queue local heavy work before memory admission. Each admitted run gets its budget widths. After an hour, fall back to shared widths. The SCHE-02 cpu key stays off.
