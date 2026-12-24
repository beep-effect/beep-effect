---
title: "Treat g-projection v1 as explicitly unmeasured until offline C1 pins v2"
date: 2026-12-24
reversal: "Remove the v1 reader after the measured v2 fixture lands and require the digest on every read."
---

For #3554, decode the existing fixture as a versioned union. Normal C1 keeps checking kNN, SPARQL and rebuild identity on v1 and reports `unmeasured`. A v2 fixture requires a canonical dataset digest and normal C1 rejects a mismatch before rebuild. Only offline measurement can replace the fixture, after independent oracle agreement and successful report writes. Its report identifies the resulting v2 expectation so replay can reproduce it. This keeps the existing gold directory usable while the matching cache is incomplete.
