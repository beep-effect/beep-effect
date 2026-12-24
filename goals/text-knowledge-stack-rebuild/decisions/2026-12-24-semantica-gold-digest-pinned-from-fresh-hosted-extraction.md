---
title: "Pin the gold projection digest from one fresh hosted extraction"
date: 2026-12-24
lane: "goals/text-knowledge-operational-closeout"
reversal: "Restore fixtures/gold/v1/g-projection.json from commit f57e3e4b73c (v1, unmeasured) and revert the measured-count step in CanaryC1Live."
---

Supersedes the cache-only choice in 2026-12-21-semantica-gold-cache-only for #3554. The provider cache the replay needed was not on the workstation and not in any backup snapshot searched by name, so the operator approved on 2026-12-24 one hosted run for paper 057e356e94f8. C0 ran live (7 extraction responses), C1 ran live once to cache 307 chunk embeddings, then `canary c1 --measure --offline` wrote the v2 fixture. The dataset digest sha256:9ce2328f…3949 equals the RDFC-1.0 oracle digest and the sha256 of the 3,386-line canonical.nq, and a normal offline C1 replay reports pinStatus pinned. A fresh extraction does not reproduce the August claim set, so measure mode re-measures the SPARQL counts with the digest: all-evidence-claims moved from 577 to 830 and relation-claims stayed 22. The kNN witness held unchanged. The measured commit is 668faafbaf0. The provider cache now lives out of repo under the workstation state directory; the pin can only be re-measured offline while that cache exists.
