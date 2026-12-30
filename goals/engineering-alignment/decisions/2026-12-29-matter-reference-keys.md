---
title: Share reference keys between database and mail lookups
date: 2026-12-29
reversal: Move the key derivation and resolution count back to the practice server while retaining the collision tests.
---

Matters owns reference normalization. A docket and a patent can contain the
same digits. Only a reference with the shape of a filing number can use the
numeric index. A stored filing column already identifies the kind of value
it holds, so index it without applying the free-text admission rule.

The host restricts database hits to the permitted families before the domain
classifies the returned matters. Count matter rows once per family, even
when several dockets match. Matters applies a narrower rule to mail because
a bare client or family number is weak evidence in a subject line.

Count distinct families across all subject references. A docket and an
application that point to the same family justify one attribution. A
recognized reference with no match leaves the message unattributed but
does not increase the count of messages without references.
