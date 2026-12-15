---
title: "Inventory Import joins the production fleet"
date: 2026-12-15
kind: decision
reversal: "Remove beep-effect/inventory-import from the prod repositoryAllowList and apply the checked plan."
---

Benjamin chose, in dialog on 2026-12-15, to run `beep-effect/inventory-import` CI on the shared self-hosted fleet after the
repository went private and its GitHub-hosted jobs stopped at the private-repository spending limit. He chose this over
raising the spending limit or making the repository public again. PR #3769 adds the repository to the `prod` stage's
`repositoryAllowList`, as #3742 did for Political Ontology.

He also approved the production apply in the same dialog, on one condition: once #3769 is merged and green, the checked
`Deploy CI runners` plan is applied only if it changes nothing but which repositories may use the runners. A plan that
changes anything else stops and goes back to him. The Spot vCPU commitment does not change, because the runners are
organization runners and all three allowed repositories share the `beep-effect` owner.

This change to the allowed repositories also restarts any open admission window, as Political Ontology's apply did on
2026-12-05.
