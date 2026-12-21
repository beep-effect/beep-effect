---
title: "Keep the Semantica gold measurement offline"
date: 2026-12-21
reversal: "Revisit after restoring matching provider data or receiving explicit authorization for hosted processing."
---

For #3554 the operator selected cache-only replay with no spending or external transfer. All 25 W1 files matched the manifest. Running `bun run canary c1 --offline --paper 057e356e94f8` in the lab stopped during C0 because the selected gold paper had no hosted relation claim. The saved query counts and expectation digest cannot establish a canonical dataset digest. Leave the pin absent until a successful C1 replay yields the gold dataset and its RDFC-1.0 digest agrees with the oracle.
